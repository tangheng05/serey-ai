import { isToolUIPart, type UIMessage } from 'ai'

type Part = UIMessage['parts'][number]

// After a failed or cancelled run: approvals that never ran go back to pending, tool calls without a result are dropped.
function settlePart(part: Part): Part | null {
  if (!isToolUIPart(part)) return part
  if (part.state === 'approval-responded') {
    const { approved: _a, reason: _r, ...approval } = part.approval
    return { ...part, state: 'approval-requested', approval } as Part
  }
  if (part.state === 'input-streaming' || part.state === 'input-available') return null
  return part
}

export function settleReply(messages: UIMessage[]): UIMessage[] {
  const last = messages.at(-1)
  if (last?.role !== 'assistant') return messages
  const parts = last.parts.map(settlePart).filter((p): p is Part => p !== null)
  if (parts.every((p) => p.type === 'step-start')) return messages.slice(0, -1)
  return [...messages.slice(0, -1), { ...last, parts }]
}
