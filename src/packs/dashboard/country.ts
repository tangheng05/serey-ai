import { tool } from 'ai'
import { z } from 'zod'
import type { ToolContext } from '../types.ts'
import { callSereyApi } from '../../serey-api/client.ts'

type Category = { community_category_id: number; category_name: string }

// The form shows TECH & CHAIN as TECHNOLOGY.
const label = (name: string) => (name.toUpperCase() === 'TECH & CHAIN' ? 'TECHNOLOGY' : name)
const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '')

export function countryTools(ctx: ToolContext) {
  return {
    pick_country: tool({
      description:
        'Offer a Pick button that fills Country (English country name) and, if given, Category on the Create Your Platform Country step. Returns the category names to choose from. Read-only.',
      inputSchema: z.object({ country: z.string().min(2).max(60), category: z.string().max(40).optional() }),
      execute: async ({ country, category }) => {
        const r = await callSereyApi<{ categories?: Category[] }>(ctx, 'GET', '/community/categories/', { anonymous: true }).catch(() => null)
        const list = r?.ok && Array.isArray(r.data?.categories) ? r.data.categories : []
        const want = category ? norm(category) : ''
        const hit = want ? list.find((c) => [c.category_name, label(c.category_name)].some((n) => norm(n) === want || norm(n).startsWith(want))) : undefined
        return {
          country: country.trim(),
          category: hit ? { id: hit.community_category_id, name: label(hit.category_name) } : null,
          categories: list.map((c) => label(c.category_name)),
        }
      },
    }),
  }
}
