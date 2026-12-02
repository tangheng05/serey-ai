import type { UIMessage } from 'ai'

const MAX_OLD_OUTPUT_CHARS = 1500

// Only for the model call: shrinks big tool outputs from before the latest user message.
export function trimOldToolOutputs(messages: UIMessage[]): UIMessage[] {
  const last = messages.findLastIndex((m) => m.role === 'user')
  return messages.map((m, i) => {
    if (i >= last || m.role !== 'assistant') return m
    let changed = false
    const parts = m.parts.map((p) => {
      if (!p.type.startsWith('tool-') && p.type !== 'dynamic-tool') return p
      const part = p as { state?: string; output?: unknown }
      if (part.state !== 'output-available') return p
      const json = JSON.stringify(part.output) ?? ''
      if (json.length <= MAX_OLD_OUTPUT_CHARS) return p
      changed = true
      return { ...p, output: `${json.slice(0, MAX_OLD_OUTPUT_CHARS)} ...[trimmed]` } as typeof p
    })
    return changed ? { ...m, parts } : m
  })
}
