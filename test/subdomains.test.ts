import { test } from 'node:test'
import assert from 'node:assert/strict'
import { subdomainTools, validSubdomain } from '../src/packs/dashboard/subdomains.ts'
import { makeCtx, json } from './support/ctx.ts'

const opts = { toolCallId: 't', messages: [] } as any
const taken = new Set(['taken'])
const setup = () => {
  const m = makeCtx(({ url }) => {
    if (url.pathname.endsWith('/community/check-name')) return json({ is_taken: url.searchParams.get('name')!.toLowerCase() === 'kkkk' })
    const s = url.searchParams.get('subdomain')!
    if (s === 'broken') return json({ message: 'boom' }, 500)
    return json({ is_exists: taken.has(s) })
  })
  return { ...m, tool: subdomainTools(m.ctx).check_subdomains as any }
}
const run = (t: any, names: { name: string; subdomain: string }[]) => t.execute({ names }, opts)

test('validSubdomain', () => {
  for (const bad of ['', 'a.b', '-ab', 'ab-', '12345', 'a'.repeat(55)]) assert.ok(validSubdomain(bad), bad)
  assert.equal(validSubdomain('my-cafe'), null)
})

test('lowercases, reports taken and free, anonymous', async () => {
  const { tool, calls } = setup()
  const r = await run(tool, [{ name: 'My Cafe', subdomain: 'MyCafe' }, { name: 'T', subdomain: 'taken' }])
  assert.deepEqual(r.suggestions[0], { name: 'My Cafe', subdomain: 'mycafe', url: 'https://mycafe.serey.io', available: true })
  assert.equal(r.suggestions[1].available, false)
  const subCalls = calls.filter((c: any) => c.url.pathname === '/api/v2/dns/check-subdomain')
  assert.equal(subCalls.length, 2)
  for (const c of subCalls) assert.equal(new Headers(c.init.headers).get('authorization'), null)
})

test('invalid skips the API; duplicates checked once', async () => {
  const { tool, calls } = setup()
  const r = await run(tool, [{ name: 'a', subdomain: 'a.b' }, { name: 'b', subdomain: 'Dup' }, { name: 'c', subdomain: 'dup' }])
  assert.equal(r.suggestions[0].available, false)
  assert.ok(r.suggestions[0].reason)
  assert.equal(calls.filter((c: any) => c.url.pathname.endsWith('check-subdomain')).length, 1)
  assert.equal(r.suggestions[2].available, true)
})

test('one failure gives null for that item only', async () => {
  const { tool } = setup()
  const r = await run(tool, [{ name: 'a', subdomain: 'broken' }, { name: 'b', subdomain: 'fine' }])
  assert.equal(r.suggestions[0].available, null)
  assert.equal(r.suggestions[0].reason, 'Could not check')
  assert.equal(r.suggestions[1].available, true)
})

test('schema rejects 9 names', () => {
  const { tool } = setup()
  const nine = Array.from({ length: 9 }, (_, i) => ({ name: 'n', subdomain: `s${i}a` }))
  assert.equal(tool.inputSchema.safeParse({ names: nine }).success, false)
  assert.equal(tool.inputSchema.safeParse({ names: nine.slice(0, 8) }).success, true)
})

test('a taken platform name is not available, whatever the subdomain', async () => {
  const { tool, calls } = setup()
  const r = await run(tool, [{ name: 'KKKK', subdomain: 'kkkk1' }, { name: 'kkkk', subdomain: 'kkkk2' }, { name: 'kkkk News', subdomain: 'kkkk-news' }])
  assert.equal(r.suggestions[0].available, false)
  assert.equal(r.suggestions[0].reason, 'Platform name is taken')
  assert.equal(r.suggestions[1].available, false)
  assert.equal(r.suggestions[2].available, true)
  assert.equal(calls.filter((c: any) => c.url.pathname === '/api/v2/community/check-name').length, 2)
})

test('a failed name check does not block the idea', async () => {
  const m = makeCtx(({ url }) => (url.pathname.endsWith('check-name') ? json({ message: 'nope' }, 404) : json({ is_exists: false })))
  const r = await (subdomainTools(m.ctx).check_subdomains as any).execute({ names: [{ name: 'X', subdomain: 'x1' }] }, opts)
  assert.equal(r.suggestions[0].available, true)
})
