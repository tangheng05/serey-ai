import { Hono } from 'hono'
import { z } from 'zod'
import type { AppDeps } from '../app.ts'
import { loadConversation } from '../db/conversations.ts'
import { resolveOwner, rateLimited } from '../chat/resolve-owner.ts'
import { createRateLimiter } from '../rate-limit.ts'

const Body = z.object({
  conversationId: z.uuid(),
  messageId: z.string().min(1).max(200),
  rating: z.union([z.literal(1), z.literal(-1)]),
  comment: z.string().max(1000).optional(),
})

export function feedbackRoute(deps: AppDeps): Hono {
  const limiter = createRateLimiter({ perMinute: 30, perDay: 500, now: deps.now ?? Date.now })

  return new Hono().post('/v1/feedback', async (c) => {
    const parsed = Body.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: 'invalid_request' }, 400)

    const resolved = await resolveOwner(c, deps)
    if (resolved instanceof Response) return resolved
    const taken = limiter.take(resolved.owner)
    if (!taken.ok) return rateLimited(c, taken.retryAfterSec)

    const { conversationId, messageId, rating, comment } = parsed.data
    const messages = await loadConversation(deps.db, conversationId, resolved.owner)
    if (!messages?.some((m) => m.id === messageId)) return c.json({ error: 'not_found' }, 404)

    await deps.db`
      insert into feedback (conversation_id, message_id, rating, comment)
      values (${conversationId}, ${messageId}, ${rating}, ${comment ?? null})`
    return c.json({ ok: true }, 201)
  })
}
