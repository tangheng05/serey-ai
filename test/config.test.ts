import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../src/config.ts'

const full = {
  SERVICE_KEY: 'svc',
  XAI_API_KEY: 'xai',
  SEREY_API_URL: 'http://localhost:3000',
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  TOOL_APPROVAL_SECRET: 'x'.repeat(32),
}

test('loadConfig lists every missing key', () => {
  assert.throws(() => loadConfig({}), (e: Error) => {
    for (const k of ['XAI_API_KEY', 'SERVICE_KEY', 'DATABASE_URL']) assert.match(e.message, new RegExp(k))
    return true
  })
})

test('loadConfig applies defaults', () => {
  const c = loadConfig(full)
  assert.equal(c.defaultModel, 'grok-4.7')
  assert.equal(c.defaultReasoningEffort, 'low')
  assert.equal(c.port, 8080)
  assert.equal(c.sereyApiTokenHeader, 'authorization')
  assert.equal(c.sereyInternalProxySecret, undefined)
})

test('loadConfig rejects a short approval secret and bad effort', () => {
  assert.throws(
    () => loadConfig({ ...full, TOOL_APPROVAL_SECRET: 'short', DEFAULT_REASONING_EFFORT: 'extreme' }),
    /TOOL_APPROVAL_SECRET[\s\S]*DEFAULT_REASONING_EFFORT|DEFAULT_REASONING_EFFORT[\s\S]*TOOL_APPROVAL_SECRET/,
  )
})

test('loadConfig treats empty optional values as unset', () => {
  const c = loadConfig({ ...full, SEREY_INTERNAL_PROXY_SECRET: '', PORT: '' })
  assert.equal(c.sereyInternalProxySecret, undefined)
  assert.equal(c.port, 8080)
})

test('STREAM_SMOOTH_DELAY_MS defaults to 15 and accepts 0', () => {
  assert.equal(loadConfig(full).streamSmoothDelayMs, 15)
  assert.equal(loadConfig({ ...full, STREAM_SMOOTH_DELAY_MS: '0' }).streamSmoothDelayMs, 0)
})
