import { test, mock, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { MockLanguageModelV4 } from 'ai/test'
import { buildAgent } from '../src/agent/build-agent.ts'
import { buildInstructions } from '../src/agent/instructions.ts'
import type { Config } from '../src/config.ts'
import type { Pack } from '../src/packs/types.ts'
import type { AppDeps } from '../src/app.ts'
import type { Db } from '../src/db/client.ts'
import { createFakeEmbedder } from '../src/knowledge/embedder.ts'

const config = {
  xaiApiKey: 'key',
  toolApprovalSecret: 'x'.repeat(32),
  defaultModel: 'grok-4.7',
  defaultReasoningEffort: 'low',
} as Config

const pack = { id: 'test', guide: 'GUIDE TEXT' } as Pack

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
}

function scriptedModel() {
  let n = 0
  return new MockLanguageModelV4({
    doGenerate: async () => {
      n++
      return n === 1
        ? {
            content: [
              {
                type: 'tool-call' as const,
                toolCallId: 'call-1',
                toolName: 'search_knowledge',
                input: JSON.stringify({ query: 'agent test connect domain' }),
              },
            ],
            finishReason: { unified: 'tool-calls' as const, raw: undefined },
            usage,
            warnings: [],
          }
        : {
            content: [{ type: 'text' as const, text: 'Go to settings.' }],
            finishReason: { unified: 'stop' as const, raw: undefined },
            usage,
            warnings: [],
          }
    },
  })
}

function setup(p: Pack = pack) {
  const model = scriptedModel()
  const ids: string[] = []
  const queries: string[] = []
  const db = {
    begin: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn((strings: TemplateStringsArray) => {
        queries.push(strings.join('?'))
        const rows = Promise.resolve([{ title: 'T', source: 'S', text: 'c', score: 1 }])
        return Object.assign(rows, { signal: () => rows })
      }),
  } as unknown as Db
  const deps: AppDeps = {
    config,
    db,
    embedder: createFakeEmbedder(),
    model: (id) => {
      ids.push(id)
      return model
    },
  }
  const agent = buildAgent(
    {
      pack: p,
      identity: { kind: 'anonymous', ip: '1.1.1.1' },
      lang: 'en',
      page: '/home',
      conversationId: 'conv-1',
      owner: 'anon:x',
    },
    deps,
  )
  return { agent, model, ids, queries }
}

beforeEach(() => void mock.method(console, 'log', () => {}))
afterEach(() => mock.restoreAll())

test('instructions: core rules, guide, then a single context line', () => {
  const a = buildInstructions(pack, { lang: 'en', page: '/a', loggedIn: false })
  const b = buildInstructions(pack, { lang: 'en', page: '/b', loggedIn: false })
  assert.match(a, /^You are Serey's assistant/)
  assert.ok(a.indexOf('## Section guide\nGUIDE TEXT') < a.indexOf('Context:'))
  assert.ok(a.endsWith('Context: language=en; page=/a; logged_in=false'))
  const head = (s: string) => s.slice(0, s.lastIndexOf('\n'))
  assert.equal(head(a), head(b))
  assert.notEqual(a, b)
})

test('agent searches then answers, and sends cache key and effort', async () => {
  const { agent, model, queries } = setup()
  const result = await agent.generate({ prompt: 'How do I connect my domain?' })
  assert.equal(result.text, 'Go to settings.')
  assert.ok(queries.some((q) => q.includes('knowledge_chunks')))
  assert.match(JSON.stringify(model.doGenerateCalls[1].prompt), /"source":"S"/)
  assert.equal(model.doGenerateCalls.length, 2)
  for (const call of model.doGenerateCalls) {
    assert.deepEqual(call.providerOptions?.xai, { promptCacheKey: 'conv-1', reasoningEffort: 'low' })
  }
})

test('model id defaults to config and honours pack model and effort', async () => {
  const def = setup()
  assert.deepEqual(def.ids, ['grok-4.7'])
  const custom = setup({ ...pack, model: 'grok-x', reasoningEffort: 'high' })
  assert.deepEqual(custom.ids, ['grok-x'])
  await custom.agent.generate({ prompt: 'hi' })
  assert.equal(custom.model.doGenerateCalls[0].providerOptions?.xai?.reasoningEffort, 'high')
})
