import { fileURLToPath } from 'node:url'
import type { Db } from '../db/client.ts'
import type { Config } from '../config.ts'
import type { Embedder } from './embedder.ts'
import { syncKnowledge } from './sync-db.ts'

const DAY_MS = 24 * 60 * 60 * 1000

type SyncResult = Awaited<ReturnType<typeof syncKnowledge>>

// Holds the lock on one reserved connection so unlock hits the same session.
export async function withSiteLock<T>(db: Db, fn: () => Promise<T>): Promise<{ ran: true; value: T } | { ran: false }> {
  const conn = await db.reserve()
  try {
    const [row] = await conn`select pg_try_advisory_lock(hashtext('site_knowledge')) as locked`
    if (!row?.locked) return { ran: false }
    try {
      return { ran: true, value: await fn() }
    } finally {
      await conn`select pg_advisory_unlock(hashtext('site_knowledge'))`
    }
  } finally {
    conn.release()
  }
}

export function scheduleSiteSync(opts: {
  db: Db
  embedder: Embedder
  config: Pick<Config, 'siteKnowledgeUrl'>
  now?: () => number
  intervalMs?: number
  fetch?: typeof fetch
  knowledgeDir?: string
  packsDir?: string
}): { stop(): void; runNow(): Promise<void>; ready: Promise<void> } {
  const { db, embedder, config } = opts
  const now = opts.now ?? Date.now
  const knowledgeDir = opts.knowledgeDir ?? fileURLToPath(new URL('../../knowledge', import.meta.url))
  const packsDir = opts.packsDir ?? fileURLToPath(new URL('../packs', import.meta.url))
  const fail = (reason: string) => console.error(JSON.stringify({ evt: 'site_knowledge_failed', reason }))
  let inflight: Promise<void> | undefined

  async function run() {
    const started = Date.now()
    try {
      const locked = await withSiteLock(db, () =>
        syncKnowledge({ db, embedder, knowledgeDir, packsDir, site: { url: config.siteKnowledgeUrl, fetch: opts.fetch }, pagesBaseUrl: new URL(config.siteKnowledgeUrl).origin }),
      )
      if (!locked.ran) return console.log(JSON.stringify({ evt: 'site_knowledge_skipped', reason: 'locked' }))
      const result: SyncResult = locked.value
      if (result.site?.reason) fail(result.site.reason)
      if (result.site?.source === 'fresh' || result.site?.source === 'stored') {
        console.log(
          JSON.stringify({
            evt: 'site_knowledge_synced',
            version: result.site.version,
            source: result.site.source,
            upload: result.upload,
            remove: result.remove,
            ms: Date.now() - started,
          }),
        )
      }
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err))
    }
  }

  const runNow = () => (inflight ??= run().finally(() => (inflight = undefined)))

  const ready = (async () => {
    try {
      const [row] = await db`select fetched_at from site_knowledge where id = 1`
      if (!row || now() - new Date(row.fetched_at).getTime() > DAY_MS) await runNow()
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err))
    }
  })()

  const timer = setInterval(() => void runNow(), opts.intervalMs ?? DAY_MS).unref()
  return { stop: () => clearInterval(timer), runNow, ready }
}
