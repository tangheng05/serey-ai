import { tool } from 'ai'
import { z } from 'zod'
import type { ToolContext } from '../types.ts'
import { callSereyApi } from '../../serey-api/client.ts'

const TTL_MS = 5 * 60 * 1000
const MAX_ENTRIES = 200
const MAX_RESULTS = 6
const CURRENCY = 'USD'
const WITHDRAWN_PLAN_TYPES = ['superhub']

export type MarketCache = { now: () => number; entries: Map<string, { at: number; data: unknown }> }
export const createMarketCache = (now: () => number = Date.now): MarketCache => ({ now, entries: new Map() })
const sharedCache = createMarketCache()

type Fetched = { ok: true; data: any } | { ok: false; message: string }

async function get(ctx: ToolContext, cache: MarketCache, path: string, query: Record<string, string | number> = {}): Promise<Fetched> {
  const key = JSON.stringify([ctx.config.sereyApiUrl, path, Object.entries(query).sort(([a], [b]) => (a < b ? -1 : 1))])
  const hit = cache.entries.get(key)
  if (hit && cache.now() - hit.at < TTL_MS) return { ok: true, data: hit.data }
  const r = await callSereyApi<any>(ctx, 'GET', path, { query, anonymous: true })
  if (!r.ok) return { ok: false, message: r.message }
  cache.entries.delete(key)
  cache.entries.set(key, { at: cache.now(), data: r.data })
  while (cache.entries.size > MAX_ENTRIES) cache.entries.delete(cache.entries.keys().next().value!)
  return r
}

const live = (x: any) => x && x.deleted !== true && x.deleted !== 'true' && x.is_active !== false && x.is_active !== 'false'
const num = (v: unknown) => (v === null || v === undefined || v === '' ? NaN : Number(v))
const round2 = (n: number) => Math.round(n * 100) / 100
const first = (v: unknown): string | null => {
  const x = Array.isArray(v) ? v[0] : v
  return typeof x === 'string' && x ? x : null
}

function priced(x: any, now: number) {
  const list = num(x.price)
  if (!Number.isFinite(list) || list < 0) return undefined
  const pct = num(x.discount_percentage)
  const expires = x.discount_expires_at ? Date.parse(x.discount_expires_at) : NaN
  if (pct > 0 && pct <= 100 && !(Number.isFinite(expires) && expires <= now)) {
    return { price: round2(Math.max(list * (1 - pct / 100), Math.min(list, 0.01))), old_price: round2(list), discount_percent: pct }
  }
  return { price: round2(list) }
}

const PHONE = /(?<![\p{L}\p{N}])\+?[\p{Nd}][\p{Nd}\s().-]{5,}[\p{Nd}](?![\p{L}\p{N}])/gu
const redact = (s: string) =>
  s
    .replace(/<[^>]*>/g, ' ')
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[removed]')
    .replace(/(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\/\S*/gi, '[removed]')
    .replace(/(?<![\p{L}\p{N}_])@[A-Za-z0-9_]{4,}/gu, '[removed]')
    .replace(PHONE, (m) => ((m.match(/\p{Nd}/gu) ?? []).length >= 7 ? '[removed]' : m))
    .replace(/\s+/g, ' ')
    .trim()

const productUrl = (id: number | string, shopId?: unknown) => `/sereymarket/product/${id}${shopId ? `?shop_id=${shopId}` : ''}`

function hoursOf(s: any) {
  if (s.is_closed) return 'closed'
  if (s.is_24_hours) return '24 hours'
  return undefined
}

export function marketTools(ctx: ToolContext, cache: MarketCache = sharedCache) {
  const now = () => cache.now()
  return {
    get_plans: tool({
      description: 'List Serey subscription plans with live prices (USD) and what each includes.',
      inputSchema: z.object({}),
      execute: async () => {
        const r = await get(ctx, cache, '/subscription/list-all-subscriptions')
        if (!r.ok) return { error: r.message }
        const days = { day: 1, week: 7, month: 30, year: 365 } as Record<string, number>
        const groups = new Map<string, { name: string; at: number; prices: { amount: number; currency: string; period: string; d: number }[]; features: string[] }>()
        for (const p of (r.data.subscriptions ?? []) as any[]) {
          if (!p || p.deleted === true || WITHDRAWN_PLAN_TYPES.includes(p.plan_type)) continue
          const amount = num(p.price)
          const dur = num(p.duration)
          const unit = String(p.duration_type ?? '')
          if (!Number.isFinite(amount) || !Number.isFinite(dur) || !days[unit]) continue
          const key = `${p.region}|${p.plan_type}`
          const d = dur * days[unit]
          const g = groups.get(key) ?? { name: '', at: Infinity, prices: [], features: [] }
          if (d < g.at) {
            g.at = d
            g.name = String(p.name ?? '').replace(/(\s-)?\s+(\d+\s+(months?|years?|weeks?|days?)|monthly|yearly)$/i, '')
          }
          if (!g.features.length && Array.isArray(p.allowed_components)) g.features = p.allowed_components.filter((f: unknown) => typeof f === 'string')
          g.prices.push({ amount, currency: CURRENCY, period: `${dur} ${unit}${dur === 1 ? '' : 's'}`, d })
          groups.set(key, g)
        }
        const plans = [...groups.values()].map((g) => ({
          name: g.name,
          prices: g.prices.sort((a, b) => a.d - b.d).map(({ d: _d, ...x }) => x),
          features: g.features,
        }))
        return { plans }
      },
    }),

    search_products: tool({
      description: 'Search products for sale in Serey Market. Only lists active products.',
      inputSchema: z.object({
        query: z.string().optional().describe('Words to search for in product names.'),
        category_id: z.number().int().positive().optional(),
        shop_id: z.number().int().positive().optional(),
      }),
      execute: async ({ query, category_id, shop_id }) => {
        const q: Record<string, string | number> = { page: 1, pageSize: 20 }
        if (query?.trim()) q.txtSearch = query.trim()
        if (category_id) q.category_id = category_id
        if (shop_id) q.shop_id = shop_id
        const r = await get(ctx, cache, ctx.communityId ? `/sereymarket/product/${ctx.communityId}` : '/sereymarket/product', q)
        if (!r.ok) return { error: r.message }
        const products = []
        for (const p of (r.data.data?.products ?? []) as any[]) {
          if (!live(p)) continue
          const pr = priced(p, now())
          if (!pr) continue
          products.push({
            id: p.id,
            name: String(p.name ?? ''),
            ...pr,
            currency: CURRENCY,
            shop_name: String(p.shop_name ?? ''),
            image_url: first(p.images),
            url: productUrl(p.id, p.shop_id),
          })
          if (products.length === MAX_RESULTS) break
        }
        return { products }
      },
    }),

    get_product: tool({
      description: 'Get one product by id: description, price and stock.',
      inputSchema: z.object({ id: z.coerce.number().int().positive() }),
      execute: async ({ id }) => {
        const r = await get(ctx, cache, `/sereymarket/product-detail/${id}`)
        if (!r.ok) return { error: r.message }
        const p = r.data.data
        const pr = p && live(p) ? priced(p, now()) : undefined
        if (!pr) return { error: 'Product not found.' }
        const qty = num(p.quantity)
        const noVariants = !Array.isArray(p.variants) || p.variants.length === 0
        return {
          id: p.id,
          name: String(p.name ?? ''),
          description: redact(String(p.description ?? '')).slice(0, 600),
          ...pr,
          currency: CURRENCY,
          ...(noVariants && Number.isFinite(qty) ? { in_stock: qty > 0 } : {}),
          shop_name: String(p.shop_name ?? ''),
          url: productUrl(p.id, p.shop_id),
        }
      },
    }),

    list_shops: tool({
      description: 'List Serey Market shops, optionally by name or category.',
      inputSchema: z.object({ query: z.string().optional(), category: z.string().optional().describe('Shop category name, e.g. Food.') }),
      execute: async ({ query, category }) => {
        const cats = await get(ctx, cache, '/sereymarket/shop-categories')
        if (!cats.ok) return { error: cats.message }
        const names = new Map<number, string>()
        for (const c of (cats.data.results ?? []) as any[]) if (c && c.deleted !== true) names.set(Number(c.id), String(c.name ?? ''))
        let categoryId: number | undefined
        if (category?.trim()) {
          const want = category.trim().toLowerCase()
          categoryId = [...names].find(([, n]) => n.toLowerCase() === want)?.[0] ?? [...names].find(([, n]) => n.toLowerCase().includes(want))?.[0]
          if (categoryId === undefined) return { shops: [] }
        }
        const q: Record<string, string | number> = {}
        if (categoryId !== undefined) q.shop_category_id = categoryId
        let rows: any[]
        if (ctx.communityId) {
          const r = await get(ctx, cache, '/sereymarket/shop-list', q)
          if (!r.ok) return { error: r.message }
          const needle = query?.trim().toLowerCase()
          rows = ((r.data.results ?? []) as any[]).filter((s) => Number(s?.community_id) === ctx.communityId && (!needle || String(s.name ?? '').toLowerCase().includes(needle)))
        } else {
          if (query?.trim()) q.search = query.trim()
          const r = await get(ctx, cache, '/sereymarket/shops/global', q)
          if (!r.ok) return { error: r.message }
          rows = ((r.data.countries ?? []) as any[]).flatMap((c) => c?.shops ?? [])
        }
        const shops = []
        for (const s of rows) {
          if (!s || s.deleted === true || s.deleted === 'true') continue
          const hours = hoursOf(s)
          shops.push({
            id: s.id,
            name: String(s.name ?? ''),
            category: names.get(Number(s.shop_category_id)) ?? '',
            logo_url: first(s.image),
            url: `/sereymarket?shop_id=${s.id}&cid=${s.community_id}`,
            ...(hours ? { hours } : {}),
            ...(typeof s.is_open === 'boolean' ? { open_now: s.is_open } : {}),
          })
          if (shops.length === MAX_RESULTS) break
        }
        return { shops }
      },
    }),

    search_books: tool({
      description: 'Search books for sale in Serey Market. Only lists active books.',
      inputSchema: z.object({ query: z.string().optional() }),
      execute: async ({ query }) => {
        const q: Record<string, string | number> = { page: 1, pageSize: 20 }
        if (query?.trim()) q.txtSearch = query.trim()
        if (ctx.communityId) q.community_id = ctx.communityId
        const r = await get(ctx, cache, '/book-information/books', q)
        if (!r.ok) return { error: r.message }
        const books = []
        for (const b of (r.data.data?.books ?? []) as any[]) {
          if (!live(b)) continue
          const pr = priced(b, now())
          books.push({
            id: b.id,
            title: String(b.book_title ?? b.name ?? ''),
            author: String(b.author ?? ''),
            ...(pr ? { price: pr.price } : {}),
            cover_url: first(b.images),
            url: `/sereymarket/product/${b.id}?type=book`,
          })
          if (books.length === MAX_RESULTS) break
        }
        return { books }
      },
    }),
  }
}
