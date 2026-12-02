import { createHash } from 'node:crypto'
import type { Config } from '../config.ts'

export type Identity =
  | { kind: 'anonymous'; ip: string }
  | { kind: 'user'; username: string; ownedCommunityIds: number[]; jwt: string }

export class SessionExpiredError extends Error {
  constructor() {
    super('Session expired')
    this.name = 'SessionExpiredError'
  }
}

type Deps = { config: Config; fetch: typeof fetch; now: () => number; timeoutMs?: number }

const TTL_MS = 10 * 60 * 1000
const RECHECK_MS = 60 * 1000
const MAX_ENTRIES = 5000

const cache = new Map<string, { expires: number; fetched: number; user: Extract<Identity, { kind: 'user' }> }>()

const hash = (s: string) => createHash('sha256').update(s).digest('hex')

async function call(deps: Deps, jwt: string, method: string, path: string): Promise<any> {
  const { config } = deps
  const headers: Record<string, string> = { [config.sereyApiTokenHeader]: `Bearer ${jwt}` }
  if (config.sereyInternalProxySecret) headers['x-internal-proxy-secret'] = config.sereyInternalProxySecret
  const res = await deps.fetch(`${config.sereyApiUrl}${path}`, { method, headers, signal: AbortSignal.timeout(deps.timeoutMs ?? 5000) })
  if (res.status === 401) throw new SessionExpiredError()
  if (!res.ok) throw new Error(`serey-api ${path} failed with ${res.status}`)
  return res.json()
}

export async function resolveIdentity(req: { jwt?: string; ip: string; communityId?: number }, deps: Deps): Promise<Identity> {
  const { jwt } = req
  if (!jwt) return { kind: 'anonymous', ip: req.ip }

  const key = hash(jwt)
  const hit = cache.get(key)
  // A platform the cache doesn't know may have just been created: look again, at most once a minute.
  const stale =
    req.communityId !== undefined && hit && !hit.user.ownedCommunityIds.includes(req.communityId) && deps.now() - hit.fetched > RECHECK_MS
  if (hit && hit.expires > deps.now() && !stale) return hit.user
  cache.delete(key)

  const [permissions, auth] = await Promise.all([
    call(deps, jwt, 'GET', '/api/v2/user-permission/permission-by-current-user'),
    call(deps, jwt, 'POST', '/api/v2/auth/authenticated'),
  ])
  const username = auth?.account?.name
  if (typeof username !== 'string' || !username) throw new Error('serey-api returned no username')
  const owned: unknown[] = permissions?.community_owner?.owned_ids ?? []
  const user = { kind: 'user' as const, username, ownedCommunityIds: owned.map(Number), jwt }

  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value!)
  cache.set(key, { expires: deps.now() + TTL_MS, fetched: deps.now(), user })
  return user
}
