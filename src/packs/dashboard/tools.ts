import { tool } from 'ai'
import { z } from 'zod'
import type { ToolContext } from '../types.ts'
import { callSereyApi } from '../../serey-api/client.ts'

const SECTIONS = {
  domains: { label: 'Domains', href: '/social-media-owners/domains' },
  buy_domain: { label: 'Buy a domain', href: '/social-media-owners/domains/buy' },
  custom_domain: { label: 'Connect a custom domain', href: '/social-media-owners/domains/custom' },
  substack: { label: 'Substack import', href: '/social-media-owners?menu=SUBSTACK_IMPORT' },
  settings: { label: 'Community settings', href: '/social-media-owners/community-settings' },
  analytics: { label: 'Analytics', href: '/social-media-owners/analytics' },
}

export function dashboardTools(ctx: ToolContext) {
  return {
    get_plan_status: tool({
      description: "Show the user's subscription plan: status, plan name, days until it expires and whether it is a trial.",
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
        }
      },
    }),
    open_section: tool({
      description: 'Get the label and link of a dashboard section so the user can open it.',
      inputSchema: z.object({ section: z.enum(Object.keys(SECTIONS) as [keyof typeof SECTIONS, ...(keyof typeof SECTIONS)[]]) }),
      execute: async ({ section }) => SECTIONS[section],
    }),
  }
}
