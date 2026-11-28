import { test, after, mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { UIMessage } from 'ai'
import { createDb, type Db } from '../src/db/client.ts'
import { migrate } from '../src/db/migrate.ts'
import { loadConversation, saveConversation, purgeOldConversations, schedulePurge } from '../src/db/conversations.ts'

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
    ['001_init.sql'],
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
