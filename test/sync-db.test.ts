import { test, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import postgres from 'postgres'
import { migrate } from '../src/db/migrate.ts'
import { createEmbedder, createFakeEmbedder, type Embedder } from '../src/knowledge/embedder.ts'
import { syncKnowledge } from '../src/knowledge/sync-db.ts'

const url = process.env.TEST_DATABASE_URL
const skip = url ? false : 'TEST_DATABASE_URL not set (docker compose up -d db)'
// Own schema, so this file does not race store.test.ts on knowledge_chunks.
const db = url ? postgres(url, { onnotice: () => {}, connection: { search_path: 'sync_test,public' } }) : undefined!

after(() => db?.end())

function countingEmbedder(model = 'fake'): Embedder & { embedded: number } {
  const base = createFakeEmbedder(1024)
  const e = {
    ...base,
    model,
    embedded: 0,
    async embedDocs(texts: string[]) {
      e.embedded += texts.length
      return base.embedDocs(texts)
    },
  }
  return e
}

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'sync-'))
  const knowledgeDir = join(root, 'knowledge')
  const packsDir = join(root, 'packs')
  await mkdir(join(knowledgeDir, 'help'), { recursive: true })
  await mkdir(packsDir)
  const write = (slug: string, body: string) => writeFile(join(knowledgeDir, 'help', `${slug}.md`), `# ${slug}\n\n${body}\n`)
  await write('a', 'alpha text')
  await write('b', 'bravo text')
  await write('c', 'charlie text')
  return { knowledgeDir, packsDir, write }
}

beforeEach(async () => {
  if (!url) return
  await db`create schema if not exists sync_test`
  await migrate(db)
  await db`delete from knowledge_chunks`
})

test('first sync uploads everything, second is a no-op', { skip }, async () => {
  const { knowledgeDir, packsDir } = await fixture()
  const embedder = countingEmbedder()
  assert.deepEqual(await syncKnowledge({ db, embedder, knowledgeDir, packsDir }), { upload: 3, remove: 0 })
  const [row] = await db`select source, title, heading, pack, lang from knowledge_chunks where id = 'help/a#0'`
  assert.deepEqual({ ...row }, { source: 'help/a', title: 'a', heading: '', pack: 'support', lang: 'en' })
  assert.deepEqual(await syncKnowledge({ db, embedder, knowledgeDir, packsDir }), { upload: 0, remove: 0 })
  assert.equal(embedder.embedded, 3)
})

test('an edited doc is upserted in place', { skip }, async () => {
  const { knowledgeDir, packsDir, write } = await fixture()
  const embedder = countingEmbedder()
  await syncKnowledge({ db, embedder, knowledgeDir, packsDir })
  await write('b', 'bravo changed')
  const result = await syncKnowledge({ db, embedder, knowledgeDir, packsDir })
  assert.deepEqual(result, { upload: 1, remove: 0 })
  const [row] = await db`select body from knowledge_chunks where id = 'help/b#0'`
  assert.match(row!.body, /bravo changed/)
  assert.equal((await db`select 1 from knowledge_chunks`).length, 3)
})

test('a doc that shrinks removes its extra chunks', { skip }, async () => {
  const { knowledgeDir, packsDir, write } = await fixture()
  const embedder = countingEmbedder()
  await write('a', `${'x'.repeat(2000)}\n\n## Two\n\n${'y'.repeat(2000)}`)
  await syncKnowledge({ db, embedder, knowledgeDir, packsDir })
  assert.equal((await db`select 1 from knowledge_chunks where source = 'help/a'`).length, 2)
  await write('a', 'short')
  assert.deepEqual(await syncKnowledge({ db, embedder, knowledgeDir, packsDir }), { upload: 1, remove: 1 })
  assert.equal((await db`select 1 from knowledge_chunks where source = 'help/a'`).length, 1)
})

test('changing the model re-embeds everything', { skip }, async () => {
  const { knowledgeDir, packsDir } = await fixture()
  await syncKnowledge({ db, embedder: countingEmbedder('fake'), knowledgeDir, packsDir })
  const next = countingEmbedder('fake-2')
  assert.deepEqual(await syncKnowledge({ db, embedder: next, knowledgeDir, packsDir }), { upload: 3, remove: 0 })
  assert.equal(next.embedded, 3)
  const [row] = await db`select count(*)::int as n from knowledge_chunks where model = 'fake-2'`
  assert.equal(row!.n, 3)
})

test('dry run reports but writes and embeds nothing', { skip }, async () => {
  const { knowledgeDir, packsDir } = await fixture()
  const embedder = countingEmbedder()
  assert.deepEqual(await syncKnowledge({ db, embedder, knowledgeDir, packsDir, dryRun: true }), { upload: 3, remove: 0 })
  assert.equal(embedder.embedded, 0)
  assert.equal((await db`select 1 from knowledge_chunks`).length, 0)
})

test('a no-op sync never loads the model', { skip }, async () => {
  const { knowledgeDir, packsDir } = await fixture()
  const seed = createEmbedder({ model: 'Xenova/bge-m3', load: async () => async (t: string[]) => t.map(() => new Float32Array(1024)) })
  await syncKnowledge({ db, embedder: seed, knowledgeDir, packsDir })
  let loads = 0
  const spy = createEmbedder({ model: 'Xenova/bge-m3', load: async () => (loads++, async (t: string[]) => t.map(() => new Float32Array(1024))) })
  assert.deepEqual(await syncKnowledge({ db, embedder: spy, knowledgeDir, packsDir }), { upload: 0, remove: 0 })
  assert.equal(loads, 0)
})
