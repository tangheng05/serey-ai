import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planTools } from '../src/tools/plans.ts'
import { makeCtx, json } from './support/ctx.ts'
import type { ToolContext } from '../src/packs/types.ts'

const opts = { toolCallId: 't', messages: [] } as any
const run = async (t: any, input: unknown = {}) => t.execute(await t.inputSchema.parse(input), opts)

const categories = {
  communities: [
    {
      category_name: 'Places',
      communities: [
        { id: 1, title: 'Global', parent_id: null, is_publish: true },
        { id: 3, title: 'Cambodia', parent_id: 1, is_publish: true },
        { id: 12, title: 'Phnom Penh', parent_id: 3, is_publish: true, child_communities: [{ id: 50, title: 'Cafe', parent_id: 12 }] },
        { id: 7, title: 'Netherlands', parent_id: 1, is_publish: true },
      ],
    },
  ],
}

let n = 0
function plans(over: Partial<ToolContext>, fail = false) {
  const url = `https://api${++n}.test`
  const { ctx } = makeCtx((c) => (fail ? json({}, 500) : c.url.pathname.endsWith('/community/categories/list') ? json(categories) : json({}, 404)), {
    identity: { kind: 'anonymous', ip: '1.1.1.1' },
    page: '/',
    communityId: undefined,
    ...over,
    config: { sereyApiUrl: url, sereyApiTokenHeader: 'authorization' } as any,
  } as Partial<ToolContext>)
  return run(planTools(ctx).get_plans)
}

const names = (r: any) => r.plans.map((p: any) => p.name)

test('get_plans shows the four plans from the plans page, international by default, never a region', async () => {
  const r = await plans({})
  assert.deepEqual(names(r), ['Homepage', 'Publishing', 'Commerce', 'Premium'])
  const home = r.plans[0]
  assert.deepEqual(home.prices, [{ price: '$12.99', per: 'month' }, { price: '$108', per: 'year', equals: '$9 / month' }])
  assert.ok(home.features.includes('Homepage, incl. AI website builder'))
  assert.match(JSON.stringify(r), /30 days/)
  assert.ok(!/region|cambodia|international/i.test(JSON.stringify(r)))
})

test('get_plans uses Cambodia prices on Cambodia pages', async () => {
  const r = await plans({ page: '/cambodia/serey-ai' })
  assert.deepEqual(names(r), ['Homepage', 'Publishing', 'Commerce', 'Premium'])
  assert.deepEqual(r.plans[0].prices.map((p: any) => p.price), ['$5.99', '$14.99', '$49.99'])
})

test('get_plans uses Cambodia prices on Cambodia and every platform under it', async () => {
  for (const id of [3, 12, 50]) assert.equal((await plans({ communityId: id })).plans[0].prices[0].price, '$5.99', String(id))
  assert.equal((await plans({ communityId: 7 })).plans[0].prices[0].price, '$12.99')
})

test('get_plans falls back to international when the platform lookup fails', async () => {
  assert.equal((await plans({ communityId: 12 }, true)).plans[0].prices[0].price, '$12.99')
})

test('plan tools say plans can be upgraded but never downgraded', async () => {
  const r = await plans({})
  assert.match(r.changing_plans, /never downgraded/)
  assert.match(r.changing_plans, /Homepage, Commerce, Publishing, Premium/)
})

test('renew_plan gives a Renew button only when the plan page would', async () => {
  const { renewal } = await import('../src/tools/plans.ts')
  const sub = { plan_name: 'Publishing', plan_type: 'publishing' }
  const ended = renewal({ subscription_status: 'expired', subscription: sub, is_recurring: false })
  assert.equal(ended.can_renew, true)
  assert.equal(ended.href, '/social-media-owners?renew=1&highlight_plan=publishing')
  assert.equal(ended.label, 'Renew Publishing')
  assert.equal(renewal({ subscription_status: 'grace_period', subscription: sub }).can_renew, true)
  assert.equal(renewal({ subscription_status: 'active', subscription: sub, days_until_expiry: 5 }).can_renew, true)
  assert.match(renewal({ subscription_status: 'active', subscription: sub, days_until_expiry: 20 }).reason ?? "", /7 days before/)
  assert.match(renewal({ subscription_status: 'active', subscription: sub, is_recurring: true }).reason ?? "", /renews by itself/)
  assert.match(renewal({ subscription_status: 'grace_period', subscription: sub, is_recurring: true }).reason ?? "", /payment failed/)
  assert.equal(renewal({ subscription_status: 'expired', subscription: sub, is_recurring: true }).can_renew, true)
  assert.equal(renewal({ subscription_status: 'none' }).can_renew, false)
  assert.equal(renewal({ subscription_status: 'active', subscription: sub, is_trial: true }).href, '/social-media-owners?renew=1')
})
