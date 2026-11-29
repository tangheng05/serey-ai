import type { Config } from '../config.ts'
import { describeError } from '../chat/describe-error.ts'
import type { Lang } from '../packs/types.ts'

export type Hit = { title: string; source: string; text: string; score: number }

type Query = { query: string; lang: Lang; pack?: string; limit?: number }

type SearchCache = {
  get(key: string): Hit[] | undefined
  set(key: string, hits: Hit[]): void
}

type Deps = { config: Config; fetch: typeof fetch; cache?: SearchCache }

type Match = { chunk_content: string; score: number; fields?: { title?: string; source?: string } }

const URL = 'https://api.x.ai/v1/documents/search'
const TIMEOUT_MS = 2000
const TTL_MS = 5 * 60_000
const MAX_ENTRIES = 500

export function createSearchCache(opts: { now?: () => number } = {}): SearchCache {
  const now = opts.now ?? Date.now
  const entries = new Map<string, { hits: Hit[]; expires: number }>()
  return {
    get(key) {
      const entry = entries.get(key)
      if (!entry) return undefined
      entries.delete(key)
      if (entry.expires <= now()) return undefined
      entries.set(key, entry)
      return entry.hits
    },
    set(key, hits) {
      entries.delete(key)
      entries.set(key, { hits, expires: now() + TTL_MS })
      if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value!)
    },
  }
}

const defaultCache = createSearchCache()

async function request(q: Query, lang: Lang, deps: Deps, signal: AbortSignal): Promise<Hit[]> {
  const filter = `lang = "${lang}"` + (q.pack ? ` AND pack = "${q.pack}"` : '')
  const res = await deps.fetch(URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${deps.config.xaiApiKey}` },
    body: JSON.stringify({
      query: q.query,
      source: { collection_ids: [deps.config.xaiCollectionId] },
      limit: q.limit ?? 6,
      retrieval_mode: { type: 'hybrid' },
      filter,
    }),
    signal,
  })
  if (!res.ok) throw new Error(`xAI search failed (${res.status}): ${(await res.text()).slice(0, 200)}`)
  const body = (await res.json()) as { matches?: Match[] }
  return (body.matches ?? []).map((m) => ({
    title: m.fields?.title ?? '',
    source: m.fields?.source ?? '',
    text: m.chunk_content,
    score: m.score,
  }))
}

export async function searchKnowledge(q: Query, deps: Deps): Promise<Hit[]> {
  const cache = deps.cache ?? defaultCache
  const key = JSON.stringify({
    query: q.query.trim().toLowerCase(),
    lang: q.lang,
    pack: q.pack,
    limit: q.limit ?? 6,
  })
  const started = Date.now()
  const logSearch = (hits: number, cached: boolean) =>
    console.log(JSON.stringify({ evt: 'search', msSearch: Date.now() - started, hits, lang: q.lang, cached }))
  const cached = cache.get(key)
  if (cached) {
    logSearch(cached.length, true)
    return cached
  }

  const signal = AbortSignal.timeout(TIMEOUT_MS)
  try {
    let hits = await request(q, q.lang, deps, signal)
    if (hits.length === 0 && q.lang !== 'en') hits = await request(q, 'en', deps, signal)
    cache.set(key, hits)
    logSearch(hits.length, false)
    return hits
  } catch (err) {
    if (signal.aborted) console.warn(JSON.stringify({ evt: 'search_timeout' }))
    else console.error(JSON.stringify({ evt: 'search_failed', error: describeError(err) }))
    logSearch(0, false)
    return []
  }
}
