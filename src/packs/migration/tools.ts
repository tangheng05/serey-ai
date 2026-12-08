import { tool } from 'ai'
import { z } from 'zod'
import type { ToolContext } from '../types.ts'
import { callSereyApi } from '../../serey-api/client.ts'
import { logAction } from '../../db/action-log.ts'
import { NO_COMMUNITY } from '../domains/tools/read.ts'

export const MIGRATION_ACTIONS = ['cancel_substack_import', 'set_substack_billing_paused', 'start_readers_email'] as const

export const migrationActionApproval = Object.fromEntries(MIGRATION_ACTIONS.map((name) => [name, 'user-approval' as const]))

type Out = Record<string, unknown>
type Action = (typeof MIGRATION_ACTIONS)[number]

const BASE = '/substack-import'
const NO_IMPORT = { error: 'There is no Substack import yet. Start one with the upload form.' }
const OTHER_PLATFORM = { error: 'Your Substack import belongs to another platform of yours, so I cannot change it from here.' }

// The import is tied to the writer, so confirm it belongs to the active platform first.
async function ownImport(ctx: ToolContext, communityId: number) {
  const r = await callSereyApi<any>(ctx, 'GET', `${BASE}/status`)
  if (!r.ok) return { error: r.message } as Out
  const row = r.data.substack_import
  if (!row) return NO_IMPORT
  if (String(row.community_id) !== String(communityId)) return OTHER_PLATFORM
  return { row }
}

export function migrationReadTools(ctx: ToolContext) {
  const communityId = ctx.communityId
  const scoped = <O>(run: (id: number) => Promise<O>) => async () => (communityId === undefined ? NO_COMMUNITY : run(communityId))

  return {
    substack_import_status: tool({
      description: "Show the owner's Substack import: status, post and reader counts, media, any error, the blockchain step, the readers email, whether Substack billing is paused, and the writer's own Substack domain (source_domain).",
      inputSchema: z.object({}),
      execute: scoped(async (id) => {
        const own = await ownImport(ctx, id)
        if (!('row' in own)) return own
        const { status, posts, subscribers, media_items, last_error, chain_status, campaign_status, billing_paused_at, source_domain } = own.row
        return {
          status, posts: posts?.counts, subscribers: subscribers?.counts, media_items, last_error,
          chain_status, campaign_status, billing_paused: Boolean(billing_paused_at), source_domain: source_domain ?? null,
        }
      }),
    }),
    substack_import_report: tool({
      description: 'Show the finished Substack import report and any problems found.',
      inputSchema: z.object({}),
      execute: scoped(async (id) => {
        const own = await ownImport(ctx, id)
        if (!('row' in own)) return own
        const r = await callSereyApi<any>(ctx, 'GET', `${BASE}/report`)
        return r.ok ? { report: r.data.report, problems: r.data.problems ?? [] } : { error: r.message }
      }),
    }),
    readers_email_status: tool({
      description: 'Show whether the "we have moved" email to imported readers can be started, and what blocks it.',
      inputSchema: z.object({}),
      execute: scoped(async (id) => {
        const own = await ownImport(ctx, id)
        if (!('row' in own)) return own
        const [c, p] = await Promise.all([
          callSereyApi<any>(ctx, 'GET', `${BASE}/campaign`),
          callSereyApi<any>(ctx, 'GET', `${BASE}/campaign/preview`),
        ])
        if (!c.ok) return { error: c.message }
        const campaign = c.data.campaign ?? c.data
        return {
          campaign_status: campaign.status,
          can_start: campaign.can_start === true,
          blockers: campaign.blockers ?? [],
          preview: { subject: p.ok ? p.data.free?.subject ?? campaign.subject : campaign.subject },
        }
      }),
    }),
    show_substack_upload: tool({
      description: 'Show the Substack upload form to the owner. It changes nothing; the owner uploads the file themselves.',
      inputSchema: z.object({}),
      execute: scoped(async (id) => ({ community_id: id })),
    }),
  }
}

export function migrationActionTools(ctx: ToolContext) {
  const communityId = ctx.communityId

  // Runs only after a signed approval; every run is logged once, whatever the outcome.
  const act = <I>(name: Action, run: (id: number, input: I) => Promise<Out>) =>
    async (input: I): Promise<Out> => {
      let output: Out = NO_COMMUNITY
      if (communityId !== undefined) {
        const own = await ownImport(ctx, communityId)
        output = 'row' in own ? await run(communityId, input) : own
      }
      try {
        await logAction(ctx.db, { conversationId: ctx.conversationId, owner: ctx.owner, tool: name, input, output })
      } catch (err) {
        console.error(JSON.stringify({ evt: 'action_log_failed', conversationId: ctx.conversationId, tool: name, error: String(err) }))
      }
      return output
    }

  return {
    cancel_substack_import: tool({
      description: 'Cancel the Substack import. It stops the import and any emails to readers.',
      inputSchema: z.object({}),
      execute: act('cancel_substack_import', async () => {
        const r = await callSereyApi<any>(ctx, 'POST', `${BASE}/cancel`, { body: {} })
        return r.ok ? { cancelled: true } : { error: r.message }
      }),
    }),
    set_substack_billing_paused: tool({
      description: 'Pause or resume Substack billing for imported paid readers, so they are not charged twice.',
      inputSchema: z.object({ paused: z.boolean() }),
      execute: act('set_substack_billing_paused', async (_id, { paused }: { paused: boolean }) => {
        const r = await callSereyApi<any>(ctx, 'POST', `${BASE}/billing-paused`, { body: { paused } })
        return r.ok ? { billing_paused: paused } : { error: r.message }
      }),
    }),
    start_readers_email: tool({
      description: 'Start sending the "we have moved" email to the imported readers. Readers get real emails.',
      inputSchema: z.object({}),
      execute: act('start_readers_email', async () => {
        const c = await callSereyApi<any>(ctx, 'GET', `${BASE}/campaign`)
        if (!c.ok) return { error: c.message }
        const campaign = c.data.campaign ?? c.data
        if (campaign.can_start !== true) return { started: false, blockers: campaign.blockers ?? [] }
        const r = await callSereyApi<any>(ctx, 'POST', `${BASE}/campaign/start`, { body: {} })
        if (r.ok) return { started: true }
        return { started: false, error: r.message }
      }),
    }),
  }
}
