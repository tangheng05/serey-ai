import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { marketTools, createMarketCache } from '../src/packs/market/tools.ts'
import { callSereyApi } from '../src/serey-api/client.ts'
import { support } from '../src/packs/support/pack.ts'
import { makeCtx, json } from './support/ctx.ts'

const opts = { toolCallId: 't', messages: [] } as any
const run = (t: any, input: unknown = {}) => t.execute(input, opts)
const fx = (n: string) => JSON.parse(readFileSync(new URL(`./fixtures/market/${n}.json`, import.meta.url), 'utf8'))
const anon = { identity: { kind: 'anonymous' }, communityId: undefined } as any
const LEAKS = /\+855|seller@|shop@|b@example|Street 1|owner_user|shop_owner|seller_user|stripe|price_fake|owner_email|chat_id|creator|barcode/

const FEATURED = [
  { item_type: 'product', id: 134, title: 'necklace 5', price: '15.00000000', images: ['https://i/x.jpg'], discount_percentage: '0', shop_id: 19 },
  { item_type: 'book', id: 12, title: 'Book', price: '8', images: [], discount_percentage: '10.00', discount_expires_at: null, shop_id: null },
]

const router = (c: { url: URL }) => {
  const p = c.url.pathname.replace('/api/v2', '')
  if (p === '/subscription/list-all-subscriptions') return json(fx('plans'))
  if (p.startsWith('/sereymarket/product-detail/')) return json(fx('product-detail'))
  if (p.startsWith('/sereymarket/product')) return json(fx('products'))
  if (p === '/sereymarket/featured-products') return json({ items: FEATURED })
  if (p === '/sereymarket/shop-list') return json(fx('shop-list'))
  if (p === '/sereymarket/shops/global') return json(fx('shops-global'))
  if (p === '/sereymarket/shop-categories') return json(fx('shop-categories'))
  if (p === '/book-information/books') return json(fx('books'))
  return json({ message: 'nope' }, 404)
}
const setup = (over: any = anon, now = () => Date.parse('2026-01-01T00:00:00Z')) => {
  const m = makeCtx(router, over)
  const cache = createMarketCache(now)
  return { ...m, cache, tools: marketTools(m.ctx, cache) }
}

test('callSereyApi anonymous option sends no token even for a user', async () => {
  const { ctx, calls } = makeCtx(() => json({}))
  await callSereyApi(ctx, 'GET', '/x', { anonymous: true })
  const h = calls[0].init.headers as Record<string, string>
  assert.ok(!JSON.stringify(h).includes('JWT'))
  assert.equal(h['x-internal-proxy-secret'], 'sec')
})

test('search_products maps, filters inactive and deleted, applies live discounts', async () => {
  const { tools, calls } = setup(anon)
  const r: any = await run(tools.search_products, {})
  assert.equal(calls[0].url.pathname, '/api/v2/sereymarket/product')
  assert.equal(calls[0].url.searchParams.get('page'), '1')
  assert.equal(calls[0].url.searchParams.get('pageSize'), '20')
  const ids = r.products.map((p: any) => p.id)
  assert.deepEqual(ids, [1, 4, 5, 6, 7, 8])
  assert.deepEqual(r.products[0], {
    id: 1, name: 'Product 1', price: 8, old_price: 10, discount_percent: 20,
    shop_name: 'Fixture Shop', image_url: 'https://img.test/1-a.jpg', url: '/sereymarket/product/1?shop_id=7',
  })
  const expired = r.products.find((p: any) => p.id === 4)
  assert.equal(expired.price, 8)
  assert.equal('old_price' in expired, false)
  assert.equal(r.products.find((p: any) => p.id === 5).image_url, null)
  assert.doesNotMatch(JSON.stringify(r), LEAKS)
})

test('search_products caps at 6', async () => {
  const many = fx('products')
  many.data.products = Array.from({ length: 20 }, (_, i) => ({ ...many.data.products[0], id: i + 100 }))
  const { ctx } = makeCtx(() => json(many), anon)
  const r: any = await run(marketTools(ctx, createMarketCache()).search_products, {})
  assert.equal(r.products.length, 6)
})

test('search_products uses the community path when communityId is set and encodes the query', async () => {
  const { tools, calls } = setup({ identity: { kind: 'anonymous' }, communityId: 42 } as any)
  await run(tools.search_products, { query: 'ស្រូវ & #1', category_id: 3, shop_id: 7 })
  const u = calls[0].url
  assert.equal(u.pathname, '/api/v2/sereymarket/product/42')
  assert.equal(u.searchParams.get('txtSearch'), 'ស្រូវ & #1')
  assert.equal(u.searchParams.get('category_id'), '3')
  assert.equal(u.searchParams.get('shop_id'), '7')
  assert.match(u.search, /txtSearch=%E1%9E%9F[^&]*%26\+%231/)
  assert.ok(!u.search.includes('&#'))
})

test('user identity sends no token on any market call', async () => {
  const { tools, calls } = setup({})
  await run(tools.search_products, {})
  await run(tools.get_product, { id: 252 })
  await run(tools.list_shops, {})
  await run(tools.search_books, {})
  assert.ok(calls.length >= 5)
  for (const c of calls) assert.ok(!JSON.stringify(c.init.headers).includes('JWT'))
})

test('get_product returns a whitelisted, redacted, capped description', async () => {
  const { tools, calls } = setup(anon)
  const r: any = await run(tools.get_product, { id: 252 })
  assert.equal(calls[0].url.pathname, '/api/v2/sereymarket/product-detail/252')
  assert.deepEqual(Object.keys(r).sort(), ['description', 'id', 'in_stock', 'name', 'price', 'shop_name', 'url'].sort())
  assert.equal(r.price, 12)
  assert.equal(r.in_stock, true)
  assert.equal(r.url, '/sereymarket/product/252?shop_id=7')
  assert.ok(r.description.length <= 600)
  assert.match(r.description, /^Sweet jam\./)
  assert.doesNotMatch(r.description, /855|seller@|@mango|<p>/)
  assert.doesNotMatch(JSON.stringify(r), LEAKS)
})

test('redaction covers khmer digits, t.me links and spaced numbers', async () => {
  const d = fx('product-detail')
  d.data.description = 'Call ០១២ ៣៤៥ ៦៧៨ or 012-345-678, t.me/shop_x, https://t.me/abc, @abcde. Price 5 dollars.'
  const { ctx } = makeCtx(() => json(d), anon)
  const r: any = await run(marketTools(ctx, createMarketCache()).get_product, { id: 1 })
  assert.doesNotMatch(r.description, /៤|345|t\.me|abc|@/)
  assert.match(r.description, /Price 5 dollars/)
})

test('get_product treats missing, inactive and deleted products as not found', async () => {
  for (const data of [null, { ...fx('product-detail').data, is_active: false }, { ...fx('product-detail').data, deleted: true }]) {
    const { ctx } = makeCtx(() => json({ status: true, data }), anon)
    const r: any = await run(marketTools(ctx, createMarketCache()).get_product, { id: 1 })
    assert.equal(r.error, 'Product not found.')
  }
})

test('get_product applies a live discount', async () => {
  const d = fx('product-detail')
  d.data.discount_percentage = '25.00'
  const { ctx } = makeCtx(() => json(d), anon)
  const r: any = await run(marketTools(ctx, createMarketCache()).get_product, { id: 252 })
  assert.equal(r.price, 9)
  assert.equal(r.old_price, 12)
})

test('list_shops uses the global list on the platform, flattens, hides deleted and caps at 12', async () => {
  const { tools, calls } = setup(anon)
  const r: any = await run(tools.list_shops, { query: 'x & y' })
  const paths = calls.map((c) => c.url.pathname)
  assert.deepEqual(paths, ['/api/v2/sereymarket/shop-categories', '/api/v2/sereymarket/shops/global'])
  assert.equal(calls[1].url.searchParams.get('search'), 'x & y')
  assert.equal(r.shops.length, 8)
  assert.deepEqual(r.shops[0], {
    id: 1, name: 'Shop 1', category: 'Food', description: 'Shop description', logo_url: 'https://img.test/shop1.png',
    url: '/sereymarket?shop_id=1&cid=3', hours: '24 hours', open_now: true,
  })
  assert.equal(r.shops[1].open_now, false)
  assert.ok(!r.shops.some((s: any) => s.id === 20))
  assert.doesNotMatch(JSON.stringify(r), LEAKS)
})

test('list_shops resolves a category name and uses shop-list inside a community', async () => {
  const { tools, calls } = setup({ identity: { kind: 'anonymous' }, communityId: 5 } as any)
  const r: any = await run(tools.list_shops, { category: 'food', query: 'shop 2' })
  const list = calls.find((c) => c.url.pathname.endsWith('/shop-list'))!
  assert.equal(list.url.searchParams.get('shop_category_id'), '2')
  assert.deepEqual(r.shops.map((s: any) => s.id), [2])
  assert.equal('open_now' in r.shops[0], false)
  const other: any = await run(tools.list_shops, { category: 'nonsense' })
  assert.deepEqual(other.shops, [])
})

test('search_books maps, filters, discounts, caps and never leaks', async () => {
  const { tools, calls } = setup(anon)
  const r: any = await run(tools.search_books, { query: 'ភាសា' })
  assert.equal(calls[0].url.pathname, '/api/v2/book-information/books')
  assert.equal(calls[0].url.searchParams.get('txtSearch'), 'ភាសា')
  assert.deepEqual(r.books.map((b: any) => b.id), [1, 4, 5, 6, 7, 8])
  assert.deepEqual(r.books[0], { id: 1, title: 'Book 1', author: 'An Author', price: 6, cover_url: 'https://img.test/book1.jpg', url: '/sereymarket/product/1?type=book' })
  assert.doesNotMatch(JSON.stringify(r), LEAKS)
  const c = setup({ identity: { kind: 'anonymous' }, communityId: 5 } as any)
  await run(c.tools.search_books, {})
  assert.equal(c.calls[0].url.searchParams.get('community_id'), '5')
})

test('a second call within 5 minutes hits the cache, after 5 minutes it does not', async () => {
  let t = 0
  const { tools, calls } = setup(anon, () => t)
  await run(tools.search_products, { query: 'a' })
  t = 4 * 60_000
  await run(tools.search_products, { query: 'a' })
  assert.equal(calls.length, 1)
  await run(tools.search_products, { query: 'b' })
  assert.equal(calls.length, 2)
  t = 6 * 60_000
  await run(tools.search_products, { query: 'a' })
  assert.equal(calls.length, 3)
})

test('cache keys cover api url, community and every param', async () => {
  const cache = createMarketCache()
  const a = makeCtx(router, anon)
  const b = makeCtx(router, { ...anon, config: { ...a.ctx.config, sereyApiUrl: 'https://other.test' } })
  const c = makeCtx(router, { ...anon, communityId: 5 })
  await run(marketTools(a.ctx, cache).search_products, { shop_id: 1 })
  await run(marketTools(a.ctx, cache).search_products, { shop_id: 2 })
  await run(marketTools(a.ctx, cache).search_products, { category_id: 2 })
  await run(marketTools(b.ctx, cache).search_products, { shop_id: 1 })
  await run(marketTools(c.ctx, cache).search_products, { shop_id: 1 })
  assert.equal(a.calls.length + b.calls.length + c.calls.length, 5)
})

test('the cache is bounded and errors are not cached', async () => {
  const cache = createMarketCache()
  const { ctx, calls } = makeCtx(router, anon)
  const tools = marketTools(ctx, cache)
  for (let i = 0; i < 300; i++) await run(tools.search_products, { query: `q${i}` })
  assert.ok(cache.entries.size <= 200)
  let fail = true
  const f = makeCtx(() => (fail ? json({ message: 'down' }, 500) : router({ url: new URL('https://x/api/v2/subscription/list-all-subscriptions') })), anon)
  const t2 = marketTools(f.ctx, createMarketCache())
  assert.equal(((await run(t2.search_products, {})) as any).error, 'down')
  fail = false
  assert.ok(!((await run(t2.search_products, {})) as any).error)
  assert.equal(f.calls.length, 2)
  assert.ok(calls.length === 300)
})

test('a 500 gives a plain error for every tool', async () => {
  const { ctx } = makeCtx(() => json({ message: 'down' }, 500), anon)
  const tools = marketTools(ctx, createMarketCache())
  for (const [name, input] of [['search_products', {}], ['get_product', { id: 1 }], ['list_shops', {}], ['search_books', {}]] as const) {
    assert.deepEqual(await run((tools as any)[name], input), { error: 'down' }, name)
  }
})

test('support pack exposes the market tools and guide', () => {
  const { ctx } = makeCtx(router, anon)
  const names = Object.keys(support.tools!(ctx))
  for (const n of ['get_plans', 'search_products', 'get_product', 'list_shops', 'search_books', 'suggest_communities']) assert.ok(names.includes(n), n)
  assert.match(support.guide, /get_plans/)
  assert.doesNotMatch(readFileSync(new URL('../src/agent/core-rules.md', import.meta.url), 'utf8'), /region/i)
  assert.match(support.guide, /url/)
})

test('seller-written names, shop names, titles and authors are redacted', async () => {
  const c = 'Call 012 345 678 t.me/sellerx'
  const prods = fx('products')
  prods.data.products = [{ ...prods.data.products[0], name: `Jam ${c}`, shop_name: `Shop ${c}` }, { ...prods.data.products[0], id: 2, name: '012 345 678', shop_name: '@sellerx' }]
  const a = makeCtx(() => json(prods), anon)
  const p: any = await run(marketTools(a.ctx, createMarketCache()).search_products, {})
  assert.doesNotMatch(JSON.stringify(p), /345|sellerx/)
  assert.equal(p.products[0].name, 'Jam Call [removed]')
  assert.ok(p.products[1].name.length > 0 && p.products[1].shop_name.length > 0)
  const det = fx('product-detail')
  det.data.name = `Jam ${c}`
  det.data.shop_name = `Shop ${c}`
  const d: any = await run(marketTools(makeCtx(() => json(det), anon).ctx, createMarketCache()).get_product, { id: 1 })
  assert.doesNotMatch(JSON.stringify(d), /345|sellerx/)
  const shops = fx('shops-global')
  shops.countries[0].shops[0].name = `Cafe ${c}`
  const cats = fx('shop-categories')
  cats.results[0].name = 'Food 012 345 678'
  const s: any = await run(marketTools(makeCtx((x) => json(x.url.pathname.endsWith('categories') ? cats : shops), anon).ctx, createMarketCache()).list_shops, {})
  assert.doesNotMatch(JSON.stringify(s), /345|sellerx/)
  const books = fx('books')
  books.data.books[0].book_title = `Book ${c}`
  books.data.books[0].author = `By ${c}`
  const b: any = await run(marketTools(makeCtx(() => json(books), anon).ctx, createMarketCache()).search_books, {})
  assert.doesNotMatch(JSON.stringify(b), /345|sellerx/)
})

test('an unparseable discount expiry counts as inactive', async () => {
  const prods = fx('products')
  prods.data.products = [{ ...prods.data.products[0], discount_percentage: '20.00', discount_expires_at: 'not a date' }]
  const { ctx } = makeCtx(() => json(prods), anon)
  const r: any = await run(marketTools(ctx, createMarketCache()).search_products, {})
  assert.equal(r.products[0].price, 10)
  assert.equal('old_price' in r.products[0], false)
})

test('shop urls never carry cid=undefined', async () => {
  const g = fx('shops-global')
  delete g.countries[0].shops[0].community_id
  const { ctx } = makeCtx((x) => json(x.url.pathname.endsWith('categories') ? fx('shop-categories') : g), anon)
  const r: any = await run(marketTools(ctx, createMarketCache()).list_shops, {})
  assert.equal(r.shops[0].url, '/sereymarket?shop_id=1')
  assert.doesNotMatch(JSON.stringify(r), /undefined/)
})

test('search_products with no match retries single words, then returns shops', async () => {
  const m = makeCtx((c) => (c.url.pathname.endsWith('/sereymarket/product') ? json({ data: { products: [] } }) : router(c)), anon)
  const r: any = await run(marketTools(m.ctx, createMarketCache()).search_products, { query: 'blue pen' })
  assert.equal(r.no_name_match, true)
  assert.deepEqual(r.products, [])
  assert.ok(r.shops.length > 0)
  const terms = m.calls.map((c) => c.url.searchParams.get('txtSearch')).filter(Boolean)
  assert.deepEqual(terms.slice(0, 3), ['blue pen', 'blue', 'pen'])
})

test('search_products retries one word when the phrase finds nothing', async () => {
  const m = makeCtx((c) => (c.url.pathname.endsWith('/sereymarket/product') && c.url.searchParams.get('txtSearch') !== 'dress' ? json({ data: { products: [] } }) : router(c)), anon)
  const r: any = await run(marketTools(m.ctx, createMarketCache()).search_products, { query: 'green dress' })
  assert.ok(r.products.length > 0)
  assert.equal(r.no_name_match, undefined)
})

test('featured_products lists featured items with discounts and book urls', async () => {
  const { tools, calls } = setup(anon)
  const r: any = await run(tools.featured_products, {})
  assert.equal(calls[0].url.searchParams.get('community_id'), '3')
  assert.deepEqual(r.products.map((p: any) => [p.name, p.price, p.url]), [
    ['necklace 5', 15, '/sereymarket/product/134?shop_id=19'],
    ['Book', 7.2, '/sereymarket/product/12?type=book'],
  ])
})

const vecOf = (t: string) => Float32Array.from(/bike|moto/i.test(t) ? [1, 0] : /pen/.test(t) ? [0, 0] : [0, 1])
const kwEmbedder = (log: string[] = []) =>
  ({ model: 'kw', dims: 2, warm: async () => {}, embedQuery: async (t: string) => vecOf(t), embedDocs: async (ts: string[]) => { log.push(...ts); return ts.map(vecOf) } }) as any
const item = (id: number, name: string, category_name: string) => ({ id, name, category_name, price: '100', images: [], shop_id: 1, shop_name: 'S', is_active: true, deleted: false })
const semRouter = (rows: any[], named: any[] = []) => (c: { url: URL }) => {
  const p = c.url.pathname.replace('/api/v2', '')
  if (p === '/sereymarket/shops/global') return json(fx('shops-global'))
  if (p === '/sereymarket/shop-categories') return json(fx('shop-categories'))
  return json({ data: { products: c.url.searchParams.get('txtSearch') ? named : rows, total: rows.length } })
}
const ROWS = [item(1, 'Yadea Ruibin', 'Electric Bikes'), item(2, 'Red Dress', 'Dresses'), item(3, 'Blue Moto Helmet', 'Gear')]

test('search_products finds products by meaning when the name search is empty', async () => {
  const log: string[] = []
  const m = makeCtx(semRouter(ROWS), { ...anon, embedder: kwEmbedder(log) } as any)
  const t = marketTools(m.ctx, createMarketCache())
  const r: any = await run(t.search_products, { query: 'moto' })
  assert.deepEqual(r.products.map((p: any) => p.id).sort(), [1, 3])
  assert.equal(r.no_name_match, undefined)
  const embedded = log.length
  await run(t.search_products, { query: 'moto' })
  assert.equal(log.length, embedded)
})

test('search_products lists name hits first and dedupes semantic hits', async () => {
  const m = makeCtx(semRouter(ROWS, [item(3, 'Blue Moto Helmet', 'Gear'), item(9, 'Moto cover', 'Gear')]), { ...anon, embedder: kwEmbedder() } as any)
  const r: any = await run(marketTools(m.ctx, createMarketCache()).search_products, { query: 'moto' })
  assert.deepEqual(r.products.map((p: any) => p.id), [3, 9, 1])
})

test('search_products semantic results respect the shop filter', async () => {
  const m = makeCtx(semRouter([item(1, 'Bike', 'Bikes'), { ...item(4, 'Moto', 'Bikes'), shop_id: 2 }]), { ...anon, embedder: kwEmbedder() } as any)
  const r: any = await run(marketTools(m.ctx, createMarketCache()).search_products, { query: 'bike', shop_id: 2 })
  assert.deepEqual(r.products.map((p: any) => p.id), [4])
})

test('search_products falls back to shops when nothing matches or the embedder fails', async () => {
  const bad = { ...kwEmbedder(), model: 'bad', embedDocs: async () => { throw new Error('boom') } }
  const a = makeCtx(semRouter(ROWS), { ...anon, embedder: bad } as any)
  assert.equal(((await run(marketTools(a.ctx, createMarketCache()).search_products, { query: 'bike' })) as any).no_name_match, true)
  const b = makeCtx(semRouter(ROWS), { ...anon, embedder: kwEmbedder() } as any)
  assert.equal(((await run(marketTools(b.ctx, createMarketCache()).search_products, { query: 'pen' })) as any).no_name_match, true)
})
