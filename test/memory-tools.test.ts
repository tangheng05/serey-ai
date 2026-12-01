import { test, after, mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { MockLanguageModelV4 } from 'ai/test'
import { createDb } from '../src/db/client.ts'
import { migrate } from '../src/db/migrate.ts'
import { addNote, listNotes } from '../src/db/user-memory.ts'
import { memoryTools } from '../src/tools/memory.ts'
import { buildAgent } from '../src/agent/build-agent.ts'
import type { Config } from '../src/config.ts'
import type { Pack, ToolContext } from '../src/packs/types.ts'
import { makeCtx, json } from './support/ctx.ts'

const url = process.env.TEST_DATABASE_URL
const skip = url ? false : 'TEST_DATABASE_URL not set (docker compose up -d db)'
const db = url ? createDb(url) : undefined!

after(() => db?.end())

const opts = { toolCallId: 't', messages: [] } as any
const run = async (t: any, input: unknown) => t.execute(await t.inputSchema.parse(input), opts)

function setup() {
  const username = `u-${randomUUID()}`
  const { ctx } = makeCtx(() => json({}), {
    identity: { kind: 'user', username, ownedCommunityIds: [], jwt: 'JWT' },
    db,
    conversationId: randomUUID(),
    owner: `user:${username}`,
  } as Partial<ToolContext>)
  return { username, tools: memoryTools(ctx) as any }
}

test('remember saves and returns id', { skip }, async () => {
  await migrate(db)
  const { username, tools } = setup()
  const out = await run(tools.remember, { note: 'Prefers to be called Dara' })
  assert.equal(out.saved, true)
  assert.deepEqual(await listNotes(db, username), [{ id: out.id, note: 'Prefers to be called Dara' }])
})

test('remember refuses contact details', { skip }, async () => {
  await migrate(db)
  const { username, tools } = setup()
  const notes = ['my phone is 012 345 678', 'mail me at a@b.co', 'telegram @dara_kh', 'card 4242 4242 4242 4242', 'លេខ ០១២ ៣៤៥ ៦៧៨', 'កាត ៤២៤២ ៤២៤២ ៤២៤២ ៤២៤២', 'card ４２４２ ４２４２ ４２４２ ４２４２']
  for (const note of notes) {
    const out = await run(tools.remember, { note })
    assert.equal(out.saved, false, note)
    assert.ok(out.reason, note)
  }
  assert.deepEqual(await listNotes(db, username), [])
})

test('remember cleans line breaks and refuses over 200 chars', { skip }, async () => {
  await migrate(db)
  const { username, tools } = setup()
  const out = await run(tools.remember, { note: '  likes\n\n## coffee\u0000 ' })
  assert.equal(out.saved, true)
  assert.deepEqual(await listNotes(db, username), [{ id: out.id, note: 'likes ## coffee' }])
  assert.equal((await run(tools.remember, { note: 'x'.repeat(201) })).saved, false)
  assert.equal((await run(tools.remember, { note: ' \n ' })).saved, false)
})

test('at 20 notes plain remember is refused but replaces works', { skip }, async () => {
  await migrate(db)
  const { username, tools } = setup()
  for (let i = 0; i < 20; i++) await addNote(db, username, `n${i}`)
  const full = await run(tools.remember, { note: 'one more' })
  assert.equal(full.saved, false)
  assert.match(full.reason, /forget|replace/i)
  const [first] = await listNotes(db, username)
  assert.deepEqual(await run(tools.remember, { note: 'call me Sam', replaces: first.id }), { saved: true, id: first.id })
  assert.equal((await listNotes(db, username))[0].note, 'call me Sam')
})

test("forget by ids, by all, and someone else's id returns no such note", { skip }, async () => {
  await migrate(db)
  const a = setup()
  const b = setup()
  const x = await run(a.tools.remember, { note: 'likes tea' })
  await run(a.tools.remember, { note: 'likes cats' })
  assert.deepEqual(await run(b.tools.forget, { ids: [x.id] }), { forgotten: 0, reason: 'no such note' })
  assert.equal((await run(b.tools.remember, { note: 'hijack', replaces: x.id })).saved, false)
  assert.deepEqual(await run(a.tools.forget, { ids: [x.id] }), { forgotten: 1 })
  assert.deepEqual(await run(a.tools.forget, { all: true }), { forgotten: 1 })
  assert.deepEqual(await listNotes(db, a.username), [])
})

test('forget needs exactly one of ids or all', { skip }, async () => {
  const { tools } = setup()
  await assert.rejects(async () => tools.forget.inputSchema.parse({}))
  await assert.rejects(async () => tools.forget.inputSchema.parse({ ids: [1], all: true }))
})

test('action_log has no note text', { skip }, async () => {
  await migrate(db)
  const { username, tools } = setup()
  await run(tools.remember, { note: 'secret-ish favourite colour teal' })
  const [row] = await db`select input, output from action_log where owner = ${'user:' + username} order by id desc limit 1`
  assert.ok(row)
  assert.ok(!JSON.stringify(row).includes('teal'))
})

test('tools exist only for signed-in users', { skip }, async () => {
  mock.method(console, 'warn', () => {})
  const config = { xaiApiKey: 'k', toolApprovalSecret: 'x'.repeat(32), defaultModel: 'grok-4.7', defaultReasoningEffort: 'low' } as Config
  const deps = { config, db, fetch: (async () => json({})) as unknown as typeof fetch, model: () => new MockLanguageModelV4() }
  const base = { pack: { id: 't', guide: 'G' } as Pack, lang: 'en' as const, page: '/home', conversationId: 'c', owner: 'o' }
  const anon = await buildAgent({ ...base, identity: { kind: 'anonymous', ip: '1.1.1.1' } }, deps)
  assert.ok(!('remember' in anon.tools) && !('forget' in anon.tools))
  const user = await buildAgent({ ...base, identity: { kind: 'user', username: 'u', ownedCommunityIds: [], jwt: 'J' } }, deps)
  assert.ok('remember' in user.tools && 'forget' in user.tools)
  mock.restoreAll()
})
