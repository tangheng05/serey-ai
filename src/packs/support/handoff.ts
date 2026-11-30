import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import type { ToolContext } from '../types.ts'
import { loadCommunities } from '../discovery/tools.ts'

const MAX_REQUEST = 500

export function handoffTools(ctx: ToolContext): ToolSet {
  if (ctx.identity.kind !== 'user') return {}
  const owned = ctx.identity.ownedCommunityIds
  return {
    open_domains_assistant: tool({
      description: "Hand a domain request (buy or connect a domain) to the owner's dashboard Domains page. Returns a url the site shows as a button.",
      inputSchema: z.object({ request: z.string().describe("The user's own words about the domain.") }),
      execute: async ({ request }) => {
        const communityId = ctx.communityId !== undefined && owned.includes(ctx.communityId) ? ctx.communityId : owned[0]
        if (communityId === undefined) return { error: 'Domains are for platform owners. You can start a platform from the plans page.' }
        const url = `/social-media-owners/domains?assistant=${encodeURIComponent([...request].slice(0, MAX_REQUEST).join(''))}&communityId=${communityId}`
        const r = await loadCommunities(ctx).catch(() => undefined)
        const title = r?.ok ? r.all.find((c) => String(c.community_id) === String(communityId))?.title : undefined
        return title ? { url, platform: title } : { url }
      },
    }),
  }
}
