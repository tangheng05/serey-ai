import { tool } from 'ai'
import { z } from 'zod'
import type { ToolContext } from '../types.ts'
import { callSereyApi } from '../../serey-api/client.ts'

const TTL_MS = 10 * 60 * 1000
const MAX_RESULTS = 6

export type Suggestion = { community_id: number | string; title: string; category: string; dns: string | null; icon_url: string | null }
export type CommunityCache = { now: () => number; entries: Map<string, { at: number; list: Suggestion[]; all: Suggestion[] }> }

export const createCommunityCache = (now: () => number = Date.now): CommunityCache => ({ now, entries: new Map() })
const sharedCache = createCommunityCache()

type RawCommunity = { id: number | string; title?: string; dns?: string | null; icon_url?: string | null; logo_url?: string | null; is_publish?: boolean; deleted?: boolean }
type RawCategory = { category_name?: string; communities?: RawCommunity[] }

// `list` is what to suggest (published, not deleted); `all` also has unpublished platforms.
export async function loadCommunities(ctx: ToolContext, cache: CommunityCache = sharedCache) {
  const key = ctx.config.sereyApiUrl
  const hit = cache.entries.get(key)
  if (hit && cache.now() - hit.at < TTL_MS) return { ok: true as const, list: hit.list, all: hit.all }
  const r = await callSereyApi<{ communities?: RawCategory[] }>(ctx, 'GET', '/community/categories/list')
  if (!r.ok) return { ok: false as const, message: r.message }
  const list: Suggestion[] = []
  const all: Suggestion[] = []
  for (const cat of r.data.communities ?? []) {
    for (const c of cat.communities ?? []) {
      if (c.deleted) continue
      const s = { community_id: c.id, title: String(c.title ?? ''), category: String(cat.category_name ?? ''), dns: c.dns ?? null, icon_url: c.icon_url || c.logo_url || null }
      all.push(s)
      if (c.is_publish) list.push(s)
    }
  }
  cache.entries.set(key, { at: cache.now(), list, all })
  return { ok: true as const, list, all }
}

const tokens = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)

function score(topic: string, s: Suggestion) {
  const t = topic.trim().toLowerCase()
  const cat = s.category.toLowerCase()
  const title = s.title.toLowerCase()
  let n = 0
  if (t) {
    if (cat.includes(t)) n += 4
    if (title.includes(t)) n += 3
  }
  const words = new Set([...tokens(s.category), ...tokens(s.title)])
  for (const w of tokens(topic)) {
    if (words.has(w)) n += 2
    else if (cat.includes(w) || title.includes(w)) n += 1
  }
  return n
}

export function discoveryTools(ctx: ToolContext, cache: CommunityCache = sharedCache) {
  return {
    suggest_communities: tool({
      description: 'Suggest public Serey communities for a topic. Only suggests; the visitor joins from the card.',
      inputSchema: z.object({ topic: z.string().describe('What the visitor is interested in, e.g. travel.') }),
      execute: async ({ topic }) => {
        const r = await loadCommunities(ctx, cache)
        if (!r.ok) return { error: r.message }
        const ranked = r.list
          .map((s, i) => ({ s, i, n: score(topic, s) }))
          .sort((a, b) => b.n - a.n || a.i - b.i)
        const matched = ranked.filter((x) => x.n > 0)
        const communities = (matched.length ? matched : ranked).slice(0, MAX_RESULTS).map((x) => x.s)
        return { topic, matched: matched.length > 0, communities }
      },
    }),
  }
}
