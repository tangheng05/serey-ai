import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import type { ToolContext } from '../packs/types.ts'
import { callSereyApi } from '../serey-api/client.ts'
import { PLAN_CHANGES, plansFor } from './plan-catalog.ts'

export function planTools(ctx: ToolContext): ToolSet {
  const get_plans = tool({
    description: 'List the Serey plans shown on the plans page, with prices (USD) and what each includes.',
    inputSchema: z.object({}),
    execute: () => plansFor(ctx),
  })
  if (ctx.identity.kind !== 'user') return { get_plans }
  return {
    get_plans,
    get_plan_status: tool({
      description: "Show the user's subscription plan: status, plan name, days until it expires, whether it is a trial, and which plans they can change to.",
      inputSchema: z.object({}),
      execute: async () => {
        const r = await callSereyApi<any>(ctx, 'GET', '/subscription/active')
        if (!r.ok) return { error: r.message }
        const d = r.data
        return {
          status: d.subscription_status,
          plan_name: d.subscription?.plan_name ?? null,
          days_until_expiry: d.days_until_expiry ?? null,
          is_trial: Boolean(d.is_trial),
          changing_plans: PLAN_CHANGES,
        }
      },
    }),
    renew_plan: tool({
      description:
        "Get a Renew button for the user's own plan when it has ended, is in its grace period or ends within 7 days. Call it whenever they want to renew or their site went offline. The user pays on the page; you never take payment.",
      inputSchema: z.object({}),
      execute: async () => {
        const r = await callSereyApi<any>(ctx, 'GET', '/subscription/active')
        if (!r.ok) return { error: r.message }
        return renewal(r.data)
      },
    }),
  }
}

const PLANS_HREF = '/social-media-owners?renew=1'

// The same rule as the plan page's Renew button.
export function renewal(d: any) {
  const status = d?.subscription_status ?? 'none'
  const plan = d?.subscription
  const type = plan?.plan_type
  if (!plan || !type || d.is_trial) {
    return { can_renew: false, reason: 'There is no paid plan to renew. The user can pick a plan.', label: 'Plans', href: PLANS_HREF }
  }
  if (d.is_recurring && status !== 'expired') {
    return {
      can_renew: false,
      reason:
        status === 'grace_period'
          ? 'This plan renews by card and the last payment failed. Update the payment method on the plan page.'
          : 'This plan renews by itself, so there is nothing to do.',
    }
  }
  if (status === 'active' && (d.days_until_expiry ?? Infinity) > 7) {
    return { can_renew: false, reason: `Renewing opens 7 days before the end date; ${d.days_until_expiry} days are left.` }
  }
  return {
    can_renew: true,
    status,
    plan_name: plan.plan_name ?? null,
    label: `Renew ${plan.plan_name || 'your plan'}`,
    href: `${PLANS_HREF}&highlight_plan=${encodeURIComponent(type)}`,
    note: status === 'expired' || status === 'grace_period' ? 'Renewing brings the site back online with all its content.' : undefined,
  }
}
