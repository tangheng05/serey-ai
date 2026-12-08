import { test } from 'node:test'
import { PLAN_CHANGES } from '../src/tools/plan-catalog.ts'
import assert from 'node:assert/strict'
import { dashboardTools } from '../src/packs/dashboard/tools.ts'
import { planTools } from '../src/tools/plans.ts'
import { support } from '../src/packs/support/pack.ts'
import { dashboard } from '../src/packs/dashboard/pack.ts'
import { domains } from '../src/packs/domains/pack.ts'
import { migration } from '../src/packs/migration/pack.ts'
import { writing } from '../src/packs/writing/pack.ts'
import { makeCtx, json } from './support/ctx.ts'

const opts = { toolCallId: 't', messages: [] } as any
const run = (t: any, input: unknown) => t.execute(input, opts)

test('get_plan_status maps the subscription', async () => {
  const { ctx, calls } = makeCtx(() =>
    json({ has_active_subscription: true, subscription_status: 'grace_period', days_until_expiry: 3, is_trial: false, subscription: { plan_name: 'Pro', plan_type: 'x' } }),
  )
  const r = await run((planTools(ctx).get_plan_status as any), {})
  assert.deepEqual(r, { status: 'grace_period', plan_name: 'Pro', days_until_expiry: 3, is_trial: false, changing_plans: PLAN_CHANGES })
  assert.equal(calls[0].url.pathname, '/api/v2/subscription/active')
})

test('get_plan_status with no subscription', async () => {
  const { ctx } = makeCtx(() => json({ has_active_subscription: false, subscription_status: 'none', days_until_expiry: null, is_trial: false, subscription: null }))
  assert.deepEqual(await run((planTools(ctx).get_plan_status as any), {}), { status: 'none', plan_name: null, days_until_expiry: null, is_trial: false, changing_plans: PLAN_CHANGES })
})

test('get_plan_status relays the plain reason on failure', async () => {
  const { ctx } = makeCtx(() => json({ message: 'Not allowed.' }, 403))
  assert.deepEqual(await run((planTools(ctx).get_plan_status as any), {}), { error: 'Not allowed.' })
})

test('open_section returns label and href', async () => {
  const { ctx } = makeCtx(() => json({}))
  const t = dashboardTools(ctx).open_section
  assert.deepEqual(await run(t, { section: 'buy_domain' }), { label: 'Buy a domain', href: '/social-media-owners/domains/buy' })
  assert.deepEqual(await run(t, { section: 'substack' }), { label: 'Substack import', href: '/social-media-owners?menu=SUBSTACK_IMPORT' })
})

test('every pack has get_plans, and get_plan_status only for signed-in users', () => {
  const anon = makeCtx(() => json({}), { identity: { kind: 'anonymous', ip: 'x' } }).ctx
  const user = makeCtx(() => json({})).ctx
  for (const p of [support, dashboard, domains, migration, writing]) {
    const a = Object.keys(p.tools!(anon))
    const u = Object.keys(p.tools!(user))
    assert.ok(a.includes('get_plans') && u.includes('get_plans'), p.id)
    assert.ok(!a.includes('get_plan_status'), p.id)
    assert.ok(u.includes('get_plan_status'), p.id)
  }
})
