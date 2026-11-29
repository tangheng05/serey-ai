import { test, mock, after, before, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import postgres from 'postgres'
import type { Db } from '../src/db/client.ts'
import { migrate } from '../src/db/migrate.ts'
import { createEmbedder, createFakeEmbedder, type Embedder } from '../src/knowledge/embedder.ts'
import { createSearchCache, searchKnowledge } from '../src/knowledge/search.ts'
import { applyChunkChanges, checkKnowledge, type StoredChunk } from '../src/knowledge/store.ts'
import { syncKnowledge } from '../src/knowledge/sync-db.ts'
import { searchKnowledgeTool } from '../src/tools/search-knowledge.ts'
import type { ToolContext } from '../src/packs/types.ts'

const url = process.env.TEST_DATABASE_URL
const skip = url ? false : 'TEST_DATABASE_URL not set (docker compose up -d db)'
// Own schema, so this file does not race store/sync tests on knowledge_chunks.
const db = url ? postgres(url, { onnotice: () => {}, connection: { search_path: 'search_test,public' } }) : undefined!

const DIMS = 1024

before(async () => {
  if (!url) return
  await db`create schema if not exists search_test`
  await migrate(db)
})
after(() => db?.end())

function quiet() {
  return {
    warn: mock.method(console, 'warn', () => {}),
    error: mock.method(console, 'error', () => {}),
    log: mock.method(console, 'log', () => {}),
  }
}

beforeEach(async () => {
  quiet()
  if (url) await db`delete from knowledge_chunks`
})
afterEach(() => mock.restoreAll())

function vec(weights: Record<number, number>): Float32Array {
  const v = new Float32Array(DIMS)
  for (const [i, w] of Object.entries(weights)) v[Number(i)] = w
  const norm = Math.hypot(...v)
  return v.map((x) => x / norm)
}

function chunk(id: string, body: string, embedding: Float32Array, extra: Partial<StoredChunk> = {}): StoredChunk {
  return { id, pack: 'support', lang: 'en', source: id, title: id, heading: '', body, hash: id, model: 'fake', embedding, ...extra }
}

// Paraphrases map to a chosen vector; anything else gets the hash vector.
function testEmbedder(paraphrases: Record<string, Float32Array> = {}): Embedder & { calls: number } {
  const base = createFakeEmbedder(DIMS)
  const e = {
    ...base,
    calls: 0,
    async embedQuery(text: string) {
      e.calls++
      return paraphrases[text] ?? base.embedQuery(text)
    },
  }
  return e
}

// Stands in for a postgres.js tx: queries are awaitable and accept .signal().
function fakeTx(rows: unknown[], seen: string[] = []) {
  return (strings: TemplateStringsArray) => {
    seen.push(strings.join('?'))
    return Object.assign(Promise.resolve(rows), { signal: function (this: unknown) { return this } })
  }
}

const run = (query: string, embedder: Embedder, extra: { lang?: 'en' | 'kh' | 'nl'; pack?: string; limit?: number } = {}) =>
  searchKnowledge({ query, lang: extra.lang ?? 'en', pack: extra.pack, limit: extra.limit }, { db, embedder, cache: createSearchCache() })

test('keyword-only match is found', { skip }, async () => {
  await applyChunkChanges(db, [
    chunk('help/dns', 'Configure nameservers for your domain', vec({ 1: 1 })),
    chunk('help/pay', 'Pay with a card', vec({ 2: 1 })),
    chunk('help/post', 'Write a blog post', vec({ 3: 1 })),
  ], [])
  const hits = await run('nameservers', testEmbedder({ nameservers: vec({ 50: 1 }) }))
  assert.equal(hits[0]!.source, 'help/dns')
  assert.deepEqual(Object.keys(hits[0]!).sort(), ['score', 'source', 'text', 'title'])
  assert.equal(hits[0]!.text, 'Configure nameservers for your domain')
})

test('vector-only match is found', { skip }, async () => {
  await applyChunkChanges(db, [
    chunk('help/dns', 'Configure nameservers for your domain', vec({ 1: 1 })),
    chunk('help/pay', 'Pay with a card', vec({ 2: 1 })),
  ], [])
  const hits = await run('how do i hook up my web address', testEmbedder({ 'how do i hook up my web address': vec({ 1: 1 }) }))
  assert.equal(hits[0]!.source, 'help/dns')
})

test('a chunk in both lists outranks single-list ones; score is the fused score', { skip }, async () => {
  await applyChunkChanges(db, [
    chunk('help/kw', 'nameservers nameservers nameservers', vec({ 1: 1 })),
    chunk('help/both', 'nameservers', vec({ 2: 1 })),
    chunk('help/vec', 'unrelated words', vec({ 3: 1 })),
  ], [])
  const hits = await run('nameservers', testEmbedder({ nameservers: vec({ 2: 0.9, 3: 0.3 }) }))
  assert.deepEqual(hits.map((h) => h.source), ['help/both', 'help/kw', 'help/vec'])
  assert.ok(Math.abs(hits[0]!.score - (1 / 62 + 1 / 61 + 0.005)) < 1e-9)
})

test('same-language boost breaks a tie', { skip }, async () => {
  const v = vec({ 4: 1 })
  await applyChunkChanges(db, [
    chunk('help/a-en', 'renew your plan', v, { lang: 'en' }),
    chunk('help/a-nl', 'renew your plan', v, { lang: 'nl' }),
  ], [])
  const e = testEmbedder({ 'renew plan': v })
  assert.equal((await run('renew plan', e, { lang: 'nl' }))[0]!.source, 'help/a-nl')
  assert.equal((await run('renew plan', e, { lang: 'en' }))[0]!.source, 'help/a-en')
})

test('pack filter and limit', { skip }, async () => {
  const rows = Array.from({ length: 8 }, (_, i) => chunk(`help/s${i}`, `domain text ${i}`, vec({ [i + 1]: 1 })))
  rows.push(chunk('domains/d', 'domain text', vec({ 20: 1 }), { pack: 'domains' }))
  await applyChunkChanges(db, rows, [])
  const e = testEmbedder()
  assert.equal((await run('domain', e)).length, 6)
  assert.equal((await run('domain', e, { limit: 2 })).length, 2)
  assert.deepEqual((await run('domain', e, { pack: 'domains' })).map((h) => h.source), ['domains/d'])
})

test('user query syntax cannot break the keyword query', { skip }, async () => {
  await applyChunkChanges(db, [chunk('help/dns', 'Configure nameservers', vec({ 1: 1 }))], [])
  const hits = await run(`"unclosed -or OR & | ! ( ) :* '`, testEmbedder())
  assert.equal(hits.length, 1)
})

test('logs one structured line per search without the query', { skip }, async () => {
  const log = quiet()
  await applyChunkChanges(db, [chunk('help/dns', 'Configure nameservers', vec({ 1: 1 }))], [])
  const deps = { db, embedder: testEmbedder(), cache: createSearchCache() }
  await searchKnowledge({ query: 'secret nameservers', lang: 'kh' }, deps)
  await searchKnowledge({ query: 'secret nameservers', lang: 'kh' }, deps)
  const lines = log.log.mock.calls.map((c) => c.arguments[0] as string)
  assert.equal(lines.length, 2)
  const [first, second] = lines.map((l) => JSON.parse(l))
  assert.deepEqual(Object.keys(first).sort(), ['cached', 'evt', 'hits', 'lang', 'msEmbed', 'msSearch'])
  assert.deepEqual([first.evt, first.hits, first.lang, first.cached], ['search', 1, 'kh', false])
  assert.equal(typeof first.msEmbed, 'number')
  assert.equal(typeof first.msSearch, 'number')
  assert.equal(second.cached, true)
  assert.ok(lines.every((l) => !l.includes('secret')))
})

test('cache hit skips embed and SQL; key is trimmed and lowercased', async () => {
  let begins = 0
  const fakeDb = {
    begin: async (fn: (tx: unknown) => Promise<unknown>) => {
      begins++
      return fn(fakeTx([{ title: 'T', source: 'S', text: 'x', score: 0.1 }]))
    },
  } as unknown as Db
  const embedder = testEmbedder()
  const deps = { db: fakeDb, embedder, cache: createSearchCache() }
  const first = await searchKnowledge({ query: 'Hello ', lang: 'en' }, deps)
  const second = await searchKnowledge({ query: 'hello', lang: 'en' }, deps)
  assert.deepEqual(second, first)
  assert.deepEqual([embedder.calls, begins], [1, 1])
  await searchKnowledge({ query: 'hello', lang: 'nl' }, deps)
  await searchKnowledge({ query: 'hello', lang: 'en', pack: 'domains' }, deps)
  await searchKnowledge({ query: 'hello', lang: 'en', limit: 3 }, deps)
  assert.deepEqual([embedder.calls, begins], [4, 4])
})

test('slow embed plus hanging SQL returns [] within 2.5s and logs a timeout', async () => {
  const log = quiet()
  const embedder = testEmbedder()
  const slow = { ...embedder, embedQuery: async (t: string) => (await new Promise((r) => setTimeout(r, 1500)), embedder.embedQuery(t)) }
  const hangingDb = { begin: () => new Promise(() => {}) } as unknown as Db
  const cache = createSearchCache()
  const start = Date.now()
  assert.deepEqual(await searchKnowledge({ query: 'secret', lang: 'en' }, { db: hangingDb, embedder: slow, cache }), [])
  assert.ok(Date.now() - start < 2500)
  assert.deepEqual(JSON.parse(log.warn.mock.calls[0]!.arguments[0] as string), { evt: 'search_timeout' })
  assert.equal(JSON.parse(log.log.mock.calls[0]!.arguments[0] as string).hits, 0)

  const okDb = { begin: async (fn: (tx: unknown) => Promise<unknown>) => fn(fakeTx([])) } as unknown as Db
  await searchKnowledge({ query: 'secret', lang: 'en' }, { db: okDb, embedder, cache })
  assert.equal(embedder.calls, 2, 'timeouts are not cached')
})

test('a search still queued for a connection at the deadline sends no query', async () => {
  const log = quiet()
  const seen: string[] = []
  let settled: Promise<unknown> | undefined
  const queuedDb = {
    begin: (fn: (tx: unknown) => Promise<unknown>) =>
      (settled = new Promise((r) => setTimeout(r, 2100)).then(() => fn(fakeTx([], seen)))),
  } as unknown as Db
  const start = Date.now()
  const hits = await searchKnowledge({ query: 'q', lang: 'en' }, { db: queuedDb, embedder: testEmbedder(), cache: createSearchCache() })
  assert.deepEqual(hits, [])
  assert.ok(Date.now() - start < 2100)
  await assert.rejects(settled!, { name: 'AbortError' })
  assert.deepEqual(seen, [])
  assert.equal(log.error.mock.callCount(), 0)
})

test('a running search query is cancelled at the deadline', { skip }, async () => {
  await applyChunkChanges(db, [chunk('help/dns', 'Configure nameservers', vec({ 1: 1 }))], [])
  const holder = await db.reserve()
  const running = () => db`
    select count(*)::int as n from pg_stat_activity
    where datname = current_database() and state = 'active' and query like '%with vec as%' and pid <> pg_backend_pid()`
  try {
    await holder`begin`
    await holder`lock table knowledge_chunks in access exclusive mode`
    const embedder = testEmbedder()
    // Embed takes 1s, so statement_timeout alone would not end the query before ~3s.
    const slow = { ...embedder, embedQuery: async (t: string) => (await new Promise((r) => setTimeout(r, 1000)), embedder.embedQuery(t)) }
    const start = Date.now()
    assert.deepEqual(await searchKnowledge({ query: 'nameservers', lang: 'en' }, { db, embedder: slow, cache: createSearchCache() }), [])
    assert.ok(Date.now() - start < 2500)
    let n = 1
    for (let i = 0; i < 20 && n > 0; i++) {
      await new Promise((r) => setTimeout(r, 25))
      n = (await running())[0]!.n
    }
    assert.equal(n, 0)
    assert.ok(Date.now() - start < 2800, 'cancelled before statement_timeout')
  } finally {
    await holder`rollback`
    holder.release()
  }
})

test('errors return [] with search_failed and are not cached', async () => {
  const log = quiet()
  let begins = 0
  const badDb = { begin: async () => (begins++, Promise.reject(new Error('connection refused'))) } as unknown as Db
  const deps = { db: badDb, embedder: testEmbedder(), cache: createSearchCache() }
  assert.deepEqual(await searchKnowledge({ query: 'secret', lang: 'en' }, deps), [])
  await searchKnowledge({ query: 'secret', lang: 'en' }, deps)
  assert.equal(begins, 2)
  const line = log.error.mock.calls[0]!.arguments[0] as string
  assert.deepEqual(JSON.parse(line), { evt: 'search_failed', error: 'Error: connection refused' })
  assert.ok(!line.includes('secret'))
})

test('tool describes the query and maps hits without score', async () => {
  const fakeDb = { begin: async (fn: (tx: unknown) => Promise<unknown>) => fn(fakeTx([{ title: 'T', source: 'S', text: 'x', score: 1 }])) } as unknown as Db
  const ctx = { db: fakeDb, embedder: testEmbedder(), lang: 'en', page: '/', identity: {} } as unknown as ToolContext
  const t = searchKnowledgeTool(ctx)
  const schema = (t.inputSchema as any).shape.query
  assert.equal(
    schema.description,
    "A standalone search query, in the user's language or English, rewritten so it makes sense without the chat history.",
  )
  const out = await (t.execute as any)({ query: 'tool test q' }, { toolCallId: '1', messages: [] })
  assert.deepEqual(out, [{ title: 'T', source: 'S', text: 'x' }])
})

test('tool without an embedder returns [] and logs search_unavailable', async () => {
  const log = quiet()
  const ctx = { db: {}, lang: 'nl', page: '/', identity: {} } as unknown as ToolContext
  const out = await (searchKnowledgeTool(ctx).execute as any)({ query: 'secret' }, { toolCallId: '1', messages: [] })
  assert.deepEqual(out, [])
  const line = log.warn.mock.calls[0]!.arguments[0] as string
  assert.deepEqual(JSON.parse(line), { evt: 'search_unavailable', lang: 'nl' })
})

test('real model: committed knowledge answers en, kh and nl queries', {
  skip: url && process.env.EMBED_TEST === '1' ? false : 'needs TEST_DATABASE_URL and EMBED_TEST=1',
  timeout: 600_000,
}, async () => {
  const real = postgres(url!, { onnotice: () => {}, connection: { search_path: 'search_real_test,public' } })
  try {
    await real`create schema if not exists search_real_test`
    await migrate(real)
    const root = new URL('..', import.meta.url)
    const embedder = createEmbedder({
      model: 'Xenova/bge-m3',
      dtype: 'q8',
      cacheDir: fileURLToPath(new URL(process.env.MODEL_CACHE_DIR ?? '.cache/models', root)),
    })
    await syncKnowledge({
      db: real,
      embedder,
      knowledgeDir: fileURLToPath(new URL('knowledge', root)),
      packsDir: fileURLToPath(new URL('src/packs', root)),
    })
    await embedder.warm()
    const items = JSON.parse(await readFile(new URL('evals/retrieval.json', root), 'utf8')) as {
      id: string; lang: 'en' | 'kh' | 'nl'; query: string; expected: string[]
    }[]
    const log = quiet()
    for (const id of ['en-01', 'kh-02', 'nl-03']) {
      const item = items.find((i) => i.id === id)!
      const hits = await searchKnowledge({ query: item.query, lang: item.lang }, { db: real, embedder, cache: createSearchCache() })
      const line = JSON.parse(log.log.mock.calls.at(-1)!.arguments[0] as string)
      process.stderr.write(`${id} top3=${hits.slice(0, 3).map((h) => h.source).join(',')} msEmbed=${line.msEmbed} msSearch=${line.msSearch}\n`)
      assert.ok(hits.slice(0, 3).some((h) => item.expected.includes(h.source)), id)
    }
  } finally {
    await real.end()
  }
})

test('query is truncated to 500 chars before embedding', async () => {
  const seen: string[] = []
  const e = { ...testEmbedder(), async embedQuery(t: string) { seen.push(t); return new Float32Array(DIMS) } }
  const fakeDb = { begin: async (fn: (tx: unknown) => Promise<unknown>) => fn(fakeTx([])) } as unknown as Db
  await searchKnowledge({ query: `  ${'a'.repeat(900)}  `, lang: 'en' }, { db: fakeDb, embedder: e, cache: createSearchCache() })
  assert.equal(seen[0]!.length, 500)
})

test('search ignores chunks from another model', { skip }, async () => {
  await applyChunkChanges(db, [
    chunk('help/old', 'nameservers', vec({ 1: 1 }), { model: 'other@x:q8' }),
    chunk('help/new', 'nameservers', vec({ 2: 1 })),
  ], [])
  const hits = await run('nameservers', testEmbedder())
  assert.deepEqual(hits.map((h) => h.source), ['help/new'])
})

test('checkKnowledge reports empty, mismatch and ok', { skip }, async () => {
  const log = quiet()
  assert.equal(await checkKnowledge(db, 'fake'), 'empty')
  await applyChunkChanges(db, [chunk('help/a', 'x', vec({ 1: 1 }), { model: 'other' })], [])
  assert.equal(await checkKnowledge(db, 'fake'), 'mismatch')
  await db`update knowledge_chunks set model = 'fake'`
  assert.equal(await checkKnowledge(db, 'fake'), 'ok')
  const events = log.warn.mock.calls.map((c) => JSON.parse(c.arguments[0] as string).evt)
  assert.deepEqual(events, ['knowledge_empty', 'knowledge_model_mismatch'])
})
