import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import type { ToolContext } from '../packs/types.ts'
import { createMarketCache, get, type MarketCache } from '../packs/market/tools.ts'
import { clean } from '../packs/market/redact.ts'

const sharedCache = createMarketCache()
const LIMIT = 6
const slug = /^[\w.-]+$/

const first = (v: unknown): string | null => {
  const x = Array.isArray(v) ? v[0] : v
  return typeof x === 'string' && /^https?:\/\//.test(x) ? x : null
}
const date = (v: unknown) => {
  const t = typeof v === 'string' || typeof v === 'number' ? Date.parse(String(v)) : NaN
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null
}

export function trendingTools(ctx: ToolContext, cache: MarketCache = sharedCache): ToolSet {
  const scope = z.enum(['global', 'platform']).optional().describe('global (default) is the whole Serey site; platform only on a platform page.')
  const platformId = (s?: 'global' | 'platform') => (s === 'platform' ? ctx.communityId : undefined)
  return {
    trending_posts: tool({
      description: "List trending or hot blog posts on Serey (title, author, platform, link). Use only when the user asks what's trending, popular or new.",
      inputSchema: z.object({
        kind: z.enum(['trending', 'hot']).optional(),
        limit: z.number().int().min(1).max(LIMIT).optional(),
        scope,
      }),
      execute: async ({ kind, limit, scope }) => {
        const q: Record<string, string | number> = { limit: LIMIT, offset: 0 }
        const cid = platformId(scope)
        if (cid) q.community_id = cid
        const r = await get(ctx, cache, kind === 'hot' ? '/serey-web/list-by-hot' : '/serey-web/list-by-trending', q)
        if (!r.ok) return { error: r.message }
        const posts = []
        for (const p of (r.data.posts ?? []) as any[]) {
          if (!p || !p.title || !slug.test(String(p.author)) || !slug.test(String(p.permlink))) continue
          posts.push({
            title: clean(p.title, 200, 'Post'),
            author: clean(p.author, 80),
            platform: clean(p.community_title, 120),
            date: date(p.publish_date),
            image_url: first(p.image_url),
            url: `/authors/${p.author}/${p.permlink}`,
            premium: [2, 3].includes(Number(p.type)) || p.is_premium_locked === true,
          })
          if (posts.length === (limit ?? LIMIT)) break
        }
        return { posts }
      },
    }),

    list_podcasts: tool({
      description: 'List the newest podcast episodes on Serey (title, author, date, link). Use only when the user asks for podcast suggestions or what is new.',
      inputSchema: z.object({ limit: z.number().int().min(1).max(LIMIT).optional(), scope }),
      execute: async ({ limit, scope }) => {
        const cid = platformId(scope)
        const q: Record<string, string | number> = { limit: LIMIT, sort: 'newest' }
        if (cid) q.community_id = cid
        else q.visible_in = 'global'
        const r = await get(ctx, cache, '/podcast/list', q)
        if (!r.ok) return { error: r.message }
        const podcasts = []
        for (const p of (r.data.podcasts ?? []) as any[]) {
          const id = Number(p?.id)
          if (!p || !p.title || !Number.isInteger(id) || id <= 0) continue
          podcasts.push({
            title: clean(p.title, 200, 'Episode'),
            author: clean(p.author, 80),
            date: date(p.published_at ?? p.created_at),
            image_url: first(p.thumbnail_url),
            url: `/podcast?episode=${id}`,
          })
          if (podcasts.length === (limit ?? LIMIT)) break
        }
        return { podcasts }
      },
    }),
  }
}
