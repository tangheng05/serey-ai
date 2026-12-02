import { tool } from 'ai'
import { z } from 'zod'
import type { ToolContext } from '../types.ts'
import { planTools } from '../../tools/plans.ts'
import { trendingTools } from '../../tools/trending.ts'
import { platformOverviewTools } from '../../tools/platform-overview.ts'
import { subdomainTools } from './subdomains.ts'
import { countryTools } from './country.ts'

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
    ...planTools(ctx),
    ...trendingTools(ctx),
    ...platformOverviewTools(ctx),
    ...subdomainTools(ctx),
    ...countryTools(ctx),
    open_section: tool({
      description: 'Get the label and link of a dashboard section so the user can open it.',
      inputSchema: z.object({ section: z.enum(Object.keys(SECTIONS) as [keyof typeof SECTIONS, ...(keyof typeof SECTIONS)[]]) }),
      execute: async ({ section }) => SECTIONS[section],
    }),
  }
}
