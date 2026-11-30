import { test, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import postgres from 'postgres'
import { migrate } from '../src/db/migrate.ts'
import { createFakeEmbedder, type Embedder } from '../src/knowledge/embedder.ts'
import { scheduleSiteSync } from '../src/knowledge/schedule.ts'
import type { SitePayload } from '../src/knowledge/site.ts'

const url = process.env.TEST_DATABASE_URL
const skip = url ? false : 'TEST_DATABASE_URL not set (docker compose up -d db)'
const db = url ? postgres(url, { onnotice: () => {}, connection: { search_path: 'schedule_test,public' } }) : undefined!

after(() => db?.end())

beforeEach(async () => {
  if (!url) return
  await db`create schema if not exists schedule_test`
  await migrate(db)
  await db`delete from knowledge_chunks`
  await db`delete from site_knowledge`
})

const payload: SitePayload = {
  version: 'v1',
  guides: [{ slug: 'g', topic: 't', title: 'Guide', summary: 'Sum.' }],
  faq: [],
}

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'sched-'))
  const knowledgeDir = join(root, 'knowledge')
  const packsDir = join(root, 'packs')
  await mkdir(knowledgeDir)
  await mkdir(packsDir)
  let calls = 0
  const fetchFn = (async () => {
    calls++
    await new Promise((r) => setTimeout(r, 20))
    return new Response(JSON.stringify(payload))
  }) as typeof fetch
  const opts = { db, embedder: createFakeEmbedder(1024), config: { siteKnowledgeUrl: 'http://x' }, knowledgeDir, packsDir, fetch: fetchFn }
  return { opts, calls: () => calls }
}

const capture = () => {
  const lines: string[] = []
  const log = console.log
  const err = console.error
  console.log = (m: unknown) => void lines.push(String(m))
  console.error = (m: unknown) => void lines.push(String(m))
  return {
    lines,
    restore: () => {
      console.log = log
      console.error = err
    },
  }
}

test('a missing or stale fetched_at triggers one run at start', { skip }, async () => {
  const { opts, calls } = await setup()
  const a = scheduleSiteSync(opts)
  await a.ready
  a.stop()
  assert.equal(calls(), 1)

  await db`update site_knowledge set fetched_at = now() - interval '25 hours'`
  const b = scheduleSiteSync(opts)
  await b.ready
  b.stop()
  assert.equal(calls(), 2)
})

test('a fresh fetched_at does not trigger a run at start', { skip }, async () => {
  const { opts, calls } = await setup()
  await db`insert into site_knowledge (id, version, payload) values (1, 'v1', ${db.json(payload as never)})`
  const s = scheduleSiteSync(opts)
  await s.ready
  s.stop()
  assert.equal(calls(), 0)
})

test('concurrent runNow calls cause a single fetch', { skip }, async () => {
  const { opts, calls } = await setup()
  await db`insert into site_knowledge (id, version, payload) values (1, 'v1', ${db.json(payload as never)})`
  const s = scheduleSiteSync(opts)
  await s.ready
  await Promise.all([s.runNow(), s.runNow()])
  s.stop()
  assert.equal(calls(), 1)
})

test('a held advisory lock makes runNow skip', { skip }, async () => {
  const { opts, calls } = await setup()
  await db`insert into site_knowledge (id, version, payload) values (1, 'v1', ${db.json(payload as never)})`
  const s = scheduleSiteSync(opts)
  await s.ready
  const other = await db.reserve()
  await other`select pg_advisory_lock(hashtext('site_knowledge'))`
  try {
    await s.runNow()
    assert.equal(calls(), 0)
  } finally {
    await other`select pg_advisory_unlock(hashtext('site_knowledge'))`
    other.release()
  }
  await s.runNow()
  s.stop()
  assert.equal(calls(), 1)
})

test('an embedder error is logged and does not throw', { skip }, async () => {
  const { opts } = await setup()
  await db`insert into site_knowledge (id, version, payload) values (1, 'v1', ${db.json(payload as never)})`
  const embedder: Embedder = { ...createFakeEmbedder(1024), embedDocs: async () => { throw new Error('boom') } }
  const s = scheduleSiteSync({ ...opts, embedder })
  await s.ready
  const cap = capture()
  try {
    await s.runNow()
  } finally {
    cap.restore()
    s.stop()
  }
  assert.ok(cap.lines.some((l) => l.includes('site_knowledge_failed') && l.includes('boom')))
})

test('success logs site_knowledge_synced', { skip }, async () => {
  const { opts } = await setup()
  await db`insert into site_knowledge (id, version, payload) values (1, 'v1', ${db.json(payload as never)})`
  const s = scheduleSiteSync(opts)
  await s.ready
  const cap = capture()
  try {
    await s.runNow()
  } finally {
    cap.restore()
    s.stop()
  }
  const line = cap.lines.find((l) => l.includes('site_knowledge_synced'))!
  const evt = JSON.parse(line)
  assert.equal(evt.version, 'v1')
  assert.equal(evt.source, 'fresh')
  assert.equal(evt.upload, 1)
})

test('a fetch failure logs site_knowledge_failed even when the stored payload is used', { skip }, async () => {
  const { opts } = await setup()
  await db`insert into site_knowledge (id, version, payload) values (1, 'v1', ${db.json(payload as never)})`
  const offline = (async () => {
    throw new Error('offline')
  }) as typeof fetch
  const s = scheduleSiteSync({ ...opts, fetch: offline })
  await s.ready
  const cap = capture()
  try {
    await s.runNow()
  } finally {
    cap.restore()
    s.stop()
  }
  const failed = cap.lines.find((l) => l.includes('site_knowledge_failed'))!
  assert.equal(JSON.parse(failed).reason, 'offline')
})
