import { tool } from 'ai'
import { z } from 'zod'
import type { ToolContext } from '../types.ts'
import { callSereyApi } from '../../serey-api/client.ts'

const PATTERN = /^(?!-)[a-z0-9-]{0,53}[a-z0-9]$/

export function validSubdomain(s: string): string | null {
  if (!s) return 'Empty'
  if (s.length > 54) return 'Too long (max 54 characters)'
  if (s.includes('.')) return 'No dots allowed'
  if (/^\d+$/.test(s)) return 'Cannot be only digits'
  if (!PATTERN.test(s)) return 'Use lowercase letters, digits and hyphens, not starting or ending with a hyphen'
  return null
}

export function subdomainTools(ctx: ToolContext) {
  return {
    check_subdomains: tool({
      description: 'Check up to 8 platform name ideas: whether each name is free and each subdomain is valid and free on serey.io. Read-only.',
      inputSchema: z.object({
        names: z.array(z.object({ name: z.string(), subdomain: z.string() })).min(1).max(8),
      }),
      execute: async ({ names }) => {
        type Status = { available: boolean | null; reason?: string }
        const status = new Map<string, Promise<Status>>()
        const nameTaken = new Map<string, Promise<boolean | null>>()
        const check = (sub: string): Promise<Status> => {
          const bad = validSubdomain(sub)
          if (bad) return Promise.resolve({ available: false, reason: bad })
          return callSereyApi<any>(ctx, 'GET', '/dns/check-subdomain', { query: { subdomain: sub }, anonymous: true }).then(
            (r): Status => (r.ok && typeof r.data?.is_exists === 'boolean' ? { available: !r.data.is_exists } : { available: null, reason: 'Could not check' }),
            () => ({ available: null, reason: 'Could not check' }),
          )
        }
        const checkName = (name: string) =>
          callSereyApi<any>(ctx, 'GET', '/community/check-name', { query: { name } }).then(
            (r) => (r.ok && typeof r.data?.is_taken === 'boolean' ? r.data.is_taken : null),
            () => null,
          )
        const items = names.map(({ name, subdomain }) => ({ name: name.trim(), subdomain: subdomain.trim().toLowerCase() }))
        for (const { name, subdomain } of items) {
          if (!status.has(subdomain)) status.set(subdomain, check(subdomain))
          const key = name.toLowerCase()
          if (!nameTaken.has(key)) nameTaken.set(key, checkName(name))
        }
        const suggestions = await Promise.all(
          items.map(async ({ name, subdomain }) => {
            const sub = await status.get(subdomain)!
            const result = { name, subdomain, url: `https://${subdomain}.serey.io`, ...sub }
            // An unchecked name doesn't block; the site still refuses it on Next.
            return (await nameTaken.get(name.toLowerCase())!) ? { ...result, available: false, reason: 'Platform name is taken' } : result
          }),
        )
        return { suggestions }
      },
    }),
  }
}
