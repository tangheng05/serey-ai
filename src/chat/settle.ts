import { isToolUIPart, type UIMessage } from 'ai'

type Part = UIMessage['parts'][number]

const UNKNOWN = 'Result unknown'

// A run that stopped mid-tool may or may not have acted, so it is recorded as unknown and never offered again.
function settlePart(part: Part): Part | null {
  if (!isToolUIPart(part)) return part
  switch (part.state) {
    case 'approval-responded':
      return part.approval.approved
        ? ({ ...part, state: 'output-error', errorText: UNKNOWN, approval: { ...part.approval, approved: true } } as Part)
        : ({ ...part, state: 'output-denied', approval: { ...part.approval, approved: false } } as Part)
    case 'input-available':
      return { ...part, state: 'output-error', errorText: UNKNOWN } as Part
    case 'input-streaming':
      return null
    default:
      return part
  }
}

export function settleReply(messages: UIMessage[]): UIMessage[] {
  const last = messages.at(-1)
  if (last?.role !== 'assistant') return messages
  const parts = last.parts.map(settlePart).filter((p): p is Part => p !== null)
  if (parts.every((p) => p.type === 'step-start')) return messages.slice(0, -1)
  return [...messages.slice(0, -1), { ...last, parts }]
}
