import { test } from 'node:test'
import assert from 'node:assert/strict'
import { domainReadTools } from '../src/packs/domains/tools/read.ts'
import { makeCtx, json } from './support/ctx.ts'

const opts = { toolCallId: 't', messages: [] } as any
const run = (t: any, input: unknown) => t.execute(input, opts)

const orders = { orders: [{ community_id: 42, id: 7, domain: 'a.com', status: 'failed', price_usd: 12, payment_method: 'khqr', auto_renew: true, last_error: 'card declined' }] }

test('suggest_domains maps fields and scopes to the community', async () => {
  const { ctx, calls } = makeCtx(() => json({ keyword: 'cafe', suggestions: [{ domain: 'cafe.com', tld: 'com', available: true, price_per_year_usd: 12, price_usd: 12, currency: 'USD' }] }))
  const r = await run(domainReadTools(ctx).suggest_domains, { keyword: 'cafe' })
  assert.deepEqual(r, { payment_methods: ['Card (Stripe)', 'Stablecoin'], keyword: 'cafe', suggestions: [{ domain: 'cafe.com', available: true, price_per_year_usd: 12 }] })
  assert.equal(calls[0].url.pathname, '/api/v2/community/domain/suggestions')
  assert.equal(calls[0].url.searchParams.get('community_id'), '42')
  assert.equal(calls[0].url.searchParams.get('keyword'), 'cafe')
})

test('check_domain maps fields', async () => {
  const { ctx, calls } = makeCtx(() => json({ domain: 'a.com', tld: 'com', available: true, years: 2, price_usd: 24, price_per_year_usd: 12, prices_by_year: { 1: 12, 2: 24 }, currency: 'USD' }))
  const r = await run(domainReadTools(ctx).check_domain, { domain: 'a.com', years: 2 })
  assert.deepEqual(r, { payment_methods: ['Card (Stripe)', 'Stablecoin'], domain: 'a.com', available: true, years: 2, price_usd: 24, price_per_year_usd: 12, prices_by_year: { 1: 12, 2: 24 } })
  assert.equal(calls[0].url.searchParams.get('years'), '2')
  assert.equal(calls[0].url.searchParams.get('community_id'), '42')
})

test('check_domain_eligibility maps fields', async () => {
  const { ctx, calls } = makeCtx(() => json({ eligible: false, reason: 'Upgrade your plan.', connected: false, domain: null, extra: 1 }))
  const r = await run(domainReadTools(ctx).check_domain_eligibility, {})
  assert.deepEqual(r, { eligible: false, reason: 'Upgrade your plan.', connected: false, domain: null })
  assert.equal(calls[0].url.pathname, '/api/v2/community/custom-domain/eligibility')
})

test('list_my_domains joins domains and orders', async () => {
  const { ctx, calls } = makeCtx((c) =>
    c.url.pathname.endsWith('/custom-domains')
      ? json({ domains: [{ domain: 'a.com', source: 'purchased', is_primary: true, phase: 'live', ssl_status: 'x' }] })
      : json(orders),
  )
  const r = await run(domainReadTools(ctx).list_my_domains, {})
  assert.deepEqual(r, {
    domains: [{ domain: 'a.com', is_primary: true, phase: 'live', source: 'purchased' }],
    orders: [{ order_id: 7, domain: 'a.com', status: 'failed', auto_renew: true, payment_method: 'khqr' }],
  })
  const dom = calls.find((c) => c.url.pathname.endsWith('/custom-domains'))!
  assert.equal(dom.url.searchParams.get('community_id'), '42')
})

test('get_domain_order finds by id, else not found', async () => {
  const { ctx } = makeCtx(() => json(orders))
  const t = domainReadTools(ctx).get_domain_order
  assert.deepEqual(await run(t, { order_id: 7 }), { order_id: 7, domain: 'a.com', status: 'failed', last_error: 'card declined' })
  assert.deepEqual(await run(t, { order_id: '7' }), { order_id: 7, domain: 'a.com', status: 'failed', last_error: 'card declined' })
  assert.deepEqual(await run(t, { order_id: 8 }), { error: 'Order not found.' })
})

test('serey-api failures become { error } with the plain reason', async () => {
  const { ctx } = makeCtx(() => json({ message: 'Only the owner can do that.' }, 403))
  const tools = domainReadTools(ctx)
  for (const [t, input] of [
    [tools.suggest_domains, { keyword: 'x' }],
    [tools.check_domain, { domain: 'x.com', years: 1 }],
    [tools.check_domain_eligibility, {}],
    [tools.list_my_domains, {}],
    [tools.get_domain_order, { order_id: 1 }],
  ] as const) {
    assert.deepEqual(await run(t, input), { error: 'Only the owner can do that.' })
  }
})

test('every tool refuses without a communityId and never calls serey-api', async () => {
  const { ctx, calls } = makeCtx(() => json({}), { communityId: undefined })
  const tools = domainReadTools(ctx)
  for (const [t, input] of [
    [tools.suggest_domains, { keyword: 'x' }],
    [tools.check_domain, { domain: 'x.com', years: 1 }],
    [tools.check_domain_eligibility, {}],
    [tools.list_my_domains, {}],
    [tools.get_domain_order, { order_id: 1 }],
  ] as const) {
    assert.deepEqual(await run(t, input), { error: 'Open the dashboard for one of your platforms first.' })
  }
  assert.equal(calls.length, 0)
})

test('a community_id in the input is ignored', async () => {
  const { ctx, calls } = makeCtx(() => json({ keyword: 'x', suggestions: [] }))
  await run(domainReadTools(ctx).suggest_domains, { keyword: 'x', community_id: 99 })
  assert.equal(calls[0].url.searchParams.get('community_id'), '42')
})

test('orders from other platforms are hidden', async () => {
  const mixed = { orders: [...orders.orders, { community_id: 99, id: 8, domain: 'b.com', status: 'paid', last_error: 'secret' }] }
  const { ctx } = makeCtx((c) => (c.url.pathname.endsWith('/custom-domains') ? json({ domains: [] }) : json(mixed)))
  const tools = domainReadTools(ctx)
  const list: any = await run(tools.list_my_domains, {})
  assert.deepEqual(list.orders.map((o: any) => o.order_id), [7])
  assert.deepEqual(await run(tools.get_domain_order, { order_id: 8 }), { error: 'Order not found.' })
})

test('an empty 2xx body becomes an error, not a crash', async () => {
  const { ctx } = makeCtx(() => new Response('', { status: 200 }))
  const tools = domainReadTools(ctx)
  assert.deepEqual(await run(tools.check_domain_eligibility, {}), { error: 'Serey could not do that right now.' })
  assert.deepEqual(await run(tools.get_domain_order, { order_id: 1 }), { error: 'Serey could not do that right now.' })
})

test('KHQR is offered only to platforms in Cambodia', async () => {
  const { ctx } = makeCtx(() => json({ domain: 'a.com', available: true, years: 1, price_usd: 12, price_per_year_usd: 12 }), { page: '/cambodia' })
  const r = await run(domainReadTools(ctx).check_domain, { domain: 'a.com', years: 1 })
  assert.deepEqual(r.payment_methods, ['KHQR', 'Card (Stripe)', 'Stablecoin'])
})
