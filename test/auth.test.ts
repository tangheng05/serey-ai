import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Hono } from 'hono'
import { loadConfig } from '../src/config.ts'
import { requireServiceKey } from '../src/auth/service-key.ts'
import { resolveIdentity, SessionExpiredError } from '../src/auth/identity.ts'

const env = {
  SERVICE_KEY: 'svc',
  XAI_API_KEY: 'xai',
  SEREY_API_URL: 'http://serey.test',
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  TOOL_APPROVAL_SECRET: 'x'.repeat(32),
}

const appWithKey = () => {
  const app = new Hono()
  app.use('*', requireServiceKey('secret'))
  app.get('/', (c) => c.text('ok'))
  return app
}

test('service key: missing and wrong keys get 401', async () => {
  const app = appWithKey()
  for (const headers of [{} as Record<string, string>, { 'x-service-key': 'nope' }, { 'x-service-key': 'secret-and-more' }]) {
    const res = await app.request('/', { headers })
    assert.equal(res.status, 401)
    assert.deepEqual(await res.json(), { error: 'unauthorized' })
  }
})

test('service key: right key passes', async () => {
  const res = await appWithKey().request('/', { headers: { 'x-service-key': 'secret' } })
  assert.equal(res.status, 200)
})

type Call = { url: string; init?: RequestInit }

function fakeFetch(opts: { status?: number } = {}) {
  const calls: Call[] = []
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    if (opts.status) return new Response('{}', { status: opts.status })
    const body = url.endsWith('/permission-by-current-user')
      ? { title: 'Success', status: true, message: 'Successfully...', permission: {}, community_owner: { communities: ['c'], community_ids: [42, 7], owned_ids: ['42'] } }
      : { title: 'Success', status: true, message: 'Authentication successful!', account: { name: 'jellyf1ns' } }
    return Response.json(body)
  }) as unknown as typeof fetch
  return { f, calls }
}

test('no jwt is anonymous and never calls serey-api', async () => {
  const { f, calls } = fakeFetch()
  const id = await resolveIdentity({ ip: '1.2.3.4' }, { config: loadConfig(env), fetch: f, now: () => 0 })
  assert.deepEqual(id, { kind: 'anonymous', ip: '1.2.3.4' })
  assert.equal(calls.length, 0)
})

test('jwt resolves to user, sends headers, and caches for 10 minutes', async () => {
  const { f, calls } = fakeFetch()
  let t = 1000
  const deps = { config: loadConfig({ ...env, SEREY_INTERNAL_PROXY_SECRET: 'proxy' }), fetch: f, now: () => t }
  const expected = { kind: 'user', username: 'jellyf1ns', ownedCommunityIds: [42], jwt: 'jwt-a' }
  assert.deepEqual(await resolveIdentity({ jwt: 'jwt-a', ip: 'x' }, deps), expected)
  const first = calls.length
  const h = calls[0].init!.headers as Record<string, string>
  assert.equal(h.authorization, 'Bearer jwt-a')
  assert.equal(h['x-internal-proxy-secret'], 'proxy')

  t += 9 * 60 * 1000
  assert.deepEqual(await resolveIdentity({ jwt: 'jwt-a', ip: 'x' }, deps), expected)
  assert.equal(calls.length, first)

  t += 2 * 60 * 1000
  await resolveIdentity({ jwt: 'jwt-a', ip: 'x' }, deps)
  assert.equal(calls.length, first * 2)
})

test('a platform the cached user does not own triggers a fresh lookup', async () => {
  const { f, calls } = fakeFetch()
  let t = 0
  const deps = { config: loadConfig(env), fetch: f, now: () => t }
  await resolveIdentity({ jwt: 'jwt-new', ip: 'x', communityId: 42 }, deps)
  const first = calls.length
  await resolveIdentity({ jwt: 'jwt-new', ip: 'x', communityId: 99 }, deps)
  assert.equal(calls.length, first, 'not again within a minute')
  t += 61 * 1000
  await resolveIdentity({ jwt: 'jwt-new', ip: 'x', communityId: 42 }, deps)
  assert.equal(calls.length, first, 'owned platform uses the cache')
  await resolveIdentity({ jwt: 'jwt-new', ip: 'x', communityId: 99 }, deps)
  assert.equal(calls.length, first * 2)
})

test('custom token header carries a Bearer jwt', async () => {
  const { f, calls } = fakeFetch()
  const config = loadConfig({ ...env, SEREY_API_TOKEN_HEADER: 'x-api-token' })
  await resolveIdentity({ jwt: 'jwt-b', ip: 'x' }, { config, fetch: f, now: () => 0 })
  assert.equal((calls[0].init!.headers as Record<string, string>)['x-api-token'], 'Bearer jwt-b')
})

test('serey-api 401 rejects with SessionExpiredError and is not cached', async () => {
  const bad = fakeFetch({ status: 401 })
  const deps = { config: loadConfig(env), fetch: bad.f, now: () => 0 }
  await assert.rejects(resolveIdentity({ jwt: 'jwt-c', ip: 'x' }, deps), SessionExpiredError)
  const good = fakeFetch()
  const id = await resolveIdentity({ jwt: 'jwt-c', ip: 'x' }, { ...deps, fetch: good.f })
  assert.equal(id.kind, 'user')
})

test('other serey-api failures throw a plain error', async () => {
  const { f } = fakeFetch({ status: 500 })
  await assert.rejects(
    resolveIdentity({ jwt: 'jwt-d', ip: 'x' }, { config: loadConfig(env), fetch: f, now: () => 0 }),
    (e: Error) => !(e instanceof SessionExpiredError) && /500/.test(e.message),
  )
})

test('hung serey-api rejects once the timeout passes', async () => {
  const f = ((_url: string, init: RequestInit) =>
    new Promise((_res, rej) => init.signal?.addEventListener('abort', () => rej(init.signal!.reason)))) as unknown as typeof fetch
  const start = Date.now()
  await assert.rejects(
    resolveIdentity({ jwt: 'jwt-e', ip: 'x' }, { config: loadConfig(env), fetch: f, now: () => 0, timeoutMs: 50 }),
    (e: Error) => !(e instanceof SessionExpiredError),
  )
  assert.ok(Date.now() - start < 1000)
})
