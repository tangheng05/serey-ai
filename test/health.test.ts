import { test } from 'node:test'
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
