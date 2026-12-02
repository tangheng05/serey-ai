import { prefetchHelp, withHelp, type Search } from '../chat/prefetch.ts'
import { searchKnowledge } from '../knowledge/search.ts'
import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import {
  createAgentUIStream,
  createUIMessageStream,
  createUIMessageStreamResponse,
  smoothStream,
  validateUIMessages,
  type UIMessage,
} from 'ai'
import type { AppDeps } from '../app.ts'
import { buildAgent, modelId } from '../agent/build-agent.ts'
import { packs as registeredPacks } from '../packs/index.ts'
import { pickPack } from '../packs/pick.ts'
import { claimTurn, conversationExists, finishTurn, loadConversationState } from '../db/conversations.ts'
import { parseChatRequest } from '../chat/request.ts'
import { trimOldToolOutputs } from '../chat/trim.ts'
import { withDraft } from '../chat/draft.ts'
import { applyApprovals } from '../chat/approvals.ts'
import { rateLimited, resolveOwner } from '../chat/resolve-owner.ts'
import { createRateLimiter } from '../rate-limit.ts'
import { describeError } from '../chat/describe-error.ts'
import { replyLog } from '../chat/reply-log.ts'
import { addUsage, usedToday } from '../db/usage.ts'
import { settleReply } from '../chat/settle.ts'
import type { Lang } from '../packs/types.ts'

const FRIENDLY_ERROR = 'Sorry, something went wrong. Please try again.'
// kh and nl copy is machine-written and needs native review.
const OVER_BUDGET: Record<Lang, string> = {
  en: "You've reached today's assistant limit. It resets tomorrow.",
  kh: 'អ្នកបានប្រើអស់ដែនកំណត់របស់ជំនួយការសម្រាប់ថ្ងៃនេះហើយ។ វានឹងកំណត់ឡើងវិញនៅថ្ងៃស្អែក។',
  nl: 'Je hebt de limiet van de assistent voor vandaag bereikt. Morgen wordt die opnieuw ingesteld.',
}
const HISTORY = 30
const MAX_BODY_BYTES = 64 * 1024
const RUN_TIMEOUT_MS = 120_000
// Outlasts the run timeout, so a crashed run only blocks the conversation briefly.
const TURN_LOCK_MS = RUN_TIMEOUT_MS + 60_000

// Khmer has no spaces between words, so it needs a segmenter; spaces count as segments, hence the shorter delay.
const smooth = (delayMs: number, lang: string) =>
  lang === 'kh'
    ? smoothStream({ delayInMs: Math.max(1, Math.floor(delayMs / 2)), chunking: new Intl.Segmenter('km', { granularity: 'word' }) })
    : smoothStream({ delayInMs: delayMs, chunking: 'word' })

const logError = (evt: string, err: unknown, conversationId?: string) =>
  console.error(JSON.stringify({ evt, conversationId, error: describeError(err) }))

export function chatRoute(deps: AppDeps): Hono {
  const { config, db } = deps
  const now = deps.now ?? Date.now
  const userLimiter = createRateLimiter({ perMinute: 26, perDay: 390, now })
  const anonLimiter = createRateLimiter({ perMinute: 10, perDay: 78, now })
  const search: Search | undefined =
    deps.search ?? (deps.embedder ? (q) => searchKnowledge(q, { db, embedder: deps.embedder! }) : undefined)

  const tooLarge = bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json({ error: 'invalid_request' }, 413) })

  return new Hono().post('/v1/chat', tooLarge, async (c) => {
    const body = parseChatRequest(await c.req.json().catch(() => null))
    if (!body) return c.json({ error: 'invalid_request' }, 400)

    const resolved = await resolveOwner(c, deps, body.communityId)
    if (resolved instanceof Response) return resolved
    const { identity, owner } = resolved

    const taken = (identity.kind === 'user' ? userLimiter : anonLimiter).take(owner)
    if (!taken.ok) return rateLimited(c, taken.retryAfterSec)

    const state = await loadConversationState(db, body.id, owner)
    if (!state && (await conversationExists(db, body.id))) return c.json({ error: 'not_found' }, 404)

    // Settling here also covers a run that crashed before it could save.
    const stored = settleReply(state?.messages ?? [])
    const messages = body.approvals ? applyApprovals(stored, body.approvals) : [...stored, body.message as UIMessage]
    if (!messages) return c.json({ error: 'invalid_approval' }, 400)

    const pack = pickPack(body.page, body.section, identity, body.communityId, deps.packs ?? registeredPacks)

    // Started now so the budget lookup, help search and agent setup overlap.
    const used = usedToday(db, owner)
    const text = body.message?.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join(' ') ?? ''
    const help = search ? prefetchHelp(text, body.lang, search) : Promise.resolve([])
    const agentP = buildAgent(
      { pack, identity, lang: body.lang, page: body.page, section: body.section, communityId: body.communityId, conversationId: body.id, owner },
      deps,
    )
    agentP.catch(() => {})

    if ((await used) >= config.dailyTokenBudget) {
      const reply: UIMessage = { id: randomUUID(), role: 'assistant', parts: [{ type: 'text', text: OVER_BUDGET[body.lang] }] }
      const all = [...settleReply(messages), reply]
      const version = await claimTurn(db, body.id, owner, pack.id, all, state?.version ?? null, TURN_LOCK_MS)
      if (version === null) return c.json({ error: 'conflict' }, 409)
      await finishTurn(db, body.id, owner, pack.id, all, version)
      const stream = createUIMessageStream({
        execute: ({ writer }) => {
          writer.write({ type: 'text-start', id: reply.id })
          writer.write({ type: 'text-delta', id: reply.id, delta: OVER_BUDGET[body.lang] })
          writer.write({ type: 'text-end', id: reply.id })
        },
      })
      return createUIMessageStreamResponse({ stream })
    }

    const agent = await agentP

    let uiMessages: UIMessage[]
    try {
      const forModel = withHelp(withDraft(messages.slice(-(HISTORY + 1)), body.draft), await help)
      uiMessages = trimOldToolOutputs(await validateUIMessages({ messages: forModel, tools: agent.tools }))
    } catch (err) {
      logError('invalid_messages', err, body.id)
      return c.json({ error: 'invalid_messages' }, 400)
    }

    // Claiming the turn before streaming makes each approval (and each message) run at most once.
    const claimed = await claimTurn(db, body.id, owner, pack.id, messages, state?.version ?? null, TURN_LOCK_MS)
    if (claimed === null) return c.json({ error: 'conflict' }, 409)

    const log = replyLog({ conversationId: body.id, pack: pack.id, model: modelId(pack, config) }, now)
    const save = async (all: UIMessage[]) => {
      try {
        const saved = await finishTurn(db, body.id, owner, pack.id, settleReply(all), claimed)
        if (!saved) console.error(JSON.stringify({ evt: 'save_conflict', conversationId: body.id }))
      } catch (err) {
        logError('save_failed', err, body.id)
      }
    }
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
        abortSignal: c.req.raw.signal,
        timeout: { totalMs: RUN_TIMEOUT_MS },
        generateMessageId: randomUUID,
        sendReasoning: false,
        // Smoothing runs first so the timing log sees text as the user does.
        experimental_transform: config.streamSmoothDelayMs > 0 ? [smooth(config.streamSmoothDelayMs, body.lang), log.transform] : log.transform,
        onStepEnd: log.onStepEnd,
        onError,
        onEnd: async (event) => {
          log.write()
          await addUsage(db, owner, log.tokens()).catch((err) => logError('usage_failed', err, body.id))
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
