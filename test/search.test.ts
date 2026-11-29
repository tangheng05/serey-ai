import { test, mock, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { searchKnowledge, createSearchCache } from '../src/knowledge/search.ts'
import { searchKnowledgeTool } from '../src/tools/search-knowledge.ts'
import type { Config } from '../src/config.ts'
import type { ToolContext } from '../src/packs/types.ts'

const config = { xaiApiKey: 'key', xaiCollectionId: 'collection_1' } as Config

const match = { chunk_content: 'hello', score: 0.9, fields: { title: 'T', source: 'S' } }

function fakeFetch(respond: (body: any, n: number) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit; body: any }[] = []
  const f = (async (url: any, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    calls.push({ url: String(url), init, body })
    return respond(body, calls.length)
  }) as unknown as typeof fetch
  return { f, calls }
}

const json = (matches: unknown[]) => new Response(JSON.stringify({ matches }))

function hang(): typeof fetch {
  return ((_url: any, init: RequestInit) =>
    new Promise((_res, rej) => {
      init.signal?.addEventListener('abort', () => rej(init.signal!.reason))
    })) as unknown as typeof fetch
}

function quiet() {
  return {
    warn: mock.method(console, 'warn', () => {}),
    error: mock.method(console, 'error', () => {}),
    log: mock.method(console, 'log', () => {}),
  }
}

beforeEach(() => void quiet())
afterEach(() => mock.restoreAll())

test('sends hybrid search with lang filter and maps hits', async () => {
  const { f, calls } = fakeFetch(() => json([match]))
  const hits = await searchKnowledge({ query: 'q', lang: 'kh' }, { config, fetch: f, cache: createSearchCache() })
  assert.equal(calls[0].url, 'https://api.x.ai/v1/documents/search')
  assert.equal((calls[0].init.headers as Record<string, string>).authorization ?? (calls[0].init.headers as any).Authorization, 'Bearer key')
  assert.equal(calls[0].body.retrieval_mode.type, 'hybrid')
  assert.equal(calls[0].body.limit, 6)
  assert.deepEqual(calls[0].body.source, { collection_ids: ['collection_1'] })
  assert.equal(calls[0].body.filter, 'lang = "kh"')
  assert.deepEqual(hits, [{ title: 'T', source: 'S', text: 'hello', score: 0.9 }])
})

test('missing fields map to empty strings', async () => {
  const { f } = fakeFetch(() => json([{ chunk_content: 'x', score: 1 }]))
  const hits = await searchKnowledge({ query: 'q', lang: 'en' }, { config, fetch: f, cache: createSearchCache() })
  assert.deepEqual(hits, [{ title: '', source: '', text: 'x', score: 1 }])
})

test('zero kh hits retries with en', async () => {
  const { f, calls } = fakeFetch((_b, n) => json(n === 1 ? [] : [match]))
  const hits = await searchKnowledge({ query: 'q', lang: 'kh' }, { config, fetch: f, cache: createSearchCache() })
  assert.equal(calls.length, 2)
  assert.equal(calls[1].body.filter, 'lang = "en"')
  assert.equal(hits.length, 1)
})

test('zero en hits does not retry', async () => {
  const { f, calls } = fakeFetch(() => json([]))
  await searchKnowledge({ query: 'q', lang: 'en' }, { config, fetch: f, cache: createSearchCache() })
  assert.equal(calls.length, 1)
})

test('pack adds filter clause', async () => {
  const { f, calls } = fakeFetch(() => json([match]))
  await searchKnowledge({ query: 'q', lang: 'en', pack: 'domains' }, { config, fetch: f, cache: createSearchCache() })
  assert.equal(calls[0].body.filter, 'lang = "en" AND pack = "domains"')
})

test('hanging fetch returns [] within 2.5s and warns', async () => {
  const log = quiet()
  const start = Date.now()
  const hits = await searchKnowledge({ query: 'q', lang: 'en' }, { config, fetch: hang(), cache: createSearchCache() })
  assert.deepEqual(hits, [])
  assert.ok(Date.now() - start < 2500)
  assert.equal(log.warn.mock.callCount(), 1)
  mock.restoreAll()
})

test('one deadline covers the en retry', async () => {
  const log = quiet()
  let n = 0
  const f = ((url: any, init: RequestInit) => {
    n++
    return n === 1 ? new Promise((r) => setTimeout(() => r(json([])), 1500)) : hang()(url, init)
  }) as unknown as typeof fetch
  const start = Date.now()
  const hits = await searchKnowledge({ query: 'q', lang: 'kh' }, { config, fetch: f, cache: createSearchCache() })
  assert.deepEqual(hits, [])
  assert.ok(Date.now() - start < 2500)
  mock.restoreAll()
  void log
})

test('500 returns [] and logs error', async () => {
  const log = quiet()
  const { f } = fakeFetch(() => new Response('boom', { status: 500 }))
  assert.deepEqual(await searchKnowledge({ query: 'q', lang: 'en' }, { config, fetch: f, cache: createSearchCache() }), [])
  assert.equal(log.error.mock.callCount(), 1)
  mock.restoreAll()
})

test('malformed body returns [] and logs error', async () => {
  const log = quiet()
  const { f } = fakeFetch(() => new Response('not json'))
  assert.deepEqual(await searchKnowledge({ query: 'q', lang: 'en' }, { config, fetch: f, cache: createSearchCache() }), [])
  assert.equal(log.error.mock.callCount(), 1)
  mock.restoreAll()
})

test('logs one structured line per search without the query', async () => {
  const log = quiet()
  const { f } = fakeFetch(() => json([match]))
  const deps = { config, fetch: f, cache: createSearchCache() }
  await searchKnowledge({ query: 'secret words', lang: 'en' }, deps)
  await searchKnowledge({ query: 'secret words', lang: 'en' }, deps)
  const lines = log.log.mock.calls.map((c) => c.arguments[0] as string)
  assert.equal(lines.length, 2)
  const [first, second] = lines.map((l) => JSON.parse(l))
  assert.deepEqual([first.evt, first.hits, first.lang, first.cached], ['search', 1, 'en', false])
  assert.equal(second.cached, true)
  assert.equal(typeof first.msSearch, 'number')
  assert.ok(lines.every((l) => !l.includes('secret')))
  mock.restoreAll()
})

test('failures and timeouts log structured lines', async () => {
  const log = quiet()
  const { f } = fakeFetch(() => new Response('boom', { status: 500 }))
  await searchKnowledge({ query: 'q', lang: 'en' }, { config, fetch: f, cache: createSearchCache() })
  assert.equal(JSON.parse(log.error.mock.calls[0].arguments[0] as string).evt, 'search_failed')
  await searchKnowledge({ query: 'q', lang: 'en' }, { config, fetch: hang(), cache: createSearchCache() })
  assert.deepEqual(JSON.parse(log.warn.mock.calls[0].arguments[0] as string), { evt: 'search_timeout' })
  mock.restoreAll()
})

test('cache: same query twice hits fetch once, normalised key', async () => {
  const { f, calls } = fakeFetch(() => json([match]))
  const deps = { config, fetch: f, cache: createSearchCache() }
  await searchKnowledge({ query: 'Hello ', lang: 'en' }, deps)
  await searchKnowledge({ query: 'hello', lang: 'en' }, deps)
  assert.equal(calls.length, 1)
  await searchKnowledge({ query: 'hello', lang: 'nl' }, deps)
  assert.equal(calls.length, 2)
})

test('cache: expires after 5 minutes', async () => {
  let t = 0
  const { f, calls } = fakeFetch(() => json([match]))
  const deps = { config, fetch: f, cache: createSearchCache({ now: () => t }) }
  await searchKnowledge({ query: 'q', lang: 'en' }, deps)
  t = 5 * 60_000 - 1
  await searchKnowledge({ query: 'q', lang: 'en' }, deps)
  assert.equal(calls.length, 1)
  t = 5 * 60_000 + 1
  await searchKnowledge({ query: 'q', lang: 'en' }, deps)
  assert.equal(calls.length, 2)
})

test('cache: empty 2xx result is cached, errors and timeouts are not', async () => {
  quiet()
  const empty = fakeFetch(() => json([]))
  const deps = { config, fetch: empty.f, cache: createSearchCache() }
  await searchKnowledge({ query: 'q', lang: 'en' }, deps)
  await searchKnowledge({ query: 'q', lang: 'en' }, deps)
  assert.equal(empty.calls.length, 1)

  const bad = fakeFetch(() => new Response('x', { status: 500 }))
  const cache = createSearchCache()
  await searchKnowledge({ query: 'q', lang: 'en' }, { config, fetch: bad.f, cache })
  await searchKnowledge({ query: 'q', lang: 'en' }, { config, fetch: bad.f, cache })
  assert.equal(bad.calls.length, 2)

  const hits = await searchKnowledge({ query: 'q', lang: 'en' }, { config, fetch: hang(), cache })
  assert.deepEqual(hits, [])
  const ok = fakeFetch(() => json([match]))
  await searchKnowledge({ query: 'q', lang: 'en' }, { config, fetch: ok.f, cache })
  assert.equal(ok.calls.length, 1)
  mock.restoreAll()
})

test('cache: evicts least recently used beyond 500', async () => {
  const { f, calls } = fakeFetch(() => json([match]))
  const deps = { config, fetch: f, cache: createSearchCache() }
  for (let i = 0; i < 500; i++) await searchKnowledge({ query: `q${i}`, lang: 'en' }, deps)
  await searchKnowledge({ query: 'q0', lang: 'en' }, deps) // refresh q0
  await searchKnowledge({ query: 'new', lang: 'en' }, deps) // evicts q1
  assert.equal(calls.length, 501)
  await searchKnowledge({ query: 'q0', lang: 'en' }, deps)
  assert.equal(calls.length, 501)
  await searchKnowledge({ query: 'q1', lang: 'en' }, deps)
  assert.equal(calls.length, 502)
})

test('tool returns title/source/text without pack filter', async () => {
  const { f, calls } = fakeFetch(() => json([match]))
  const ctx = { config, fetch: f, lang: 'en', page: '/', identity: {} } as unknown as ToolContext
  const t = searchKnowledgeTool(ctx)
  const out = await (t.execute as any)({ query: 'unique tool query' }, { toolCallId: '1', messages: [] })
  assert.deepEqual(out, [{ title: 'T', source: 'S', text: 'hello' }])
  assert.equal(calls[0].body.filter, 'lang = "en"')
})
