import { test, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import postgres from 'postgres'
import { migrate } from '../src/db/migrate.ts'
import { createFakeEmbedder } from '../src/knowledge/embedder.ts'
import { fetchSitePayload, resolveSite, siteDocs, type SitePayload } from '../src/knowledge/site.ts'
import { syncKnowledge } from '../src/knowledge/sync-db.ts'

const url = process.env.TEST_DATABASE_URL
const skip = url ? false : 'TEST_DATABASE_URL not set (docker compose up -d db)'
const db = url ? postgres(url, { onnotice: () => {}, connection: { search_path: 'site_test,public' } }) : undefined!

after(() => db?.end())

beforeEach(async () => {
  if (!url) return
  await db`create schema if not exists site_test`
  await migrate(db)
  await db`delete from knowledge_chunks`
  await db`delete from site_knowledge`
})

const payload = (version = 'v1'): SitePayload => ({
  version,
  guides: [
    {
      slug: 'create-account',
      topic: 'getting-started',
      title: 'Create a free account',
      summary: 'Sign up.',
      video: { en: { url: 'https://storage.serey.io/videos/a.mp4' } },
      sections: [{ heading: 'What you need', text: 'Nothing to install.' }],
      i18n: { nl: { title: 'Maak een gratis account', summary: 'Meld je aan.' } },
    },
  ],
  faq: [
    {
      id: 'billing',
      title: { en: 'Billing', nl: 'Betalingen' },
      items: [{ q: { en: 'Is it free?', nl: 'Is het gratis?' }, a: { en: ['Yes.', 'For 30 days.'], nl: ['Ja.', 'Voor 30 dagen.'] } }],
    },
  ],
})

const json = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch
const failing = (async () => {
  throw new Error('offline')
}) as typeof fetch

test('siteDocs builds en and nl guide docs with the video line', () => {
  const docs = siteDocs(payload())
  const en = docs.find((d) => d.fields.source === 'help/create-account')!
  const nl = docs.find((d) => d.fields.source === 'help/create-account.nl')!
  assert.equal(en.fields.lang, 'en')
  assert.match(en.markdown, /Video: https:\/\/storage\.serey\.io\/videos\/a\.mp4/)
  assert.equal(nl.fields.lang, 'nl')
  assert.equal(nl.fields.title, 'Maak een gratis account')
  assert.match(nl.markdown, /Nothing to install/)
  assert.ok(docs.every((d) => d.fields.pack === 'support'))
})

test('siteDocs builds a faq doc per group and language', () => {
  const docs = siteDocs(payload())
  const en = docs.find((d) => d.fields.source === 'faq/billing')!
  const nl = docs.find((d) => d.fields.source === 'faq/billing.nl')!
  assert.match(en.markdown, /## Is it free\?\n\nYes\.\n\nFor 30 days\./)
  assert.equal(nl.fields.lang, 'nl')
  assert.match(nl.markdown, /## Is het gratis\?\n\nJa\./)
})

test('fetchSitePayload rejects bad responses', async () => {
  for (const f of [json({}, 500), (async () => new Response('nope')) as typeof fetch, json({ guides: [{}] }), json({ version: 'v', guides: [], faq: [] }), failing]) {
    assert.equal((await fetchSitePayload('http://x', f)).ok, false)
  }
  const ok = await fetchSitePayload('http://x', json(payload()))
  assert.equal(ok.ok, true)
})

test('resolveSite falls back to the stored payload', { skip }, async () => {
  assert.equal((await resolveSite(db, 'http://x', json(payload()))).source, 'fresh')
  const r = await resolveSite(db, 'http://x', failing)
  assert.equal(r.source, 'stored')
  assert.equal(r.version, 'v1')
  assert.ok(r.docs.length > 0)
})

test('resolveSite with nothing stored returns none and sync keeps help chunks', { skip }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'site-'))
  const knowledgeDir = join(root, 'knowledge')
  const packsDir = join(root, 'packs')
  await mkdir(join(knowledgeDir, 'help'), { recursive: true })
  await mkdir(packsDir)
  await writeFile(join(knowledgeDir, 'help', 'x.md'), '# x\n\nxray text\n')
  const embedder = createFakeEmbedder(1024)
  await syncKnowledge({ db, embedder, knowledgeDir, packsDir })
  assert.deepEqual(await resolveSite(db, 'http://x', failing), { docs: [], source: 'none', reason: 'offline' })

  await rm(join(knowledgeDir, 'help', 'x.md'))
  await writeFile(join(knowledgeDir, 'other.md'), '# other\n\nbody\n')
  await syncKnowledge({ db, embedder, knowledgeDir, packsDir, site: { url: 'http://x', fetch: failing } })
  const sources = (await db`select source from knowledge_chunks order by source`).map((r) => r.source)
  assert.deepEqual(sources, ['help/x', 'other'])
})

test('with no site payload, repo help docs are not re-embedded and kept site chunks stay', { skip }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'site-'))
  const knowledgeDir = join(root, 'knowledge')
  const packsDir = join(root, 'packs')
  await mkdir(join(knowledgeDir, 'help'), { recursive: true })
  await mkdir(packsDir)
  await writeFile(join(knowledgeDir, 'help', 'x.md'), '# x\n\nxray text\n')
  const embedder = createFakeEmbedder(1024)
  await syncKnowledge({ db, embedder, knowledgeDir, packsDir, site: { url: 'http://x', fetch: json(payload()) } })
  await db`delete from site_knowledge`
  const site = { url: 'http://x', fetch: failing }
  for (let i = 0; i < 2; i++) {
    const result = await syncKnowledge({ db, embedder, knowledgeDir, packsDir, site })
    assert.deepEqual([result.upload, result.remove, result.site?.source], [0, 0, 'none'])
  }
  const sources = (await db`select source from knowledge_chunks order by source`).map((r) => r.source)
  assert.ok(sources.includes('faq/billing') && sources.includes('help/x'))
})

test('site docs replace repo docs with the same source', { skip }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'site-'))
  const knowledgeDir = join(root, 'knowledge')
  const packsDir = join(root, 'packs')
  await mkdir(join(knowledgeDir, 'help'), { recursive: true })
  await mkdir(packsDir)
  await writeFile(join(knowledgeDir, 'help', 'create-account.md'), '# Old snapshot\n\nstale\n')
  const embedder = createFakeEmbedder(1024)
  await syncKnowledge({ db, embedder, knowledgeDir, packsDir, site: { url: 'http://x', fetch: json(payload()) } })
  const rows = await db`select title from knowledge_chunks where source = 'help/create-account'`
  assert.deepEqual(rows.map((r) => r.title), ['Create a free account'])
})

test('a new version replaces the stored row as stale, the same version leaves it untouched', { skip }, async () => {
  await resolveSite(db, 'http://x', json(payload('v1')))
  const [a] = await db`select fetched_at, version, payload from site_knowledge`
  assert.equal(new Date(a!.fetched_at).getTime(), 0)
  await db`update site_knowledge set fetched_at = now()`
  const [b] = await db`select fetched_at, version, payload from site_knowledge`
  await resolveSite(db, 'http://x', json(payload('v1')))
  const [c] = await db`select fetched_at, version, payload from site_knowledge`
  assert.deepEqual(c, b)
  await resolveSite(db, 'http://x', json(payload('v2')))
  const rows = await db`select version, fetched_at from site_knowledge`
  assert.deepEqual(rows.map((r) => r.version), ['v2'])
  assert.equal(new Date(rows[0]!.fetched_at).getTime(), 0)
})

test('a dry run writes nothing', { skip }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'site-'))
  const knowledgeDir = join(root, 'knowledge')
  const packsDir = join(root, 'packs')
  await mkdir(knowledgeDir)
  await mkdir(packsDir)
  const embedder = createFakeEmbedder(1024)
  const snap = async () => ({
    site: [...(await db`select version, fetched_at, payload from site_knowledge`)],
    chunks: [...(await db`select id, hash from knowledge_chunks order by id`)],
  })
  await syncKnowledge({ db, embedder, knowledgeDir, packsDir, dryRun: true, site: { url: 'http://x', fetch: json(payload('v1')) } })
  assert.deepEqual(await snap(), { site: [], chunks: [] })

  await syncKnowledge({ db, embedder, knowledgeDir, packsDir, site: { url: 'http://x', fetch: json(payload('v1')) } })
  const before = await snap()
  const r = await syncKnowledge({ db, embedder, knowledgeDir, packsDir, dryRun: true, site: { url: 'http://x', fetch: json(payload('v2')) } })
  assert.equal(r.site?.version, 'v2')
  assert.deepEqual(await snap(), before)
})

test('fetchSitePayload rejects malformed guides and faq', async () => {
  const good = payload()
  const bad = [
    { ...good, guides: [{ ...good.guides[0], slug: '' }] },
    { ...good, guides: [{ ...good.guides[0], title: 5 }] },
    { ...good, guides: [good.guides[0], null] },
    { ...good, faq: 'x' },
    { ...good, faq: [{ id: 'a', title: {}, items: 'nope' }] },
    { ...good, faq: [{ id: 'a', title: {}, items: [{ q: {} }] }] },
    { ...good, faq: [{ title: {}, items: [] }] },
  ]
  for (const b of bad) assert.equal((await fetchSitePayload('http://x', json(b))).ok, false, JSON.stringify(b).slice(0, 60))
})

test('a stored row that cannot become docs counts as none', { skip }, async () => {
  await db`insert into site_knowledge (id, version, payload) values (1, 'old', ${db.json({ version: 'old', guides: [null] } as never)})`
  const r = await resolveSite(db, 'http://x', failing)
  assert.equal(r.source, 'none')
  assert.deepEqual(r.docs, [])
})

test('resolveSite reports the fetch failure reason', { skip }, async () => {
  assert.equal((await resolveSite(db, 'http://x', failing)).reason, 'offline')
  await resolveSite(db, 'http://x', json(payload()))
  assert.equal((await resolveSite(db, 'http://x', json({}, 503))).reason, 'status 503')
})

test('fetchSitePayload sends a user agent and a timeout signal, and maps aborts to ok:false', async () => {
  let init: RequestInit | undefined
  const spy = (async (_u: unknown, i?: RequestInit) => {
    init = i
    return new Response(JSON.stringify(payload()))
  }) as typeof fetch
  assert.equal((await fetchSitePayload('http://x', spy)).ok, true)
  assert.deepEqual(init?.headers, { 'user-agent': 'serey-ai' })
  assert.ok(init?.signal instanceof AbortSignal)

  const aborted = (async () => {
    throw new DOMException('timed out', 'TimeoutError')
  }) as typeof fetch
  assert.equal((await fetchSitePayload('http://x', aborted)).ok, false)
})
