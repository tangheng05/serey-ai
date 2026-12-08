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
  }
}
