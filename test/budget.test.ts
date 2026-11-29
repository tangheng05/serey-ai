import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { MockLanguageModelV4 } from 'ai/test'
import { createApp } from '../src/app.ts'
import { loadConfig } from '../src/config.ts'
import { createDb, type Db } from '../src/db/client.ts'
import { migrate } from '../src/db/migrate.ts'
import { loadConversation } from '../src/db/conversations.ts'
import { addUsage, usedToday } from '../src/db/usage.ts'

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
  SEREY_API_URL: 'http://serey.test',
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  TOOL_APPROVAL_SECRET: 'x'.repeat(32),
  DAILY_TOKEN_BUDGET: '100',
})

const usage = {
  inputTokens: { total: 30, noCache: 30, cacheRead: 0, cacheWrite: undefined },
  outputTokens: { total: 20, text: 20, reasoning: undefined },
}
let calls = 0
const model = new MockLanguageModelV4({
  doStream: async () => {
    calls++
    const chunks = [
      { type: 'text-start', id: 't' },
      { type: 'text-delta', id: 't', delta: 'ok' },
      { type: 'text-end', id: 't' },
      { type: 'finish', finishReason: { unified: 'stop', raw: undefined }, logprobs: undefined, usage },
    ]
    return { stream: new ReadableStream({ start(c) { for (const x of chunks) c.enqueue(x as never); c.close() } }) }
  },
})

const app = createApp({ config, db, fetch: (async () => new Response('{}', { status: 401 })) as unknown as typeof fetch, model: () => model })
const post = (id: string, anon: string) =>
  app.request('/v1/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-service-key': 'svc', 'x-serey-client-ip': anon },
    body: JSON.stringify({ id, message: { id: randomUUID(), role: 'user', parts: [{ type: 'text', text: 'hi' }] }, page: '/home', lang: 'en' }),
  })

test('addUsage accumulates per owner per day', { skip }, async () => {
  const owner = `u-${randomUUID()}`
  assert.equal(await usedToday(db, owner), 0)
  await addUsage(db, owner, 40)
  await addUsage(db, owner, 2)
  assert.equal(await usedToday(db, owner), 42)
  assert.equal(await usedToday(db, `u-${randomUUID()}`), 0)
})

test('over budget streams the limit message, skips the model and saves the conversation', { skip }, async () => {
  const anon = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`
  const id = randomUUID()
  const first = await post(id, anon)
  assert.equal(first.status, 200, await first.clone().text())
  await first.text()
  const [row] = await db`select owner from conversations where id = ${id}`
  const owner = row.owner as string
  assert.equal(await usedToday(db, owner), 50)
  await addUsage(db, owner, 100)
  const before = calls
  const res = await post(id, anon)
  assert.equal(res.status, 200)
  const text = await res.text()
  assert.match(text, /You've reached today's assistant limit\. It resets tomorrow\./)
  assert.equal(calls, before)
  const saved = (await loadConversation(db, id, owner))!
  assert.equal(saved.length, 4)
  assert.equal((saved[3].parts[0] as any).text, "You've reached today's assistant limit. It resets tomorrow.")
})
