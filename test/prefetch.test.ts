import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import type { UIMessage } from 'ai'
import { prefetchHelp, withHelp, HELP_HEADER } from '../src/chat/prefetch.ts'

const msgs = (): UIMessage[] => [
  { id: '1', role: 'user', parts: [{ type: 'text', text: 'first' }] },
  { id: '2', role: 'assistant', parts: [{ type: 'text', text: 'ok' }] },
  { id: '3', role: 'user', parts: [{ type: 'text', text: 'How do I change my logo?' }] },
]
const hit = (text: string) => ({ title: 'T', source: 'help/x', text, score: 1 })

test('withHelp adds a fenced block to the last user message only and leaves input untouched', () => {
  const input = msgs()
  const before = JSON.stringify(input)
  const out = withHelp(input, [hit('Choose Update Logo.')])
  assert.equal(JSON.stringify(input), before)
  assert.equal(out[0], input[0])
  assert.equal(out[2].parts.length, 2)
  const block = (out[2].parts[1] as { text: string }).text
  assert.ok(block.startsWith(HELP_HEADER))
  assert.match(block, /Choose Update Logo\./)
  assert.ok(!('score' in JSON.parse(block.split('\n').slice(2, -1).join('\n'))[0]))
})

test('withHelp with no hits returns the same array', () => {
  const input = msgs()
  assert.equal(withHelp(input, []), input)
})

test('help text with backticks cannot close its fence', () => {
  const block = (withHelp(msgs(), [hit('a ```` b')])[2].parts[1] as { text: string }).text
  const lines = block.split('\n')
  const fence = lines[1]
  assert.ok(fence.length > 4 && /^`+$/.test(fence))
  assert.equal(lines.at(-1), fence)
})

test('prefetchHelp returns top 4 hits for the text', async () => {
  const seen: unknown[] = []
  const hits = await prefetchHelp('change logo', 'en', async (q) => (seen.push(q), [1, 2, 3, 4, 5, 6].map((n) => hit(String(n)))))
  assert.equal(hits.length, 4)
  assert.deepEqual(seen, [{ query: 'change logo', lang: 'en', limit: 4 }])
})

test('prefetchHelp gives up quietly on failure or after the time limit', async () => {
  mock.method(console, 'warn', () => {})
  assert.deepEqual(await prefetchHelp('x y', 'en', async () => { throw new Error('down') }), [])
  const slow = () => new Promise<never>(() => {})
  const t = Date.now()
  assert.deepEqual(await prefetchHelp('x y', 'en', slow, 50), [])
  assert.ok(Date.now() - t < 1000)
  mock.restoreAll()
})

test('prefetchHelp skips empty text', async () => {
  let called = false
  assert.deepEqual(await prefetchHelp('  ', 'en', async () => ((called = true), [])), [])
  assert.equal(called, false)
})
