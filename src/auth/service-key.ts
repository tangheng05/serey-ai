import { createHash, timingSafeEqual } from 'node:crypto'
import type { MiddlewareHandler } from 'hono'

const digest = (s: string) => createHash('sha256').update(s).digest()

export function requireServiceKey(key: string): MiddlewareHandler {
  const expected = digest(key)
  return async (c, next) => {
    const given = c.req.header('x-service-key')
    if (!given || !timingSafeEqual(digest(given), expected)) {
      return c.json({ error: 'unauthorized' }, 401)
    }
    await next()
  }
}
