import { test, mock, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { searchKnowledge } from '../src/knowledge/search.ts'
import { searchKnowledgeTool } from '../src/tools/search-knowledge.ts'
import type { Config } from '../src/config.ts'
import type { ToolContext } from '../src/packs/types.ts'

const config = { xaiApiKey: 'key' } as Config

afterEach(() => mock.restoreAll())

test('search returns [] and logs until local search lands', async () => {
  const warn = mock.method(console, 'warn', () => {})
  assert.deepEqual(await searchKnowledge({ query: 'secret', lang: 'en' }, { config, fetch }), [])
  const line = warn.mock.calls[0]!.arguments[0] as string
  assert.equal(JSON.parse(line).evt, 'search_unavailable')
  assert.ok(!line.includes('secret'))
})

test('tool returns no results while search is stubbed', async () => {
  mock.method(console, 'warn', () => {})
  const ctx = { config, fetch, lang: 'en', page: '/', identity: {} } as unknown as ToolContext
  const out = await (searchKnowledgeTool(ctx).execute as any)({ query: 'q' }, { toolCallId: '1', messages: [] })
  assert.deepEqual(out, [])
})
