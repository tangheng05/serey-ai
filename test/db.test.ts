import { test, after, mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { UIMessage } from 'ai'
import { createDb, type Db } from '../src/db/client.ts'
import { migrate } from '../src/db/migrate.ts'
import {
  claimTurn,
  finishTurn,
  loadConversation,
  loadConversationState,
  purgeOldConversations,
  saveConversation,
  schedulePurge,
} from '../src/db/conversations.ts'

const url = process.env.TEST_DATABASE_URL
const skip = url ? false : 'TEST_DATABASE_URL not set (docker compose up -d db)'
const db = url ? createDb(url) : undefined!

after(() => db?.end())

const msg = (role: 'user' | 'assistant', text: string): UIMessage => ({
  id: randomUUID(),
  role,
  parts: [{ type: 'text', text }],
})

test('migrate is idempotent and tracked', { skip }, async () => {
  await migrate(db)
  await migrate(db)
  const rows = await db`select name from schema_migrations order by name`
  assert.deepEqual(
    rows.map((r) => r.name),
    ['001_init.sql', '002_conversation_turns.sql', '003_knowledge.sql', '004_assistant_usage.sql', '005_site_knowledge.sql', '006_user_memory.sql', '007_data_consent.sql'],
  )
})

test('save, load, upsert and owner check', { skip }, async () => {
  await migrate(db)
  const id = randomUUID()
  assert.equal(await loadConversation(db, id, 'user:a'), null)

  const first = [msg('user', 'hi')]
  await saveConversation(db, id, 'user:a', 'support', first)
  assert.deepEqual(await loadConversation(db, id, 'user:a'), first)
  assert.equal(await loadConversation(db, id, 'user:b'), null)

  const second = [...first, msg('assistant', 'hello')]
  await saveConversation(db, id, 'user:a', 'domains', second)
  assert.deepEqual(await loadConversation(db, id, 'user:a'), second)
  const [row] = await db`select pack from conversations where id = ${id}`
  assert.equal(row.pack, 'domains')
})

test('save never takes over another owner\'s conversation', { skip }, async () => {
  await migrate(db)
  const id = randomUUID()
  await saveConversation(db, id, 'user:a', 'support', [msg('user', 'mine')])
  await saveConversation(db, id, 'user:b', 'support', [msg('user', 'theirs')])
  const stored = await loadConversation(db, id, 'user:a')
  assert.equal((stored![0].parts[0] as { text: string }).text, 'mine')
})

test('turns: compare-and-swap on version, one turn at a time, stale locks expire', { skip }, async () => {
  await migrate(db)
  const id = randomUUID()
  const first = [msg('user', 'hi')]
  const v0 = await claimTurn(db, id, 'user:a', 'support', first, null, 60_000)
  assert.notEqual(v0, null)
  assert.equal(await claimTurn(db, id, 'user:a', 'support', first, null, 60_000), null)
  assert.equal(await claimTurn(db, id, 'user:a', 'support', first, v0, 60_000), null, 'busy')

  const done = [...first, msg('assistant', 'hello')]
  assert.equal(await finishTurn(db, id, 'user:a', 'support', done, v0!), true)
  assert.equal(await finishTurn(db, id, 'user:a', 'support', done, v0!), false)
  const state = (await loadConversationState(db, id, 'user:a'))!
  assert.deepEqual(state.messages, done)

  const [a, b] = await Promise.all([
    claimTurn(db, id, 'user:a', 'support', done, state.version, 0),
    claimTurn(db, id, 'user:a', 'support', done, state.version, 0),
  ])
  assert.equal([a, b].filter((v) => v === null).length, 1)
  const won = (a ?? b)!
  assert.equal(await claimTurn(db, id, 'user:b', 'support', done, won, 0), null, 'other owner')
  assert.notEqual(await claimTurn(db, id, 'user:a', 'support', done, won, 0), null, 'expired lock')
  assert.equal(await loadConversationState(db, id, 'user:b'), null)
})

test('purge removes conversations older than the cutoff', { skip }, async () => {
  await migrate(db)
  const old = randomUUID()
  const fresh = randomUUID()
  await saveConversation(db, old, 'user:a', 'support', [msg('user', 'old')])
  await saveConversation(db, fresh, 'user:a', 'support', [msg('user', 'new')])
  await db`update conversations set updated_at = now() - interval '91 days' where id = ${old}`

  assert.ok((await purgeOldConversations(db)) >= 1)
  assert.equal(await loadConversation(db, old, 'user:a'), null)
  assert.ok(await loadConversation(db, fresh, 'user:a'))
})

test('purge schedule runs at once, does not hold the process open, and logs failures', async () => {
  const errors = mock.method(console, 'error', () => {})
  const failing = (() => Promise.reject(new Error('db down'))) as unknown as Db
  const timer = schedulePurge(failing)
  await new Promise((r) => setImmediate(r))
  clearInterval(timer)
  errors.mock.restore()
  assert.equal(timer.hasRef(), false)
  assert.equal(errors.mock.callCount(), 1)
  assert.equal(JSON.parse(String(errors.mock.calls[0].arguments[0])).evt, 'purge_failed')
})
