import type { Db } from '../db/client.ts'
import { describeError } from '../chat/describe-error.ts'
import type { Lang } from '../packs/types.ts'
import type { Embedder } from './embedder.ts'
import { toHalfvec } from './store.ts'

export type Hit = { title: string; source: string; text: string; score: number }

type Query = { query: string; lang: Lang; pack?: string; limit?: number }

type SearchCache = {
  get(key: string): Hit[] | undefined
  set(key: string, hits: Hit[]): void
}

type Deps = { db: Db; embedder: Embedder; cache?: SearchCache }

const MAX_QUERY_CHARS = 500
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

async function hybrid(db: Db, model: string, q: Query, embedding: Float32Array, limit: number, signal: AbortSignal): Promise<Hit[]> {
  return db.begin(async (tx) => {
    // The deadline may pass while this waits for a pool connection.
    signal.throwIfAborted()
    await tx`set local hnsw.ef_search = 100`
    await tx`set local hnsw.iterative_scan = relaxed_order`
    await tx`set local statement_timeout = '2s'`
    const qvec = toHalfvec(embedding)
    const tsq = tx`(websearch_to_tsquery('simple', ${q.query}) || websearch_to_tsquery('english', ${q.query}))`
    const scope = q.pack ? tx`model = ${model} and pack = ${q.pack}` : tx`model = ${model}`
    const rows = await tx`
      with vec as (
        select id, row_number() over (order by dist, id) as rank
        from (
          select id, embedding <=> ${qvec}::halfvec as dist
          from knowledge_chunks
          where ${scope}
          order by embedding <=> ${qvec}::halfvec, id
          limit 30
        ) v
      ),
      kw as (
        select id, row_number() over (order by score desc, id) as rank
        from (
          select id, ts_rank_cd(tsv, ${tsq}) as score
          from knowledge_chunks
          where ${scope} and tsv @@ ${tsq}
          order by score desc, id
          limit 30
        ) k
      ),
      fused as (
        select id, sum(1.0 / (60 + rank)) as score
        from (select * from vec union all select * from kw) ranked
        group by id
      )
      select c.title, c.source, c.body as text,
        (f.score + case when c.lang = ${q.lang} then 0.005 else 0 end)::float8 as score
      from fused f
      join knowledge_chunks c using (id)
      order by score desc, c.id
      limit ${limit}`.signal(signal)
    return rows.map((r) => ({ title: r.title, source: r.source, text: r.text, score: r.score }))
  })
}

export async function searchKnowledge(input: Query, deps: Deps): Promise<Hit[]> {
  const q = { ...input, query: input.query.trim().slice(0, MAX_QUERY_CHARS) }
  const cache = deps.cache ?? defaultCache
  const limit = q.limit ?? 6
  const key = JSON.stringify({ query: q.query.trim().toLowerCase(), lang: q.lang, pack: q.pack, limit })
  let msEmbed = 0
  let msSearch = 0
  const logSearch = (hits: number, cached: boolean) =>
    console.log(JSON.stringify({ evt: 'search', msEmbed, msSearch, hits, lang: q.lang, cached }))
  const cached = cache.get(key)
  if (cached) {
    logSearch(cached.length, true)
    return cached
  }

  const abort = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      abort.abort()
      resolve(undefined)
    }, TIMEOUT_MS)
  })
  const work = async () => {
    let started = Date.now()
    const embedding = await deps.embedder.embedQuery(q.query)
    msEmbed = Date.now() - started
    if (abort.signal.aborted) return []
    started = Date.now()
    const hits = await hybrid(deps.db, deps.embedder.model, q, embedding, limit, abort.signal)
    msSearch = Date.now() - started
    return hits
  }

  try {
    const hits = await Promise.race([work(), deadline])
    if (!hits) {
      console.warn(JSON.stringify({ evt: 'search_timeout' }))
      logSearch(0, false)
      return []
    }
    cache.set(key, hits)
    logSearch(hits.length, false)
    return hits
  } catch (err) {
    console.error(JSON.stringify({ evt: 'search_failed', error: describeError(err) }))
    logSearch(0, false)
    return []
  } finally {
    clearTimeout(timer)
  }
}
