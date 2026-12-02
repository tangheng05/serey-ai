import { tool } from 'ai'
import { z } from 'zod'
import type { ToolContext } from '../../types.ts'
import { callSereyApi } from '../../../serey-api/client.ts'
import { logAction } from '../../../db/action-log.ts'
import { expectedRecords } from '../diagnose.ts'
import { fetchOrders, NO_COMMUNITY } from './read.ts'
import { underCambodia } from '../../../tools/plan-catalog.ts'

export const DOMAIN_ACTIONS = [
  'create_domain_order',
  'cancel_domain_order',
  'renew_domain',
  'set_domain_auto_renew',
  'connect_custom_domain',
  'disconnect_custom_domain',
  'set_primary_domain',
  'add_dns_record',
  'update_dns_record',
  'delete_dns_record',
  'set_nameservers',
] as const

export const domainActionApproval = Object.fromEntries(DOMAIN_ACTIONS.map((name) => [name, 'user-approval' as const]))

type Action = (typeof DOMAIN_ACTIONS)[number]
type Out = Record<string, unknown>

const orderId = z.number().int().positive()
const domain = z.string().min(1).transform((d) => d.trim().toLowerCase().replace(/\.$/, ''))
const years = z.number().int().min(1).max(10)
const paymentMethod = z.enum(['KHQR', 'STRIPE', 'CRYPTO'])
const recordType = z.enum(['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS'])
const ttl = z.number().int().min(300).optional()
const priority = z.number().int().min(0).optional()

const fail = (r: { message: string }) => ({ error: r.message })
const NO_KHQR = { error: 'KHQR is only available for platforms in Cambodia. Pay by card (Stripe) or stablecoin.' }

export function domainActionTools(ctx: ToolContext) {
  const communityId = ctx.communityId

  // Runs only after a signed approval; every run is logged once, whatever the outcome.
  const act = <I>(name: Action, run: (id: number, input: I) => Promise<Out>) =>
    async (input: I): Promise<Out> => {
      const output = communityId === undefined ? NO_COMMUNITY : await run(communityId, input)
      try {
        await logAction(ctx.db, { conversationId: ctx.conversationId, owner: ctx.owner, tool: name, input, output })
      } catch (err) {
        console.error(JSON.stringify({ evt: 'action_log_failed', conversationId: ctx.conversationId, tool: name, error: String(err) }))
      }
      return output
    }

  // Order ids come from the model, so the order must belong to the active platform.
  const ownOrder = async (id: number, order: number): Promise<Out | null> => {
    const r = await fetchOrders(ctx, id)
    if (!r.ok) return fail(r)
    return r.data.orders.some((o) => String(o.id) === String(order)) ? null : { error: 'That order is not on this platform.' }
  }

  const post = <T>(method: 'POST' | 'PUT' | 'DELETE', path: string, body: unknown) =>
    callSereyApi<T>(ctx, method, `/community${path}`, { body })

  return {
    create_domain_order: tool({
      description:
        'Create an order to buy a domain for this platform. It does not charge; the owner pays afterwards with the pay button. payment_method CRYPTO is the stablecoin option. auto_renew needs payment_method STRIPE.',
      inputSchema: z
        .object({ domain, years, payment_method: paymentMethod, auto_renew: z.boolean().default(false) })
        .refine((i) => !i.auto_renew || i.payment_method === 'STRIPE', { message: 'auto_renew only works with STRIPE', path: ['auto_renew'] }),
      execute: act('create_domain_order', async (id, i: { domain: string; years: number; payment_method: string; auto_renew: boolean }) => {
        if (i.payment_method === 'KHQR' && !(await underCambodia(ctx).catch(() => false))) return NO_KHQR
        const r = await post<any>('POST', '/domain/order', { ...i, community_id: id })
        if (!r.ok) return fail(r)
        const d = r.data
        return { order_id: d.order_id, domain: d.domain, price_usd: d.price_usd, years: d.years, payment_method: i.payment_method, auto_renew: d.auto_renew }
      }),
    }),
    cancel_domain_order: tool({
      description: 'Cancel an unpaid domain order.',
      inputSchema: z.object({ order_id: orderId }),
      execute: act('cancel_domain_order', async (id, { order_id }: { order_id: number }) => {
        const bad = await ownOrder(id, order_id)
        if (bad) return bad
        const r = await post<any>('POST', '/domain/order/cancel', { order_id })
        return r.ok ? { order_id, cancelled: true } : fail(r)
      }),
    }),
    renew_domain: tool({
      description: 'Create a renewal order for a purchased domain. It does not charge; the owner pays afterwards with the pay button.',
      inputSchema: z.object({ order_id: orderId, years, payment_method: paymentMethod }),
      execute: act('renew_domain', async (id, i: { order_id: number; years: number; payment_method: string }) => {
        if (i.payment_method === 'KHQR' && !(await underCambodia(ctx).catch(() => false))) return NO_KHQR
        const bad = await ownOrder(id, i.order_id)
        if (bad) return bad
        const r = await post<any>('POST', '/domain/renew', i)
        if (!r.ok) return fail(r)
        const d = r.data
        return { order_id: d.order_id, domain: d.domain, price_usd: d.price_usd, years: d.years, payment_method: i.payment_method }
      }),
    }),
    set_domain_auto_renew: tool({
      description: 'Turn on auto-renew for a purchased domain. Needs a saved Stripe card.',
      inputSchema: z.object({ order_id: orderId, enabled: z.literal(true) }),
      execute: act('set_domain_auto_renew', async (id, i: { order_id: number; enabled: true }) => {
        const bad = await ownOrder(id, i.order_id)
        if (bad) return bad
        const r = await post<any>('POST', '/domain/auto-renew', i)
        return r.ok ? { order_id: r.data.order_id, auto_renew: r.data.auto_renew } : fail(r)
      }),
    }),
    connect_custom_domain: tool({
      description: 'Connect a domain the owner already has elsewhere to this platform. Returns the DNS records to add at their registrar.',
      inputSchema: z.object({ domain }),
      execute: act('connect_custom_domain', async (id, { domain }: { domain: string }) => {
        const r = await post<any>('POST', '/custom-domain', { community_id: id, domain })
        if (!r.ok) return fail(r)
        const records = expectedRecords(r.data).map((e) => ({ type: e.type, host: e.host, value: e.expected, verified: false }))
        return { domain: r.data.domain, phase: r.data.phase, records }
      }),
    }),
    disconnect_custom_domain: tool({
      description: 'Disconnect a custom domain from this platform.',
      inputSchema: z.object({ domain }),
      execute: act('disconnect_custom_domain', async (id, { domain }: { domain: string }) => {
        const r = await post<any>('DELETE', '/custom-domain', { community_id: id, domain })
        return r.ok ? { domain, disconnected: true } : fail(r)
      }),
    }),
    set_primary_domain: tool({
      description: "Make a connected domain this platform's primary address.",
      inputSchema: z.object({ domain }),
      execute: act('set_primary_domain', async (id, { domain }: { domain: string }) => {
        const r = await post<any>('POST', '/custom-domain/primary', { community_id: id, domain })
        return r.ok ? { domain, is_primary: true } : fail(r)
      }),
    }),
    add_dns_record: tool({
      description: 'Add a DNS record to a domain bought through Serey.',
      inputSchema: z.object({ order_id: orderId, type: recordType, host: z.string().min(1), value: z.string().min(1), ttl, priority }),
      execute: act('add_dns_record', async (id, i: { order_id: number; type: string; host: string; value: string; ttl?: number; priority?: number }) => {
        const bad = await ownOrder(id, i.order_id)
        if (bad) return bad
        const r = await post<any>('POST', '/domain/dns', i)
        return r.ok ? { added: { type: i.type, host: i.host, value: i.value } } : fail(r)
      }),
    }),
    update_dns_record: tool({
      description: 'Change the value of a DNS record on a domain bought through Serey.',
      inputSchema: z.object({
        order_id: orderId,
        type: recordType,
        host: z.string().min(1),
        current_value: z.string().min(1),
        new_value: z.string().min(1),
        ttl,
        priority,
      }),
      execute: act(
        'update_dns_record',
        async (id, i: { order_id: number; type: string; host: string; current_value: string; new_value: string; ttl?: number; priority?: number }) => {
          const bad = await ownOrder(id, i.order_id)
          if (bad) return bad
          const r = await post<any>('PUT', '/domain/dns', i)
          return r.ok ? { updated: { type: i.type, host: i.host, value: i.new_value } } : fail(r)
        },
      ),
    }),
    delete_dns_record: tool({
      description: 'Delete a DNS record from a domain bought through Serey.',
      inputSchema: z.object({ order_id: orderId, type: recordType, host: z.string().min(1), value: z.string().min(1) }),
      execute: act('delete_dns_record', async (id, i: { order_id: number; type: string; host: string; value: string }) => {
        const bad = await ownOrder(id, i.order_id)
        if (bad) return bad
        const r = await post<any>('DELETE', '/domain/dns', i)
        return r.ok ? { deleted: { type: i.type, host: i.host, value: i.value } } : fail(r)
      }),
    }),
    set_nameservers: tool({
      description: "Point a domain bought through Serey at other nameservers. Serey's DNS records stop applying afterwards.",
      inputSchema: z.object({ order_id: orderId, nameservers: z.array(z.string().min(1)).min(2).max(4) }),
      execute: act('set_nameservers', async (id, i: { order_id: number; nameservers: string[] }) => {
        const bad = await ownOrder(id, i.order_id)
        if (bad) return bad
        const r = await post<any>('POST', '/domain/nameservers', i)
        if (!r.ok) return fail(r)
        return { message: r.data.message, nameservers: r.data.nameservers, warning: r.data.warning }
      }),
    }),
  }
}
