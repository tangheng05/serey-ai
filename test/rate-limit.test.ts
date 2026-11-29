import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createApp } from '../src/app.ts'
import { loadConfig } from '../src/config.ts'
import { createDb, type Db } from '../src/db/client.ts'
import { createRateLimiter } from '../src/rate-limit.ts'

const config = loadConfig({
  SERVICE_KEY: 'svc',
  XAI_API_KEY: 'xai',
  XAI_COLLECTION_ID: 'col',
  SEREY_API_URL: 'http://serey.test',
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  TOOL_APPROVAL_SECRET: 'x'.repeat(32),
})

test('limiter blocks past the per-minute limit and reopens after a minute', () => {
  let t = 1_000_000
  const l = createRateLimiter({ perMinute: 2, perDay: 100, now: () => t })
  assert.deepEqual(l.take('a'), { ok: true })
  assert.deepEqual(l.take('a'), { ok: true })
  t += 20_000
  assert.deepEqual(l.take('a'), { ok: false, retryAfterSec: 40 })
  assert.deepEqual(l.take('b'), { ok: true })
  t += 40_000
  assert.deepEqual(l.take('a'), { ok: true })
})

test('limiter enforces the daily limit', () => {
  let t = 0
  const l = createRateLimiter({ perMinute: 100, perDay: 3, now: () => t })
  for (let i = 0; i < 3; i++) assert.equal(l.take('a').ok, true)
  t += 3_600_000
  assert.deepEqual(l.take('a'), { ok: false, retryAfterSec: 82_800 })
  t += 82_800_000
  assert.equal(l.take('a').ok, true)
})

test('9th anonymous chat request in a minute gets 429', async () => {
  let t = 5_000_000
  const app = createApp({
    config,
    db: (async () => []) as unknown as Db,
    now: () => t,
    fetch: (async () => new Response('{}', { status: 500 })) as unknown as typeof fetch,
  })
  // Approvals on a new conversation pass the limiter and then end in a quiet 400.
  const post = () =>
    app.request('/v1/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-key': 'svc', 'x-serey-client-ip': '198.51.100.7' },
      body: JSON.stringify({ id: randomUUID(), approvals: [{ id: 'a', approved: true }], page: '/home', lang: 'en' }),
    })
  for (let i = 0; i < 8; i++) assert.equal((await post()).status, 400)
  const limited = await post()
  assert.equal(limited.status, 429)
  const json = (await limited.json()) as { error: string; retryAfterSec: number }
  assert.equal(json.error, 'rate_limited')
  assert.ok(json.retryAfterSec > 0)
  assert.equal(limited.headers.get('retry-after'), String(json.retryAfterSec))
  t += 60_000
  assert.equal((await post()).status, 400)
})

test('rate limit keys on x-serey-client-ip, not x-forwarded-for', async () => {
  const app = createApp({
    config,
    db: (async () => []) as unknown as Db,
    now: () => 5_000_000,
    fetch: (async () => new Response('{}', { status: 500 })) as unknown as typeof fetch,
  })
  const post = (headers: Record<string, string>) =>
    app.request('/v1/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-service-key': 'svc', ...headers },
      body: JSON.stringify({ id: randomUUID(), approvals: [{ id: 'a', approved: true }], page: '/home', lang: 'en' }),
    })
  for (let i = 0; i < 8; i++) assert.equal((await post({ 'x-serey-client-ip': '198.51.100.8', 'x-forwarded-for': `10.0.0.${i}` })).status, 400)
  assert.equal((await post({ 'x-serey-client-ip': '198.51.100.8', 'x-forwarded-for': '10.0.0.99' })).status, 429)
  for (let i = 0; i < 8; i++) assert.equal((await post({ 'x-forwarded-for': `10.1.0.${i}` })).status, 400)
  assert.equal((await post({ 'x-forwarded-for': '10.1.0.99' })).status, 429)
})
