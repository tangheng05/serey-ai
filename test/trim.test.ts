import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { UIMessage } from 'ai'
import { trimOldToolOutputs } from '../src/chat/trim.ts'

const tool = (output: unknown) => ({ type: 'tool-search_knowledge', toolCallId: 'a', state: 'output-available', input: {}, output }) as never
const msg = (role: 'user' | 'assistant', parts: unknown[], id: string): UIMessage => ({ id, role, parts }) as UIMessage

test('trims big old tool outputs but not the current turn or small ones', () => {
  const big = 'x'.repeat(5000)
  const out = trimOldToolOutputs([
    msg('user', [{ type: 'text', text: 'hi' }], 'u1'),
    msg('assistant', [tool(big), tool('small')], 'a1'),
    msg('user', [{ type: 'text', text: 'again' }], 'u2'),
    msg('assistant', [tool(big)], 'a2'),
  ])
  const old = out[1].parts as unknown as { output: string }[]
  assert.ok(old[0].output.length < 1600 && old[0].output.endsWith('[trimmed]'))
  assert.equal(old[1].output, 'small')
  assert.equal((out[3].parts as unknown as { output: string }[])[0].output, big)
})
