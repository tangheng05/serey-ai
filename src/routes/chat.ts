import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import {
  createAgentUIStream,
  createUIMessageStream,
  createUIMessageStreamResponse,
  validateUIMessages,
  type UIMessage,
} from 'ai'
import type { AppDeps } from '../app.ts'
import { resolveIdentity, SessionExpiredError, type Identity } from '../auth/identity.ts'
import { buildAgent, modelId } from '../agent/build-agent.ts'
import { packs as registeredPacks } from '../packs/index.ts'
import { pickPack } from '../packs/pick.ts'
import { conversationExists, loadConversation, saveConversation } from '../db/conversations.ts'
import { parseChatRequest } from '../chat/request.ts'
import { applyApprovals } from '../chat/approvals.ts'
import { bearerToken, clientIp, ownerOf } from '../chat/owner.ts'
import { replyLog } from '../chat/reply-log.ts'
import { settleReply } from '../chat/settle.ts'

const FRIENDLY_ERROR = 'Sorry, something went wrong. Please try again.'
const HISTORY = 30
const MAX_BODY_BYTES = 64 * 1024

const logError = (evt: string, err: unknown, conversationId?: string) =>
  console.error(JSON.stringify({ evt, conversationId, error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) }))

export function chatRoute(deps: AppDeps): Hono {
  const { config, db } = deps
  const now = deps.now ?? Date.now
  const fetch = deps.fetch ?? globalThis.fetch

  const tooLarge = bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json({ error: 'invalid_request' }, 413) })

  return new Hono().post('/v1/chat', tooLarge, async (c) => {
    const body = parseChatRequest(await c.req.json().catch(() => null))
    if (!body) return c.json({ error: 'invalid_request' }, 400)

    let identity: Identity
    try {
      const jwt = bearerToken(c.req.header('authorization'))
      identity = await resolveIdentity({ jwt, ip: clientIp(c) }, { config, fetch, now })
    } catch (err) {
      if (err instanceof SessionExpiredError) return c.json({ error: 'session_expired' }, 401)
      logError('identity_failed', err)
      return c.json({ error: 'upstream_unavailable' }, 502)
    }

    const owner = ownerOf(identity, config.serviceKey)
    const stored = await loadConversation(db, body.id, owner)
    if (!stored && (await conversationExists(db, body.id))) return c.json({ error: 'not_found' }, 404)

    const messages = body.approvals
      ? applyApprovals(stored ?? [], body.approvals)
      : [...(stored ?? []), body.message as UIMessage]
    if (!messages) return c.json({ error: 'invalid_approval' }, 400)

    const pack = pickPack(body.page, identity, body.communityId, deps.packs ?? registeredPacks)
    const agent = buildAgent(
      { pack, identity, lang: body.lang, page: body.page, communityId: body.communityId, conversationId: body.id },
      deps,
    )

    let uiMessages: UIMessage[]
    try {
      uiMessages = await validateUIMessages({ messages: messages.slice(-(HISTORY + 1)), tools: agent.tools })
    } catch (err) {
      logError('invalid_messages', err, body.id)
      return c.json({ error: 'invalid_messages' }, 400)
    }

    const log = replyLog({ conversationId: body.id, pack: pack.id, model: modelId(pack, config) }, now)
    const save = (all: UIMessage[]) =>
      saveConversation(db, body.id, owner, pack.id, settleReply(all)).catch((err) => logError('save_failed', err, body.id))
    const onError = (err: unknown) => {
      // The SDK calls onError again with the error part it streamed; that one is ours.
      if (!(err instanceof Error && err.message === FRIENDLY_ERROR)) logError('chat_failed', err, body.id)
      return FRIENDLY_ERROR
    }

    try {
      const stream = await createAgentUIStream({
        agent,
        uiMessages,
        originalMessages: messages,
        generateMessageId: randomUUID,
        experimental_transform: log.transform,
        onStepEnd: log.onStepEnd,
        onError,
        onEnd: async (event) => {
          log.write()
          await save(event.messages)
        },
      })
      return createUIMessageStreamResponse({ stream })
    } catch (err) {
      await save(messages)
      const stream = createUIMessageStream({
        execute: () => {
          throw err
        },
        onError,
      })
      return createUIMessageStreamResponse({ stream })
    }
  })
}
