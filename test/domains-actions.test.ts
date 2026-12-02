import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Db } from '../src/db/client.ts'
import { DOMAIN_ACTIONS, domainActionApproval, domainActionTools } from '../src/packs/domains/tools/actions.ts'
import { domains } from '../src/packs/domains/pack.ts'
import { makeCtx, json } from './support/ctx.ts'

const opts = { toolCallId: 't', messages: [] } as any
const run = async (t: any, input: unknown) => t.execute(await t.inputSchema.parse(input), opts)

function fakeDb() {
  const rows: unknown[][] = []
  const db = Object.assign((_: TemplateStringsArray, ...values: unknown[]) => {
    rows.push(values)
    return Promise.resolve([])
  }, { json: (v: unknown) => v }) as unknown as Db
  return { db, rows }
}

const ORDERS = { orders: [{ community_id: 42, id: 7, domain: 'a.com', status: 'active' }, { community_id: 99, id: 8, domain: 'b.com', status: 'active' }] }

function setup(reply: unknown, status = 200, over = {}) {
  const { db, rows } = fakeDb()
  const { ctx, calls } = makeCtx(
    (c) => (c.url.pathname.endsWith('/domain/orders') ? json(ORDERS) : json(reply, status)),
    { db, conversationId: 'conv-1', owner: 'user:a', ...over },
  )
  const writes = () => calls.filter((c) => c.init.method !== 'GET')
  return { tools: domainActionTools(ctx), calls, writes, rows }
}

const sent = (c: { url: URL; init: RequestInit }) => ({
  method: c.init.method,
  path: c.url.pathname,
  body: JSON.parse(String(c.init.body)),
})

test('every action tool needs user approval in the domains pack', () => {
  const names = Object.keys(setup({}).tools)
  assert.deepEqual(names.sort(), [...DOMAIN_ACTIONS].sort())
  for (const name of DOMAIN_ACTIONS) assert.equal((domains.toolApproval as any)[name], 'user-approval')
  assert.deepEqual(domains.toolApproval, domainActionApproval)
})

test('each action calls the right method, path and body', async () => {
  const cases: [string, unknown, unknown, { method: string; path: string; body: unknown }][] = [
    [
      'create_domain_order',
      { domain: 'Cafe.com', years: 2, payment_method: 'STRIPE', auto_renew: true },
      { order_id: 5, domain: 'cafe.com', price_usd: 24, years: 2, currency: 'USD', order_status: 'pending_payment', auto_renew: true },
      { method: 'POST', path: '/api/v2/community/domain/order', body: { community_id: 42, domain: 'cafe.com', years: 2, payment_method: 'STRIPE', auto_renew: true } },
    ],
    ['cancel_domain_order', { order_id: 7 }, {}, { method: 'POST', path: '/api/v2/community/domain/order/cancel', body: { order_id: 7 } }],
    [
      'renew_domain',
      { order_id: 7, years: 1, payment_method: 'STRIPE' },
      { order_id: 9, domain: 'a.com', price_usd: 12, years: 1, order_status: 'pending_payment', is_renewal: true },
      { method: 'POST', path: '/api/v2/community/domain/renew', body: { order_id: 7, years: 1, payment_method: 'STRIPE' } },
    ],
    ['set_domain_auto_renew', { order_id: 7, enabled: true }, { order_id: 7, auto_renew: true }, { method: 'POST', path: '/api/v2/community/domain/auto-renew', body: { order_id: 7, enabled: true } }],
    ['connect_custom_domain', { domain: 'shop.example.com' }, { domain: 'shop.example.com', phase: 'pending_dns' }, { method: 'POST', path: '/api/v2/community/custom-domain', body: { community_id: 42, domain: 'shop.example.com' } }],
    ['disconnect_custom_domain', { domain: 'shop.example.com' }, {}, { method: 'DELETE', path: '/api/v2/community/custom-domain', body: { community_id: 42, domain: 'shop.example.com' } }],
    ['set_primary_domain', { domain: 'shop.example.com' }, {}, { method: 'POST', path: '/api/v2/community/custom-domain/primary', body: { community_id: 42, domain: 'shop.example.com' } }],
    [
      'add_dns_record',
      { order_id: 7, type: 'MX', host: '@', value: 'mx.mail.com', priority: 10 },
      {},
      { method: 'POST', path: '/api/v2/community/domain/dns', body: { order_id: 7, type: 'MX', host: '@', value: 'mx.mail.com', priority: 10 } },
    ],
    [
      'update_dns_record',
      { order_id: 7, type: 'A', host: '@', current_value: '1.1.1.1', new_value: '2.2.2.2', ttl: 300 },
      {},
      { method: 'PUT', path: '/api/v2/community/domain/dns', body: { order_id: 7, type: 'A', host: '@', current_value: '1.1.1.1', new_value: '2.2.2.2', ttl: 300 } },
    ],
    ['delete_dns_record', { order_id: 7, type: 'TXT', host: '@', value: 'v=spf1' }, {}, { method: 'DELETE', path: '/api/v2/community/domain/dns', body: { order_id: 7, type: 'TXT', host: '@', value: 'v=spf1' } }],
    [
      'set_nameservers',
      { order_id: 7, nameservers: ['ns1.x.com', 'ns2.x.com'] },
      { message: 'ok', nameservers: ['ns1.x.com', 'ns2.x.com'], warning: 'Serey DNS stops applying' },
      { method: 'POST', path: '/api/v2/community/domain/nameservers', body: { order_id: 7, nameservers: ['ns1.x.com', 'ns2.x.com'] } },
    ],
  ]
  assert.equal(cases.length, DOMAIN_ACTIONS.length)
  for (const [name, input, reply, expected] of cases) {
    const { tools, writes, rows } = setup(reply)
    const out = await run((tools as any)[name], input)
    assert.ok(!('error' in out), `${name}: ${JSON.stringify(out)}`)
    assert.equal(writes().length, 1, name)
    assert.deepEqual(sent(writes()[0]), expected, name)
    assert.equal(writes()[0].init.headers && (writes()[0].init.headers as any).authorization, 'Bearer JWT')
    assert.equal(rows.length, 1, name)
    assert.deepEqual(rows[0].slice(0, 3), ['conv-1', 'user:a', name])
    assert.deepEqual(rows[0][4], out)
  }
})

test('outputs have the documented shapes', async () => {
  let s = setup({ order_id: 5, domain: 'cafe.com', price_usd: 12, years: 1, currency: 'USD', order_status: 'pending_payment', auto_renew: false })
  assert.deepEqual(await run(s.tools.create_domain_order, { domain: 'cafe.com', years: 1, payment_method: 'STRIPE' }), {
    order_id: 5, domain: 'cafe.com', price_usd: 12, years: 1, payment_method: 'STRIPE', auto_renew: false,
  })

  s = setup({ order_id: 9, domain: 'a.com', price_usd: 24, years: 2, order_status: 'pending_payment', is_renewal: true })
  assert.deepEqual(await run(s.tools.renew_domain, { order_id: 7, years: 2, payment_method: 'CRYPTO' }), {
    order_id: 9, domain: 'a.com', price_usd: 24, years: 2, payment_method: 'CRYPTO',
  })

  s = setup({
    connected: true, domain: 'www.example.com', source: 'external', is_primary: false, domain_status: 'pending', ssl_status: 'pending',
    phase: 'pending_dns', phase_message: 'x', cname_target: 'cname.serey.io',
    validation_records: [{ txt_name: '_acme.www.example.com', txt_value: 'abc' }],
    ownership_verification: { type: 'txt', name: '_cf.www.example.com', value: 'own' },
  })
  assert.deepEqual(await run(s.tools.connect_custom_domain, { domain: 'www.example.com' }), {
    domain: 'www.example.com',
    phase: 'pending_dns',
    records: [
      { type: 'CNAME', host: 'www.example.com', value: 'cname.serey.io', verified: false },
      { type: 'TXT', host: '_cf.www.example.com', value: 'own', verified: false },
      { type: 'TXT', host: '_acme.www.example.com', value: 'abc', verified: false },
    ],
  })

  s = setup({ message: 'Nameservers updated', nameservers: ['a', 'b'], warning: 'DNS records here stop applying.' })
  assert.deepEqual(await run(s.tools.set_nameservers, { order_id: 7, nameservers: ['a', 'b'] }), {
    message: 'Nameservers updated', nameservers: ['a', 'b'], warning: 'DNS records here stop applying.',
  })
})

test('input schemas: auto_renew only with STRIPE, auto-renew only on, 2-4 nameservers', () => {
  const { tools } = setup({})
  const ok = (t: any, i: unknown) => (t.inputSchema as any).safeParse(i).success
  assert.ok(!ok(tools.create_domain_order, { domain: 'a.com', years: 1, payment_method: 'CRYPTO', auto_renew: true }))
  assert.ok(ok(tools.create_domain_order, { domain: 'a.com', years: 1, payment_method: 'STRIPE', auto_renew: true }))
  assert.ok(!ok(tools.create_domain_order, { domain: 'a.com', years: 11, payment_method: 'STRIPE' }))
  assert.ok(!ok(tools.set_domain_auto_renew, { order_id: 7, enabled: false }))
  assert.ok(!ok(tools.set_nameservers, { order_id: 7, nameservers: ['a'] }))
  assert.ok(!ok(tools.set_nameservers, { order_id: 7, nameservers: ['a', 'b', 'c', 'd', 'e'] }))
  assert.ok(!ok(tools.add_dns_record, { order_id: 7, type: 'SRV', host: '@', value: 'x' }))
  assert.ok(!ok(tools.cancel_domain_order, { order_id: '7' }))
  assert.ok(!ok(tools.cancel_domain_order, { order_id: 0 }))
  assert.ok(!ok(tools.cancel_domain_order, { order_id: 7.5 }))
  assert.ok(!ok(tools.add_dns_record, { order_id: 7, type: 'A', host: '@', value: '1.1.1.1', ttl: 299 }))
  assert.ok(ok(tools.add_dns_record, { order_id: 7, type: 'A', host: '@', value: '1.1.1.1', ttl: 300 }))
  assert.ok(!ok(tools.add_dns_record, { order_id: 7, type: 'A', host: '', value: '1.1.1.1' }))
  assert.ok(!ok(tools.update_dns_record, { order_id: 7, type: 'A', host: '@', current_value: '1', new_value: '' }))
  assert.ok(!ok(tools.delete_dns_record, { order_id: 7, type: 'A', host: '@', value: '' }))
  assert.ok(!ok(tools.connect_custom_domain, { domain: '' }))
  assert.ok(!ok(tools.set_nameservers, { order_id: 7, nameservers: ['a', ''] }))
})

test('serey-api errors are relayed as { error } and still logged once', async () => {
  const { tools, rows } = setup({ message: 'That domain is taken.' }, 400)
  assert.deepEqual(await run(tools.create_domain_order, { domain: 'a.com', years: 1, payment_method: 'STRIPE' }), { error: 'That domain is taken.' })
  assert.equal(rows.length, 1)
  assert.deepEqual(rows[0][4], { error: 'That domain is taken.' })
  const s = setup({ message: 'Save a card first.' }, 400)
  assert.deepEqual(await run(s.tools.set_domain_auto_renew, { order_id: 7, enabled: true }), { error: 'Save a card first.' })
  assert.equal(s.rows.length, 1)
})

test('order actions refuse an order from another platform without writing', async () => {
  const { tools, writes } = setup({})
  for (const [name, input] of [
    ['cancel_domain_order', { order_id: 8 }],
    ['renew_domain', { order_id: 8, years: 1, payment_method: 'STRIPE' }],
    ['set_domain_auto_renew', { order_id: 8, enabled: true }],
    ['add_dns_record', { order_id: 8, type: 'A', host: '@', value: '1.1.1.1' }],
    ['update_dns_record', { order_id: 8, type: 'A', host: '@', current_value: '1', new_value: '2' }],
    ['delete_dns_record', { order_id: 8, type: 'A', host: '@', value: '1' }],
    ['set_nameservers', { order_id: 8, nameservers: ['a', 'b'] }],
  ] as const) {
    assert.deepEqual(await run((tools as any)[name], input), { error: 'That order is not on this platform.' }, name)
  }
  assert.equal(writes().length, 0)
})

test('every action refuses without a communityId and never calls serey-api', async () => {
  const { tools, calls, rows } = setup({}, 200, { communityId: undefined })
  const out = await run(tools.connect_custom_domain, { domain: 'a.com' })
  assert.deepEqual(out, { error: 'Open the dashboard for one of your platforms first.' })
  assert.deepEqual(await run(tools.create_domain_order, { domain: 'a.com', years: 1, payment_method: 'STRIPE' }), out)
  assert.deepEqual(await run(tools.cancel_domain_order, { order_id: 7 }), out)
  assert.equal(calls.length, 0)
  assert.equal(rows.length, 3)
})

test('a failed action_log write does not hide the result', async (t) => {
  const errors = t.mock.method(console, 'error', () => {})
  const db = Object.assign(() => Promise.reject(new Error('db down')), { json: (v: unknown) => v }) as unknown as Db
  const { ctx } = makeCtx(() => json({}), { db, conversationId: 'c', owner: 'user:a' })
  assert.deepEqual(await run(domainActionTools(ctx).set_primary_domain, { domain: 'a.com' }), { domain: 'a.com', is_primary: true })
  assert.equal(errors.mock.callCount(), 1)
})

test('KHQR orders are refused outside Cambodia and allowed on Cambodia pages', async () => {
  const out = setup({ order_id: 5, domain: 'cafe.com', price_usd: 12, years: 1, auto_renew: false })
  const r = await run(out.tools.create_domain_order, { domain: 'cafe.com', years: 1, payment_method: 'KHQR' })
  assert.match(r.error, /only available for platforms in Cambodia/)
  assert.ok(!out.calls.some((c: any) => c.url.pathname.endsWith('/domain/order')))
  const kh = setup({ order_id: 5, domain: 'cafe.com', price_usd: 12, years: 1, auto_renew: false }, 200, { page: '/cambodia' })
  const ok = await run(kh.tools.create_domain_order, { domain: 'cafe.com', years: 1, payment_method: 'KHQR' })
  assert.equal(ok.order_id, 5)
})
