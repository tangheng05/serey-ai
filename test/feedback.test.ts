import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createApp } from '../src/app.ts'
import { loadConfig } from '../src/config.ts'
import { createDb, type Db } from '../src/db/client.ts'
import { migrate } from '../src/db/migrate.ts'
import { saveConversation } from '../src/db/conversations.ts'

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

const sereyApi = (async (input: string, init: RequestInit) => {
  const name = (init.headers as Record<string, string>).authorization.replace('Bearer ', '').split('-')[1]
  return Response.json(
    input.endsWith('/permission-by-current-user') ? { community_owner: { owned_ids: [] } } : { account: { name } },
  )
}) as unknown as typeof fetch

function setup(extra: { now?: () => number } = {}) {
  const app = createApp({ config, db, fetch: sereyApi, ...extra })
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    app.request('/v1/feedback', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-key': 'svc', ...headers },
      body: JSON.stringify(body),
    })
  return { post }
}

async function seed(owner: string) {
  const id = randomUUID()
  const messageId = randomUUID()
  await saveConversation(db, id, owner, 'support', [
    { id: randomUUID(), role: 'user', parts: [{ type: 'text', text: 'hi' }] },
    { id: messageId, role: 'assistant', parts: [{ type: 'text', text: 'hello' }] },
  ])
  return { id, messageId }
}

test('feedback from the owner is stored', { skip }, async () => {
  const { post } = setup()
  const { id, messageId } = await seed('user:alice')
  const res = await post(
    { conversationId: id, messageId, rating: -1, comment: 'wrong' },
    { authorization: 'Bearer ok-alice' },
  )
  assert.equal(res.status, 201)
  assert.deepEqual(await res.json(), { ok: true })
  const [row] = await db`select message_id, rating, comment from feedback where conversation_id = ${id}`
  assert.deepEqual({ ...row }, { message_id: messageId, rating: -1, comment: 'wrong' })
})

test('feedback from another owner or for an unknown message gets 404', { skip }, async () => {
  const { post } = setup()
  const { id, messageId } = await seed('user:alice')
  const bob = { authorization: 'Bearer ok-bob' }
  assert.equal((await post({ conversationId: id, messageId, rating: 1 }, bob)).status, 404)
  const alice = { authorization: 'Bearer ok-alice' }
  assert.equal((await post({ conversationId: id, messageId: 'nope', rating: 1 }, alice)).status, 404)
  assert.equal((await post({ conversationId: randomUUID(), messageId, rating: 1 }, alice)).status, 404)
  const rows = await db`select 1 from feedback where conversation_id = ${id}`
  assert.equal(rows.length, 0)
})

test('invalid feedback bodies get 400', async () => {
  const { post } = setup()
  const base = { conversationId: randomUUID(), messageId: 'm', rating: 1 }
  const cases = [
    { ...base, rating: 5 },
    { ...base, conversationId: 'x' },
    { ...base, comment: 'a'.repeat(1001) },
    { ...base, messageId: undefined },
  ]
  for (const c of cases) assert.equal((await post(c)).status, 400)
})

test('feedback without the service key gets 401', async () => {
  const app = createApp({ config, db, fetch: sereyApi })
  const res = await app.request('/v1/feedback', { method: 'POST', body: '{}' })
  assert.equal(res.status, 401)
})

test('31st feedback in a minute gets 429', { skip }, async () => {
  let t = 9_000_000
  const { post } = setup({ now: () => t })
  const body = { conversationId: randomUUID(), messageId: 'm', rating: 1 }
  const headers = { authorization: 'Bearer ok-carol' }
  for (let i = 0; i < 30; i++) assert.equal((await post(body, headers)).status, 404)
  const limited = await post(body, headers)
  assert.equal(limited.status, 429)
  assert.ok(Number(limited.headers.get('retry-after')) >= 1)
  t += 60_000
  assert.equal((await post(body, headers)).status, 404)
})
