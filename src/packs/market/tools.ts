import { tool } from 'ai'
import { z } from 'zod'
import type { ToolContext } from '../types.ts'
import { callSereyApi } from '../../serey-api/client.ts'
import { clean } from './redact.ts'
import { semanticProducts } from './semantic.ts'

const TTL_MS = 5 * 60 * 1000
const MAX_ENTRIES = 200
const MAX_RESULTS = 6
const MAX_SHOPS = 12
const CAMBODIA_COMMUNITY_ID = 3 // its market lists shops from every community, so don't scope to it
const WITHDRAWN_PLAN_TYPES = ['superhub']

export type MarketCache = { now: () => number; entries: Map<string, { at: number; data: unknown }> }
export const createMarketCache = (now: () => number = Date.now): MarketCache => ({ now, entries: new Map() })
const sharedCache = createMarketCache()

type Fetched = { ok: true; data: any } | { ok: false; message: string }

export async function get(ctx: ToolContext, cache: MarketCache, path: string, query: Record<string, string | number> = {}): Promise<Fetched> {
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
  const expires = x.discount_expires_at ? Date.parse(x.discount_expires_at) : Infinity
  if (pct > 0 && pct <= 100 && expires > now) {
    return { price: round2(Math.max(list * (1 - pct / 100), Math.min(list, 0.01))), old_price: round2(list), discount_percent: pct }
  }
  return { price: round2(list) }
}

const productUrl = (id: number | string, shopId?: unknown) => `/sereymarket/product/${id}${shopId ? `?shop_id=${shopId}` : ''}`

function hoursOf(s: any) {
  if (s.is_closed) return 'closed'
  if (s.is_24_hours) return '24 hours'
  return undefined
}

export function marketTools(ctx: ToolContext, cache: MarketCache = sharedCache) {
  const now = () => cache.now()
  const communityId = ctx.communityId === CAMBODIA_COMMUNITY_ID ? undefined : ctx.communityId
  const findShops = async (query?: string, category?: string) => {
        const cats = await get(ctx, cache, '/sereymarket/shop-categories')
        if (!cats.ok) return { error: cats.message }
        const names = new Map<number, string>()
        for (const c of (cats.data.results ?? []) as any[]) if (c && c.deleted !== true) names.set(Number(c.id), clean(c.name, 80))
        let categoryId: number | undefined
        if (category?.trim()) {
          const want = category.trim().toLowerCase()
          categoryId = [...names].find(([, n]) => n.toLowerCase() === want)?.[0] ?? [...names].find(([, n]) => n.toLowerCase().includes(want))?.[0]
          if (categoryId === undefined) return { shops: [] }
        }
        const q: Record<string, string | number> = {}
        if (categoryId !== undefined) q.shop_category_id = categoryId
        let rows: any[]
        if (communityId) {
          const r = await get(ctx, cache, '/sereymarket/shop-list', q)
          if (!r.ok) return { error: r.message }
          const needle = query?.trim().toLowerCase()
          rows = ((r.data.results ?? []) as any[]).filter((s) => Number(s?.community_id) === communityId && (!needle || String(s.name ?? '').toLowerCase().includes(needle)))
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
            name: clean(s.name, 120, 'Shop'),
            category: names.get(Number(s.shop_category_id)) ?? '',
            ...(s.description ? { description: clean(s.description, 120) } : {}),
            logo_url: first(s.image),
            url: `/sereymarket?shop_id=${s.id}${s.community_id ? `&cid=${s.community_id}` : ''}`,
            ...(hours ? { hours } : {}),
            ...(typeof s.is_open === 'boolean' ? { open_now: s.is_open } : {}),
          })
          if (shops.length === MAX_SHOPS) break
        }
        return { shops }
  }

  return {
    search_products: tool({
      description: 'Search products for sale in Serey Market (prices in USD). Use plain product-type words in English ("electric bike" for moto/scooter); it retries single words itself; if nothing matches by name it returns no_name_match plus shops to browse.',
      inputSchema: z.object({
        query: z.string().optional().describe('Words to search for in product names.'),
        category_id: z.number().int().positive().optional(),
        shop_id: z.number().int().positive().optional(),
      }),
      execute: async ({ query, category_id, shop_id }) => {
        const shape = (p: any) => {
          const pr = live(p) ? priced(p, now()) : undefined
          if (!pr) return undefined
          return {
            id: p.id,
            name: clean(p.name, 200, 'Product'),
            ...pr,
            shop_name: clean(p.shop_name, 120, 'Shop'),
            image_url: first(p.images),
            url: productUrl(p.id, p.shop_id),
          }
        }
        const path = communityId ? `/sereymarket/product/${communityId}` : '/sereymarket/product'
        const run = async (text?: string) => {
          const q: Record<string, string | number> = { page: 1, pageSize: 20 }
          if (text?.trim()) q.txtSearch = text.trim()
          if (category_id) q.category_id = category_id
          if (shop_id) q.shop_id = shop_id
          const r = await get(ctx, cache, path, q)
          if (!r.ok) return { error: r.message }
          const products = []
          for (const p of (r.data.data?.products ?? []) as any[]) {
            const item = shape(p)
            if (item) products.push(item)
            if (products.length === MAX_RESULTS) break
          }
          return { products }
        }
        const byName = async () => {
          let res = await run(query)
          const words = [...new Set((query ?? '').toLowerCase().split(/\s+/).filter((w) => w.length > 2))]
          if (!('error' in res) && !res.products.length && words.length > 1) {
            const tries = await Promise.all(words.map((w) => run(w)))
            for (const t of tries) if (t.products?.length) { res = t; break }
          }
          return res
        }
        const [named, sem] = await Promise.all([
          byName(),
          query?.trim()
            ? semanticProducts(ctx, (p, q) => get(ctx, cache, p, q), path, query, (p) => live(p) && (!category_id || Number(p.category_id) === category_id) && (!shop_id || Number(p.shop_id) === shop_id))
            : [],
        ])
        let res = named
        if (sem.length) {
          const merged = 'error' in named ? [] : [...named.products]
          const seen = new Set(merged.map((m) => m.id))
          for (const { p } of sem) {
            if (merged.length >= MAX_RESULTS) break
            const item = seen.has(p.id) ? undefined : shape(p)
            if (item) merged.push(item)
          }
          res = { products: merged }
        }
        if ('error' in res || res.products.length || !query?.trim()) return res
        const shops = await findShops()
        return { products: [], no_name_match: true, ...('shops' in shops ? { shops: shops.shops } : {}) }
      },
    }),

    featured_products: tool({
      description: 'The featured products and books shown on the shop home page, with current discounts.',
      inputSchema: z.object({}),
      execute: async () => {
        const r = await get(ctx, cache, '/sereymarket/featured-products', { community_id: communityId ?? CAMBODIA_COMMUNITY_ID })
        if (!r.ok) return { error: r.message }
        const items = []
        for (const p of (r.data.items ?? []) as any[]) {
          if (!live(p)) continue
          const pr = priced(p, now())
          if (!pr) continue
          const book = p.item_type === 'book'
          items.push({
            id: p.id,
            name: clean(p.title, 200, 'Product'),
            ...(book ? { kind: 'book' } : {}),
            ...pr,
            image_url: first(p.images),
            url: book ? `/sereymarket/product/${p.id}?type=book` : productUrl(p.id, p.shop_id),
          })
          if (items.length === MAX_RESULTS) break
        }
        return { products: items }
      },
    }),

    get_product: tool({
      description: 'Get one product by id: description, price (USD) and stock.',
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
          name: clean(p.name, 200, 'Product'),
          description: clean(p.description, 600),
          ...pr,
          ...(noVariants && Number.isFinite(qty) ? { in_stock: qty > 0 } : {}),
          shop_name: clean(p.shop_name, 120, 'Shop'),
          url: productUrl(p.id, p.shop_id),
        }
      },
    }),

    list_shops: tool({
      description: 'List Serey Market shops, optionally by name or category.',
      inputSchema: z.object({ query: z.string().optional(), category: z.string().optional().describe('Shop category name, e.g. Food.') }),
      execute: ({ query, category }) => findShops(query, category),
    }),

    search_books: tool({
      description: 'Search books for sale in Serey Market. Only lists active books.',
      inputSchema: z.object({ query: z.string().optional() }),
      execute: async ({ query }) => {
        const q: Record<string, string | number> = { page: 1, pageSize: 20 }
        if (query?.trim()) q.txtSearch = query.trim()
        if (communityId) q.community_id = communityId
        const r = await get(ctx, cache, '/book-information/books', q)
        if (!r.ok) return { error: r.message }
        const books = []
        for (const b of (r.data.data?.books ?? []) as any[]) {
          if (!live(b)) continue
          const pr = priced(b, now())
          books.push({
            id: b.id,
            title: clean(b.book_title ?? b.name, 200, 'Book'),
            author: clean(b.author, 120),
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
