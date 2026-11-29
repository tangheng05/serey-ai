import { test, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createDb } from '../src/db/client.ts'
import { migrate } from '../src/db/migrate.ts'
import { applyChunkChanges, listChunkHashes, type StoredChunk } from '../src/knowledge/store.ts'

const url = process.env.TEST_DATABASE_URL
const skip = url ? false : 'TEST_DATABASE_URL not set (docker compose up -d db)'
const db = url ? createDb(url) : undefined!

after(() => db?.end())

const DIMS = 1024

function chunk(id: string, hash: string, seed = 1): StoredChunk {
  const embedding = new Float32Array(DIMS)
  embedding[seed] = 1
  return { id, pack: 'support', lang: 'en', source: 'a.md', title: 'T', heading: '', body: `body ${id}`, hash, model: 'test', embedding }
}

beforeEach(async () => {
  if (!url) return
  await migrate(db)
  await db`delete from knowledge_chunks`
})

const sorted = (rows: { id: string; hash: string }[]) => rows.toSorted((a, b) => a.id.localeCompare(b.id))

test('insert, list, update and remove chunks', { skip }, async () => {
  await applyChunkChanges(db, [chunk('a', 'h1'), chunk('b', 'h2', 2), chunk('c', 'h3', 3)], [])
  assert.deepEqual(sorted(await listChunkHashes(db)), [
    { id: 'a', hash: 'h1' },
    { id: 'b', hash: 'h2' },
    { id: 'c', hash: 'h3' },
  ])

  await applyChunkChanges(db, [chunk('b', 'h2x', 4)], ['c'])
  assert.deepEqual(sorted(await listChunkHashes(db)), [
    { id: 'a', hash: 'h1' },
    { id: 'b', hash: 'h2x' },
  ])
})

test('stores the embedding and fills tsv', { skip }, async () => {
  await applyChunkChanges(db, [chunk('a', 'h1', 5)], [])
  const [row] = await db`select embedding::text as e, tsv @@ plainto_tsquery('simple', 'body') as hit from knowledge_chunks`
  assert.ok(row!.e.startsWith('[0,0,0,0,0,1,'))
  assert.equal(row!.hit, true)
})

test('a failure rolls back upserts and removals', { skip }, async () => {
  await applyChunkChanges(db, [chunk('a', 'h1'), chunk('x', 'hx', 2)], [])
  const bad = { ...chunk('b', 'h2', 3), model: null as unknown as string }
  await assert.rejects(applyChunkChanges(db, [chunk('a', 'changed', 4), bad], ['x']))
  assert.deepEqual(sorted(await listChunkHashes(db)), [
    { id: 'a', hash: 'h1' },
    { id: 'x', hash: 'hx' },
  ])
})
