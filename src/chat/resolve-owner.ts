import type { Context } from 'hono'
import type { AppDeps } from '../app.ts'
import { resolveIdentity, SessionExpiredError, type Identity } from '../auth/identity.ts'
import { describeError } from './describe-error.ts'
import { bearerToken, clientIp, ownerOf } from './owner.ts'

export type Resolved = { identity: Identity; owner: string }

export async function resolveOwner(c: Context, deps: AppDeps, communityId?: number): Promise<Resolved | Response> {
  const { config } = deps
  try {
    const jwt = bearerToken(c.req.header('authorization'))
    const identity = await resolveIdentity(
      { jwt, ip: clientIp(c), communityId },
      { config, fetch: deps.fetch ?? globalThis.fetch, now: deps.now ?? Date.now },
    )
    return { identity, owner: ownerOf(identity, config.serviceKey) }
  } catch (err) {
    if (err instanceof SessionExpiredError) return c.json({ error: 'session_expired' }, 401)
    console.error(JSON.stringify({ evt: 'identity_failed', error: describeError(err) }))
    return c.json({ error: 'upstream_unavailable' }, 502)
  }
}

export function rateLimited(c: Context, retryAfterSec: number): Response {
  c.header('Retry-After', String(retryAfterSec))
  return c.json({ error: 'rate_limited', retryAfterSec }, 429)
}
