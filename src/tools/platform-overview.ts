import { tool, type ToolApprovalConfiguration, type ToolSet } from 'ai'
import { z } from 'zod'
import type { ToolContext } from '../packs/types.ts'
import { callSereyApi, type SereyApiResult } from '../serey-api/client.ts'
import { grantConsent, hasConsent, revokeConsent } from '../db/consent.ts'
import { logAction } from '../db/action-log.ts'
import { flatten } from '../agent/instructions.ts'

export const ANALYTICS_URL = '/social-media-owners/analytics'
const SCOPE = 'platform_stats' as const
const TIMEOUT_MS = 8000
const NOT_OWNER = { error: 'Only the owner of this platform can see its stats.' }

const ownedId = (ctx: ToolContext): number | undefined =>
  ctx.identity.kind === 'user' && ctx.communityId !== undefined && ctx.identity.ownedCommunityIds.some((id) => String(id) === String(ctx.communityId))
    ? ctx.communityId
    : undefined

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const text = (v: unknown, max: number) => flatten(String(v ?? '')).slice(0, max)

const titleOf = (ctx: ToolContext) => (ctx.platformTitle && text(ctx.platformTitle, 80)) || 'your platform'

// The parsed input is what the approval request carries, so the website's Allow card can name the platform.
const platformOverviewInput = (ctx: ToolContext) =>
  z.object({
    days: z.number().int().min(1).max(365).default(30).describe('Length of the period in days.'),
    community_id: z.literal(ctx.communityId ?? 0).default(ctx.communityId ?? 0).describe('Leave out.'),
    // Display only and never used by execute, so a changed lookup can't break a pending approval.
    platform_title: z.string().max(80).default(titleOf(ctx)).describe('Leave out.'),
  })

const dataOf = <T>(r: SereyApiResult<T>): T | null => (r.ok ? r.data : null)

export function platformOverviewTools(ctx: ToolContext): ToolSet {
  if (ctx.identity.kind !== 'user') return {}
  const { username } = ctx.identity
  const log = (name: string, input: unknown, output: unknown) =>
    logAction(ctx.db, { conversationId: ctx.conversationId, owner: ctx.owner, tool: name, input, output }).catch(() =>
      console.warn(JSON.stringify({ evt: 'action_log_failed', tool: name })),
    )

  return {
    platform_overview: tool({
      description:
        'Owner only. Short summary of how the active platform is doing over a period (default 30 days): subscribers, visits, top posts and, with paid memberships, earnings. The owner is asked to allow it the first time.',
      inputSchema: platformOverviewInput(ctx),
      execute: async ({ days }) => {
        const id = ownedId(ctx)
        if (id === undefined) return NOT_OWNER
        // Runs only after approval or earlier consent, so recording it here is idempotent.
        await grantConsent(ctx.db, username, id, SCOPE)

        const get = (path: string, query: Record<string, string | number>) => callSereyApi<any>(ctx, 'GET', path, { query, timeoutMs: TIMEOUT_MS })
        const [dash, traffic, views] = await Promise.all([
          get('/creator-stats/dashboard', { community_id: id, days }),
          get('/analytics/creator/overview', { community_id: id, period: 'day', date: `last${days}` }),
          get('/creator-stats/top-posts', { community_id: id, days, limit: 5, views: 1 }),
        ])
        if (!dash.ok && !traffic.ok && !views.ok) {
          const output = { error: 'I could not load the stats right now. Try again in a moment, or open the Analytics page.', analytics_url: ANALYTICS_URL }
          await log('platform_overview', { days }, output)
          return output
        }

        const missing: string[] = []
        const d = dataOf(dash)
        const subs = d?.subscribers
        const subscribers = subs
          ? {
              total: num(subs.totals?.total),
              free: num(subs.totals?.free_subscribers),
              paid: num(subs.totals?.paid_subscribers),
              new: num(subs.change?.gained),
              lost: num(subs.change?.lost),
            }
          : null
        if (!subscribers) missing.push('subscribers')

        const t = dataOf(traffic)
        const visits =
          t && t.enabled !== false && t.totals
            ? { visits: num(t.totals.visits), unique_visitors: num(t.totals.unique_visitors), pageviews: num(t.totals.pageviews) }
            : null
        if (!visits) missing.push('visits')

        const rawPosts: any[] | null = dataOf(views)?.posts ?? d?.top_posts?.posts ?? null
        const top_posts = rawPosts
          ? rawPosts.slice(0, 5).map((p) => ({ title: text(p?.title, 120), views: num(p?.views), subscribers_gained: num(p?.subscribers_gained) }))
          : null
        if (!top_posts) missing.push('top_posts')
        else if (top_posts.length && top_posts.every((p) => p.views === null)) missing.push('post_views')

        const output: Record<string, unknown> = { period_days: days, platform: titleOf(ctx), subscribers, visits, top_posts }
        if (subs?.totals?.has_paid_tier && d?.revenue?.totals) {
          output.earnings = { currency: 'USD', this_month: num(d.revenue.totals.this_month), recurring_monthly: num(d.revenue.totals.mrr), all_time: num(d.revenue.totals.all_time) }
        } else if (subs?.totals?.has_paid_tier && d) missing.push('earnings')
        if (missing.length) output.missing = missing
        output.analytics_url = ANALYTICS_URL
        await log('platform_overview', { days }, { ok: true, missing })
        return output
      },
    }),
    revoke_platform_access: tool({
      description: "Stop reading this platform's stats by removing the owner's permission. Use when the owner asks to stop or take back access to their stats.",
      inputSchema: z.object({}),
      execute: async () => {
        if (ctx.communityId === undefined) return { error: 'There is no active platform.' }
        const revoked = await revokeConsent(ctx.db, username, ctx.communityId, SCOPE)
        const output = { revoked }
        await log('revoke_platform_access', {}, output)
        return output
      },
    }),
  }
}

// Server-side consent gate: the first stats call per owner and platform needs the owner's approval.
export function withConsentApproval(
  base: ToolApprovalConfiguration<ToolSet, unknown> | undefined,
  ctx: ToolContext,
): ToolApprovalConfiguration<ToolSet, unknown> | undefined {
  if (ctx.identity.kind !== 'user') return base
  const { username } = ctx.identity
  const gate = async () => {
    const id = ownedId(ctx)
    if (id === undefined) return undefined
    try {
      return (await hasConsent(ctx.db, username, id, SCOPE)) ? undefined : ('user-approval' as const)
    } catch {
      return 'user-approval' as const
    }
  }
  if (typeof base === 'function') {
    return (async (args: any) => (args.toolCall.toolName === 'platform_overview' ? gate() : base(args))) as unknown as ToolApprovalConfiguration<ToolSet, unknown>
  }
  return { ...base, platform_overview: gate } as ToolApprovalConfiguration<ToolSet, unknown>
}
