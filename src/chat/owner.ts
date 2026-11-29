import { createHash } from 'node:crypto'
import type { Context } from 'hono'
import { getConnInfo } from '@hono/node-server/conninfo'
import type { Identity } from '../auth/identity.ts'

// Only the fe proxy (it holds the service key) sets x-serey-client-ip; x-forwarded-for is client-controlled.
export function clientIp(c: Context): string {
  const forwarded = c.req.header('x-serey-client-ip')?.trim()
  if (forwarded) return forwarded
  try {
    return getConnInfo(c).remote.address ?? 'unknown'
  } catch {
    return 'unknown'
  }
}

export function ownerOf(identity: Identity, serviceKey: string): string {
  if (identity.kind === 'user') return `user:${identity.username}`
  return `anon:${createHash('sha256').update(identity.ip + serviceKey).digest('hex')}`
}

export function bearerToken(header: string | undefined): string | undefined {
  const match = header?.match(/^Bearer\s+(.+)$/i)
  return match?.[1].trim() || undefined
}
