import { test } from 'node:test'
import assert from 'node:assert/strict'
import { callSereyApi } from '../src/serey-api/client.ts'
import { makeCtx, json } from './support/ctx.ts'

test('sends token, proxy secret and query to the right url', async () => {
  const { ctx, calls } = makeCtx(() => json({ a: 1 }))
  const r = await callSereyApi(ctx, 'GET', '/community/x', { query: { community_id: 42, k: 'a b' } })
  assert.deepEqual(r, { ok: true, data: { a: 1 } })
  assert.equal(calls[0].url.toString(), 'https://api.test/api/v2/community/x?community_id=42&k=a+b')
  const h = calls[0].init.headers as Record<string, string>
  assert.equal(h.authorization, 'Bearer JWT')
  assert.equal(h['x-internal-proxy-secret'], 'sec')
})

test('anonymous sends no token but keeps the proxy secret', async () => {
  const { ctx, calls } = makeCtx(() => json({}), { identity: { kind: 'anonymous', ip: '1.1.1.1' } })
  await callSereyApi(ctx, 'GET', '/x')
  const h = calls[0].init.headers as Record<string, string>
  assert.equal(h.authorization, undefined)
  assert.equal(h['x-internal-proxy-secret'], 'sec')
})

test('uses the configured token header and omits an unset secret', async () => {
  const { ctx, calls } = makeCtx(() => json({}))
  ctx.config = { ...ctx.config, sereyApiTokenHeader: 'x-token', sereyInternalProxySecret: undefined }
  await callSereyApi(ctx, 'POST', '/x', { body: { a: 1 } })
  const h = calls[0].init.headers as Record<string, string>
  assert.equal(h['x-token'], 'Bearer JWT')
  assert.equal('x-internal-proxy-secret' in h, false)
  assert.equal(calls[0].init.body, '{"a":1}')
})

test('relays message or error text on failure', async () => {
  const a = makeCtx(() => json({ message: 'Only the owner can do that.' }, 403))
  assert.deepEqual(await callSereyApi(a.ctx, 'GET', '/x'), { ok: false, status: 403, message: 'Only the owner can do that.' })
  const b = makeCtx(() => json({ error: 'Domain taken.' }, 400))
  assert.deepEqual(await callSereyApi(b.ctx, 'GET', '/x'), { ok: false, status: 400, message: 'Domain taken.' })
})

test('falls back to a plain message for non-JSON errors and timeouts', async () => {
  const a = makeCtx(() => new Response('<html>boom</html>', { status: 502 }))
  assert.deepEqual(await callSereyApi(a.ctx, 'GET', '/x'), { ok: false, status: 502, message: 'Serey could not do that right now.' })
  const b = makeCtx(() => { throw new DOMException('timed out', 'TimeoutError') })
  const r = await callSereyApi(b.ctx, 'GET', '/x')
  assert.equal(r.ok, false)
})

test('a 2xx without a JSON object body is an error', async () => {
  for (const body of ['', 'null', '"x"', '<html>']) {
    const { ctx } = makeCtx(() => new Response(body, { status: 200 }))
    assert.deepEqual(await callSereyApi(ctx, 'GET', '/x'), { ok: false, status: 200, message: 'Serey could not do that right now.' })
  }
})

test('a bad base url does not throw', async () => {
  const { ctx } = makeCtx(() => json({}))
  ctx.config = { ...ctx.config, sereyApiUrl: 'not a url' }
  assert.equal((await callSereyApi(ctx, 'GET', '/x')).ok, false)
})
