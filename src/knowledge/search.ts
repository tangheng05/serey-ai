import type { Config } from '../config.ts'
import type { Lang } from '../packs/types.ts'

export type Hit = { title: string; source: string; text: string; score: number }

type Query = { query: string; lang: Lang; pack?: string; limit?: number }

type Deps = { config: Config; fetch: typeof fetch }

// Stub until local search lands; the xAI collection is gone.
export async function searchKnowledge(q: Query, _deps: Deps): Promise<Hit[]> {
  console.warn(JSON.stringify({ evt: 'search_unavailable', lang: q.lang }))
  return []
}
