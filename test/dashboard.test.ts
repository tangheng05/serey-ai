import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dashboardTools } from '../src/packs/dashboard/tools.ts'
import { makeCtx, json } from './support/ctx.ts'

const opts = { toolCallId: 't', messages: [] } as any
const run = (t: any, input: unknown) => t.execute(input, opts)

test('get_plan_status maps the subscription', async () => {
  const { ctx, calls } = makeCtx(() =>
    json({ has_active_subscription: true, subscription_status: 'grace_period', days_until_expiry: 3, is_trial: false, subscription: { plan_name: 'Pro', plan_type: 'x' } }),
  )
  const r = await run(dashboardTools(ctx).get_plan_status, {})
  assert.deepEqual(r, { status: 'grace_period', plan_name: 'Pro', days_until_expiry: 3, is_trial: false })
  assert.equal(calls[0].url.pathname, '/api/v2/subscription/active')
})

test('get_plan_status with no subscription', async () => {
  const { ctx } = makeCtx(() => json({ has_active_subscription: false, subscription_status: 'none', days_until_expiry: null, is_trial: false, subscription: null }))
  assert.deepEqual(await run(dashboardTools(ctx).get_plan_status, {}), { status: 'none', plan_name: null, days_until_expiry: null, is_trial: false })
})

test('get_plan_status relays the plain reason on failure', async () => {
  const { ctx } = makeCtx(() => json({ message: 'Not allowed.' }, 403))
  assert.deepEqual(await run(dashboardTools(ctx).get_plan_status, {}), { error: 'Not allowed.' })
})

test('open_section returns label and href', async () => {
  const { ctx } = makeCtx(() => json({}))
  const t = dashboardTools(ctx).open_section
  assert.deepEqual(await run(t, { section: 'buy_domain' }), { label: 'Buy a domain', href: '/social-media-owners/domains/buy' })
  assert.deepEqual(await run(t, { section: 'substack' }), { label: 'Substack import', href: '/social-media-owners?menu=SUBSTACK_IMPORT' })
})
