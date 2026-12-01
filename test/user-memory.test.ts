import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createDb } from '../src/db/client.ts'
import { migrate } from '../src/db/migrate.ts'
import { addNote, forgetNotes, listNotes, replaceNote, type Note } from '../src/db/user-memory.ts'

const url = process.env.TEST_DATABASE_URL
const skip = url ? false : 'TEST_DATABASE_URL not set (docker compose up -d db)'
const db = url ? createDb(url) : undefined!

after(() => db?.end())

const name = () => `u-${randomUUID()}`
const add = async (u: string, n: string) => (await addNote(db, u, n)) as Note

test('add then list returns notes oldest first', { skip }, async () => {
  await migrate(db)
  const u = name()
  const a = await add(u, 'first')
  const b = await add(u, 'second')
  assert.deepEqual(await listNotes(db, u), [a, b])
  assert.deepEqual(a.note, 'first')
})

test("addNote returns 'full' at 20 notes", { skip }, async () => {
  await migrate(db)
  const u = name()
  for (let i = 0; i < 20; i++) assert.notEqual(await addNote(db, u, `n${i}`), 'full')
  assert.equal(await addNote(db, u, 'one more'), 'full')
  assert.equal((await listNotes(db, u)).length, 20)
})

test('parallel adds never exceed 20', { skip }, async () => {
  await migrate(db)
  const u = name()
  for (let i = 0; i < 19; i++) await add(u, `n${i}`)
  const results = await Promise.all([addNote(db, u, 'x'), addNote(db, u, 'y'), addNote(db, u, 'z')])
  assert.equal(results.filter((r) => r === 'full').length, 2)
  assert.equal((await listNotes(db, u)).length, 20)
})

test("replaceNote changes own note, returns null for another user's id", { skip }, async () => {
  await migrate(db)
  const a = name()
  const b = name()
  const n = await add(a, 'call me Dara')
  assert.equal(await replaceNote(db, b, n.id, 'hacked'), null)
  assert.deepEqual(await replaceNote(db, a, n.id, 'call me Sam'), { id: n.id, note: 'call me Sam' })
  assert.deepEqual(await listNotes(db, a), [{ id: n.id, note: 'call me Sam' }])
})

test('forgetNotes deletes only own rows', { skip }, async () => {
  await migrate(db)
  const a = name()
  const b = name()
  const n = await add(a, 'a1')
  await add(a, 'a2')
  await add(b, 'b1')
  assert.equal(await forgetNotes(db, b, { ids: [n.id] }), 0)
  assert.equal((await listNotes(db, a)).length, 2)
  assert.equal(await forgetNotes(db, a, { ids: [n.id] }), 1)
  assert.equal(await forgetNotes(db, a, { all: true }), 1)
  assert.deepEqual(await listNotes(db, a), [])
  assert.equal((await listNotes(db, b)).length, 1)
})
