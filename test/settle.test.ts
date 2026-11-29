import { test } from 'node:test'
import assert from 'node:assert/strict'
import { convertToModelMessages, type UIMessage } from 'ai'
import { settleReply } from '../src/chat/settle.ts'

const approval = { id: 'ap1', signature: 'sig' }
const user: UIMessage = { id: 'u', role: 'user', parts: [{ type: 'text', text: 'go' }] }
const reply = (parts: unknown[]): UIMessage[] => [user, { id: 'a', role: 'assistant', parts: parts as UIMessage['parts'] }]
const tool = (extra: Record<string, unknown>) => ({ type: 'tool-delete_thing', toolCallId: 'c1', input: { name: 'x' }, ...extra })

test('approved but unfinished becomes a neutral error, never pending again', async () => {
  const [, last] = settleReply(reply([tool({ state: 'approval-responded', approval: { ...approval, approved: true } })]))
  const part = last.parts[0] as any
  assert.equal(part.state, 'output-error')
  assert.equal(part.errorText, 'Result unknown')
  assert.equal(part.approval.approved, true)
  await convertToModelMessages([...settleReply(reply([part])), user])
})

test('denied but unfinished becomes output-denied', () => {
  const [, last] = settleReply(reply([tool({ state: 'approval-responded', approval: { ...approval, approved: false, reason: 'no' } })]))
  const part = last.parts[0] as any
  assert.equal(part.state, 'output-denied')
  assert.equal(part.approval.approved, false)
})

test('tool calls without a result: complete input is unknown, partial input is dropped, empty reply removed', () => {
  const [, last] = settleReply(reply([tool({ state: 'input-available' }), { type: 'text', text: 'hi' }]))
  assert.equal((last.parts[0] as any).state, 'output-error')
  const streaming = settleReply(reply([{ type: 'step-start' }, tool({ state: 'input-streaming', input: { na: 1 } })]))
  assert.deepEqual(streaming, [user])
})

test('pending approvals and finished parts are left alone', () => {
  const parts = [tool({ state: 'approval-requested', approval }), tool({ state: 'output-available', output: 1, toolCallId: 'c2' })]
  assert.deepEqual(settleReply(reply(parts))[1].parts, parts)
})
