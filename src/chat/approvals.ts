import { isToolUIPart, type UIMessage } from 'ai'
import type { ApprovalResponse } from './request.ts'

// Answers every pending approval on the last stored assistant message; null if the responses don't match them exactly.
export function applyApprovals(stored: UIMessage[], responses: ApprovalResponse[]): UIMessage[] | null {
  const last = stored.at(-1)
  if (last?.role !== 'assistant') return null

  const pending = new Set<string>()
  for (const part of last.parts) {
    if (isToolUIPart(part) && part.state === 'approval-requested' && !part.approval.isAutomatic) pending.add(part.approval.id)
  }
  const byId = new Map(responses.map((r) => [r.id, r]))
  if (byId.size !== responses.length || byId.size !== pending.size) return null
  if (![...byId.keys()].every((id) => pending.has(id))) return null

  const parts = last.parts.map((part) => {
    if (!isToolUIPart(part) || part.state !== 'approval-requested') return part
    const response = byId.get(part.approval.id)
    if (!response) return part
    return {
      ...part,
      state: 'approval-responded' as const,
      approval: { ...part.approval, approved: response.approved, reason: response.reason },
    }
  })
  return [...stored.slice(0, -1), { ...last, parts }]
}
