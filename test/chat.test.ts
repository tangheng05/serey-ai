import { test, before, after, mock } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { tool, type UIMessage } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { z } from 'zod'
import { createApp, type AppDeps } from '../src/app.ts'
import { loadConfig } from '../src/config.ts'
import { createDb, type Db } from '../src/db/client.ts'
import { migrate } from '../src/db/migrate.ts'
import { loadConversation, saveConversation } from '../src/db/conversations.ts'
import { packs } from '../src/packs/index.ts'
import type { Pack } from '../src/packs/types.ts'

const url = process.env.TEST_DATABASE_URL
const skip = url ? false : 'TEST_DATABASE_URL not set (docker compose up -d db)'
const db: Db = url ? createDb(url) : ({} as Db)

before(async () => {
  if (url) await migrate(db)
})
after(() => (url ? db.end() : undefined))

const config = loadConfig({
  SERVICE_KEY: 'svc',
  XAI_API_KEY: 'xai',
  XAI_COLLECTION_ID: 'col',
  SEREY_API_URL: 'http://serey.test',
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  TOOL_APPROVAL_SECRET: 'x'.repeat(32),
})

const FRIENDLY = 'Sorry, something went wrong. Please try again.'

// Bearer jwt "<tag>-<name>": tag "ok" resolves to user <name>, "expired" → 401, "down" → 500.
const sereyApi = (async (input: string, init: RequestInit) => {
  const auth = (init.headers as Record<string, string>).authorization
  const [tag, name] = auth.replace('Bearer ', '').split('-')
  if (tag === 'expired') return new Response('{}', { status: 401 })
  if (tag === 'down') return new Response('{}', { status: 500 })
  return Response.json(
    input.endsWith('/permission-by-current-user') ? { community_owner: { owned_ids: [] } } : { account: { name } },
  )
}) as unknown as typeof fetch

const usage = {
  inputTokens: { total: 3, noCache: 1, cacheRead: 2, cacheWrite: undefined },
  outputTokens: { total: 10, text: 10, reasoning: undefined },
}

type StreamPart = Record<string, unknown>

const finish = (reason: 'stop' | 'tool-calls'): StreamPart => ({
  type: 'finish',
  finishReason: { unified: reason, raw: undefined },
  logprobs: undefined,
  usage,
})

const textParts = (text: string): StreamPart[] => [
  { type: 'text-start', id: 't1' },
  { type: 'text-delta', id: 't1', delta: text },
  { type: 'text-end', id: 't1' },
  finish('stop'),
]

const toolCallParts = (toolName: string, input: unknown): StreamPart[] => [
  { type: 'tool-call', toolCallId: `call-${randomUUID()}`, toolName, input: JSON.stringify(input) },
  finish('tool-calls'),
]

function scriptedModel(...turns: StreamPart[][]) {
  let n = 0
  return new MockLanguageModelV4({
    doStream: async () => {
      const chunks = turns[Math.min(n++, turns.length - 1)]
      return {
        stream: new ReadableStream({
          start(c) {
            for (const chunk of chunks) c.enqueue(chunk as never)
            c.close()
          },
        }),
      }
    },
  })
}

function setup(model: MockLanguageModelV4, extra: Partial<AppDeps> = {}) {
  const app = createApp({ config, db, fetch: sereyApi, model: () => model, ...extra })
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    app.request('/v1/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-key': 'svc', ...headers },
      body: JSON.stringify(body),
    })
  return { app, post }
}

const userMessage = (text: string) => ({ id: randomUUID(), role: 'user', parts: [{ type: 'text', text }] })
const body = (id: string, text = 'hi', rest: Record<string, unknown> = {}) => ({
  id,
  message: userMessage(text),
  page: '/home',
  lang: 'en',
  ...rest,
})

async function chunks(res: Response): Promise<any[]> {
  const text = await res.text()
  return text
    .split('\n')
    .filter((l) => l.startsWith('data: ') && l !== 'data: [DONE]')
    .map((l) => JSON.parse(l.slice(6)))
}

const streamedText = (cs: any[]) => cs.filter((c) => c.type === 'text-delta').map((c) => c.delta).join('')

test('no service key gets 401', async () => {
  const { app } = setup(scriptedModel(textParts('x')))
  const res = await app.request('/v1/chat', { method: 'POST', body: JSON.stringify(body(randomUUID())) })
  assert.equal(res.status, 401)
})

test('message over 4,000 characters gets 400', async () => {
  const { post } = setup(scriptedModel(textParts('x')))
  const res = await post(body(randomUUID(), 'a'.repeat(4001)))
  assert.equal(res.status, 400)
  const split = { ...userMessage(''), parts: [{ type: 'text', text: 'a'.repeat(2000) }, { type: 'text', text: 'b'.repeat(2001) }] }
  assert.equal((await post({ ...body(randomUUID()), message: split })).status, 400)
})

test('malformed bodies get 400', async () => {
  const { post } = setup(scriptedModel(textParts('x')))
  const id = randomUUID()
  const cases = [
    { ...body(id), message: { ...userMessage('hi'), role: 'assistant' } },
    { ...body(id), message: { ...userMessage('hi'), parts: [{ type: 'file', url: 'https://x/y.png', mediaType: 'image/png' }] } },
    { ...body(id), approvals: [{ id: 'a', approved: true }] },
    { ...body(id), message: undefined },
    { ...body(id), id: 'not-a-uuid' },
    { ...body(id), lang: 'fr' },
    { ...body(id), page: '/'.repeat(301) },
    { ...body(id), communityId: -1 },
  ]
  for (const c of cases) assert.equal((await post(c)).status, 400, JSON.stringify(c).slice(0, 120))
  const bad = await setup(scriptedModel(textParts('x'))).app.request('/v1/chat', {
    method: 'POST',
    headers: { 'x-service-key': 'svc' },
    body: '{',
  })
  assert.equal(bad.status, 400)
  assert.equal((await post({ ...body(id), padding: 'x'.repeat(70_000) })).status, 413)
})

test('expired session gets 401 session_expired, other identity failures 502', async () => {
  const { post } = setup(scriptedModel(textParts('x')))
  const expired = await post(body(randomUUID()), { authorization: 'Bearer expired-x' })
  assert.equal(expired.status, 401)
  assert.deepEqual(await expired.json(), { error: 'session_expired' })
  const down = await post(body(randomUUID()), { authorization: 'Bearer down-x' })
  assert.equal(down.status, 502)
  assert.deepEqual(await down.json(), { error: 'upstream_unavailable' })
})

test('new conversation streams text and is saved with 2 messages', { skip }, async () => {
  const { post } = setup(scriptedModel(textParts('Hello there')))
  const id = randomUUID()
  const res = await post(body(id), { 'x-forwarded-for': '203.0.113.9, 10.0.0.1' })
  assert.equal(res.status, 200)
  assert.equal(streamedText(await chunks(res)), 'Hello there')

  const owner = `anon:${createHash('sha256').update('203.0.113.9svc').digest('hex')}`
  const stored = await loadConversation(db, id, owner)
  assert.equal(stored?.length, 2)
  assert.deepEqual(stored!.map((m) => m.role), ['user', 'assistant'])
  const [row] = await db`select pack from conversations where id = ${id}`
  assert.equal(row.pack, 'support')
})

test('another owner gets 404 for an existing conversation', { skip }, async () => {
  const { post } = setup(scriptedModel(textParts('ok')))
  const id = randomUUID()
  await (await post(body(id), { authorization: 'Bearer ok-alice' })).text()
  assert.ok(await loadConversation(db, id, 'user:alice'))

  assert.equal((await post(body(id), { authorization: 'Bearer ok-bob' })).status, 404)
  assert.equal((await post(body(id))).status, 404)
  assert.equal((await loadConversation(db, id, 'user:alice'))?.length, 2)
})

test('model failure streams the friendly error and keeps the user message', { skip }, async () => {
  const errors = mock.method(console, 'error', () => {})
  const model = new MockLanguageModelV4({
    doStream: async () => {
      throw new Error('upstream exploded: secret internals')
    },
  })
  const { post } = setup(model)
  const id = randomUUID()
  const res = await post(body(id, 'help me'))
  const text = await res.text()
  errors.mock.restore()

  assert.ok(text.includes(FRIENDLY))
  assert.ok(!text.includes('secret internals'))
  assert.ok(errors.mock.calls.some((c) => String(c.arguments[0]).includes('secret internals')))
  const stored = await loadConversation(db, id, `anon:${createHash('sha256').update('unknownsvc').digest('hex')}`)
  assert.equal((stored?.[0].parts[0] as { text: string }).text, 'help me')
})

test('model gets the last 30 stored messages plus the new one; all are saved', { skip }, async () => {
  const model = scriptedModel(textParts('ok'))
  const { post } = setup(model)
  const id = randomUUID()
  const history: UIMessage[] = Array.from({ length: 40 }, (_, i) => ({
    id: `m${i}`,
    role: i % 2 ? 'assistant' : 'user',
    parts: [{ type: 'text', text: `message ${i}` }],
  }))
  await saveConversation(db, id, 'user:carol', 'support', history)

  await (await post(body(id, 'next'), { authorization: 'Bearer ok-carol' })).text()
  const prompt = model.doStreamCalls[0].prompt.filter((m) => m.role !== 'system')
  assert.equal(prompt.length, 31)
  assert.equal((prompt[0].content as { text: string }[])[0].text, 'message 10')
  assert.equal((await loadConversation(db, id, 'user:carol'))?.length, 42)
})

test('one chat_reply log line per reply, without message text or owner', { skip }, async () => {
  const logs = mock.method(console, 'log', () => {})
  let t = 1000
  const { post } = setup(scriptedModel(textParts('logged reply')), { now: () => (t += 5) })
  const id = randomUUID()
  await (await post(body(id, 'private question'), { authorization: 'Bearer ok-dave' })).text()
  logs.mock.restore()

  const lines = logs.mock.calls.map((c) => String(c.arguments[0])).filter((l) => l.includes('chat_reply'))
  assert.equal(lines.length, 1)
  assert.ok(!/private question|logged reply|dave/.test(lines[0]))
  const entry = JSON.parse(lines[0])
  assert.deepEqual(Object.keys(entry).sort(), [
    'cachedInputTokens', 'conversationId', 'evt', 'inputTokens', 'model', 'msToFirstText', 'msTotal', 'outputTokens', 'pack', 'steps',
  ])
  assert.equal(entry.conversationId, id)
  assert.equal(entry.pack, 'support')
  assert.equal(entry.model, 'grok-4.7')
  assert.equal(entry.inputTokens, 3)
  assert.equal(entry.outputTokens, 10)
  assert.equal(entry.cachedInputTokens, 2)
  assert.equal(entry.steps, 1)
  assert.ok(entry.msToFirstText > 0 && entry.msTotal >= entry.msToFirstText)
})

function approvalPack(ran: string[]): Pack {
  return {
    id: 'ops',
    pages: ['/ops'],
    access: 'anyone',
    greeting: { en: '', kh: '', nl: '' },
    chips: [],
    guide: 'Ops guide',
    tools: () => ({
      delete_thing: tool({
        description: 'Delete a thing',
        inputSchema: z.object({ name: z.string() }),
        execute: async ({ name }) => {
          ran.push(name)
          return { deleted: name }
        },
      }),
    }),
    toolApproval: { delete_thing: 'user-approval' },
  }
}

const pendingApproval = (messages: UIMessage[]) =>
  messages.at(-1)!.parts.find((p: any) => p.state === 'approval-requested') as any

async function startApproval(ran: string[], model: MockLanguageModelV4) {
  const { post } = setup(model, { packs: [...packs, approvalPack(ran)] })
  const id = randomUUID()
  const headers = { authorization: 'Bearer ok-erin' }
  await (await post(body(id, 'delete foo', { page: '/ops' }), headers)).text()
  const stored = (await loadConversation(db, id, 'user:erin'))!
  return { post, id, headers, stored }
}

const approve = (id: string, approvals: unknown[]) => ({ id, page: '/ops', lang: 'en', approvals })

test('approval: request stored, forged id rejected, approval runs the tool', { skip }, async () => {
  const ran: string[] = []
  const model = scriptedModel(toolCallParts('delete_thing', { name: 'foo' }), textParts('Deleted.'))
  const { post, id, headers, stored } = await startApproval(ran, model)
  const part = pendingApproval(stored)
  assert.equal(part.type, 'tool-delete_thing')
  assert.ok(part.approval.signature)
  assert.deepEqual(ran, [])

  assert.equal((await post(approve(id, [{ id: 'forged', approved: true }]), headers)).status, 400)
  assert.equal((await post(approve(id, [{ id: part.approval.id, approved: true }]), { authorization: 'Bearer ok-frank' })).status, 404)
  assert.equal((await post({ ...approve(id, [{ id: part.approval.id, approved: true }]), message: userMessage('x') }, headers)).status, 400)
  assert.deepEqual(ran, [])

  const res = await post(approve(id, [{ id: part.approval.id, approved: true }]), headers)
  assert.equal(streamedText(await chunks(res)), 'Deleted.')
  assert.deepEqual(ran, ['foo'])

  const after = (await loadConversation(db, id, 'user:erin'))!
  assert.equal(after.length, 2)
  const done = after[1].parts.find((p: any) => p.type === 'tool-delete_thing') as any
  assert.equal(done.state, 'output-available')
  assert.equal((await post(approve(id, [{ id: part.approval.id, approved: true }]), headers)).status, 400)
})

test('approval: tampered stored input fails the signature and the tool never runs', { skip }, async () => {
  const errors = mock.method(console, 'error', () => {})
  const ran: string[] = []
  const model = scriptedModel(toolCallParts('delete_thing', { name: 'foo' }), textParts('Deleted.'))
  const { post, id, headers, stored } = await startApproval(ran, model)
  const part = pendingApproval(stored)
  part.input = { name: 'everything' }
  await saveConversation(db, id, 'user:erin', 'ops', stored)

  const text = await (await post(approve(id, [{ id: part.approval.id, approved: true }]), headers)).text()
  errors.mock.restore()
  assert.ok(text.includes(FRIENDLY))
  assert.deepEqual(ran, [])
  const logged = errors.mock.calls.map((c) => JSON.parse(String(c.arguments[0])))
  assert.equal(logged.length, 1)
  assert.match(logged[0].error, /InvalidToolApprovalSignatureError/)
  assert.ok(pendingApproval((await loadConversation(db, id, 'user:erin'))!), 'failed approval is pending again')

  const next = await post(body(id, 'never mind', { page: '/ops' }), headers)
  assert.equal(streamedText(await chunks(next)), 'Deleted.')
  assert.deepEqual(ran, [])
})

test('approval: denial answers without running the tool', { skip }, async () => {
  const ran: string[] = []
  const model = scriptedModel(toolCallParts('delete_thing', { name: 'foo' }), textParts('Okay, kept it.'))
  const { post, id, headers, stored } = await startApproval(ran, model)
  const part = pendingApproval(stored)
  const res = await post(approve(id, [{ id: part.approval.id, approved: false, reason: 'no' }]), headers)
  assert.equal(streamedText(await chunks(res)), 'Okay, kept it.')
  assert.deepEqual(ran, [])
})
