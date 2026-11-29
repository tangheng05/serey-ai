import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/app.ts'
import { loadConfig } from '../src/config.ts'
import type { Db } from '../src/db/client.ts'

test('GET /health returns ok', async () => {
  const config = loadConfig({
    SERVICE_KEY: 'svc',
    XAI_API_KEY: 'xai',
    XAI_COLLECTION_ID: 'col',
    SEREY_API_URL: 'http://localhost:3000',
    DATABASE_URL: 'postgres://u:p@localhost:5432/db',
    TOOL_APPROVAL_SECRET: 'x'.repeat(32),
  })
  const res = await createApp({ config, db: {} as Db }).request('/health')
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), { status: 'ok' })
})

test('unhandled errors return 500 internal and log one line without the message', async () => {
  const log = mock.method(console, 'error', () => {})
  const config = loadConfig({
    SERVICE_KEY: 'svc',
    XAI_API_KEY: 'xai',
    XAI_COLLECTION_ID: 'col',
    SEREY_API_URL: 'http://localhost:3000',
    DATABASE_URL: 'postgres://u:p@localhost:5432/db',
    TOOL_APPROVAL_SECRET: 'x'.repeat(32),
  })
  const db = (() => {
    throw new Error('db exploded')
  }) as unknown as Db
  const res = await createApp({ config, db }).request('/v1/feedback', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-service-key': 'svc' },
    body: JSON.stringify({ conversationId: '00000000-0000-4000-8000-000000000000', messageId: 'm', rating: 1 }),
  })
  assert.equal(res.status, 500)
  assert.deepEqual(await res.json(), { error: 'internal' })
  assert.equal(JSON.parse(log.mock.calls[0].arguments[0] as string).evt, 'unhandled')
  mock.restoreAll()
})
