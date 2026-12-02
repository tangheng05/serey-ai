import { tool } from 'ai'
import { z } from 'zod'
import type { ToolContext } from '../../types.ts'
import { callSereyApi } from '../../../serey-api/client.ts'
import * as dns from 'node:dns/promises'
import { diagnoseDomain, type DiagnoseDeps } from '../diagnose.ts'
import { underCambodia } from '../../../tools/plan-catalog.ts'

export const NO_COMMUNITY = { error: 'Open the dashboard for one of your platforms first.' }

type Order = { community_id?: number | string; id: number | string; domain: string; status: string; price_usd?: number; payment_method?: string; auto_renew?: boolean; last_error?: string | null }

// KHQR is only offered to platforms in Cambodia (or under it); everyone gets card and stablecoin.
export async function paymentMethods(ctx: ToolContext) {
  const khqr = await underCambodia(ctx).catch(() => false)
  return [...(khqr ? ['KHQR'] : []), 'Card (Stripe)', 'Stablecoin']
}

export async function fetchOrders(ctx: ToolContext, communityId: number) {
  const r = await callSereyApi<{ orders: Order[] }>(ctx, 'GET', '/community/domain/orders')
  if (!r.ok) return r
  const orders = (r.data.orders ?? []).filter((o) => String(o.community_id) === String(communityId))
  return { ok: true as const, data: { orders } }
}

export function domainReadTools(ctx: ToolContext, deps: DiagnoseDeps = { resolver: dns }) {
  const communityId = ctx.communityId
  const scoped = <I, O>(run: (id: number, input: I) => Promise<O>) =>
    async (input: I) => (communityId === undefined ? NO_COMMUNITY : run(communityId, input))

  return {
    check_domain_eligibility: tool({
      description: 'Check whether this platform can connect a custom domain, and whether one is already connected.',
      inputSchema: z.object({}),
      execute: scoped(async (id) => {
        const r = await callSereyApi<any>(ctx, 'GET', '/community/custom-domain/eligibility', { query: { community_id: id } })
        if (!r.ok) return { error: r.message }
        const { eligible, reason, connected, domain } = r.data
        return { eligible, reason, connected, domain }
      }),
    }),
    suggest_domains: tool({
      description: 'Suggest domain names to buy for a keyword, with availability and yearly price in USD.',
      inputSchema: z.object({ keyword: z.string().describe('A name or word to base suggestions on.') }),
      execute: scoped(async (id, { keyword }: { keyword: string }) => {
        const [r, payment_methods] = await Promise.all([
          callSereyApi<any>(ctx, 'GET', '/community/domain/suggestions', { query: { community_id: id, keyword } }),
          paymentMethods(ctx),
        ])
        if (!r.ok) return { error: r.message }
        return {
          payment_methods,
          keyword: r.data.keyword,
          suggestions: (r.data.suggestions ?? []).map((s: any) => ({
            domain: s.domain,
            available: s.available,
            price_per_year_usd: s.price_per_year_usd,
          })),
        }
      }),
    }),
    check_domain: tool({
      description: 'Check one exact domain for availability and price for a number of years.',
      inputSchema: z.object({ domain: z.string(), years: z.number().int().min(1).max(10).default(1) }),
      execute: scoped(async (id, { domain, years }: { domain: string; years: number }) => {
        const [r, payment_methods] = await Promise.all([
          callSereyApi<any>(ctx, 'GET', '/community/domain/search', { query: { community_id: id, domain, years } }),
          paymentMethods(ctx),
        ])
        if (!r.ok) return { error: r.message }
        const d = r.data
        return {
          payment_methods,
          domain: d.domain,
          available: d.available,
          years: d.years,
          price_usd: d.price_usd,
          price_per_year_usd: d.price_per_year_usd,
          prices_by_year: d.prices_by_year,
        }
      }),
    }),
    list_my_domains: tool({
      description: "List this platform's domains and the user's domain orders.",
      inputSchema: z.object({}),
      execute: scoped(async (id) => {
        const [domains, orders] = await Promise.all([
          callSereyApi<any>(ctx, 'GET', '/community/custom-domains', { query: { community_id: id } }),
          fetchOrders(ctx, id),
        ])
        if (!domains.ok) return { error: domains.message }
        if (!orders.ok) return { error: orders.message }
        return {
          domains: (domains.data.domains ?? []).map((d: any) => ({
            domain: d.domain,
            is_primary: d.is_primary,
            phase: d.phase,
            source: d.source,
          })),
          orders: (orders.data.orders ?? []).map((o) => ({
            order_id: o.id,
            domain: o.domain,
            status: o.status,
            auto_renew: o.auto_renew,
            payment_method: o.payment_method,
          })),
        }
      }),
    }),
    diagnose_custom_domain: tool({
      description: "Check a connected custom domain's DNS live and say which records are missing or wrong, with the exact fix.",
      inputSchema: z.object({ domain: z.string() }),
      execute: scoped(async (id, { domain }: { domain: string }) => {
        const r = await callSereyApi<any>(ctx, 'GET', '/community/custom-domains', { query: { community_id: id } })
        if (!r.ok) return { error: r.message }
        const wanted = domain.trim().toLowerCase().replace(/\.$/, '')
        const d = (r.data.domains ?? []).find((x: any) => String(x.domain).toLowerCase() === wanted)
        if (!d) return { error: 'That domain is not connected to this platform.' }
        return diagnoseDomain(deps, d)
      }),
    }),
    get_domain_order: tool({
      description: 'Look up one domain order by its id.',
      inputSchema: z.object({ order_id: z.union([z.number(), z.string()]) }),
      execute: scoped(async (id, { order_id }: { order_id: number | string }) => {
        const r = await fetchOrders(ctx, id)
        if (!r.ok) return { error: r.message }
        const o = (r.data.orders ?? []).find((x) => String(x.id) === String(order_id))
        if (!o) return { error: 'Order not found.' }
        return { order_id: o.id, domain: o.domain, status: o.status, last_error: o.last_error ?? null }
      }),
    }),
  }
}
