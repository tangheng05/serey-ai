import type { LanguageModelUsage, TextStreamPart, ToolSet } from 'ai'

type Base = { conversationId: string; pack: string; model: string }

// Collects per-reply timing and token counts; logs one JSON line with no message content.
export function replyLog(base: Base, now: () => number) {
  const start = now()
  let firstText: number | undefined
  let steps = 0
  let inputTokens = 0
  let outputTokens = 0
  let cachedInputTokens = 0

  return {
    transform: () =>
      new TransformStream<TextStreamPart<ToolSet>, TextStreamPart<ToolSet>>({
        transform(part, controller) {
          if (firstText === undefined && part.type === 'text-delta') firstText = now()
          controller.enqueue(part)
        },
      }),
    onStepEnd({ usage }: { usage: LanguageModelUsage }) {
      steps++
      inputTokens += usage.inputTokens ?? 0
      outputTokens += usage.outputTokens ?? 0
      cachedInputTokens += usage.inputTokenDetails.cacheReadTokens ?? 0
    },
    tokens: () => inputTokens + outputTokens,
    write() {
      console.log(
        JSON.stringify({
          evt: 'chat_reply',
          ...base,
          msToFirstText: firstText === undefined ? null : firstText - start,
          msTotal: now() - start,
          inputTokens,
          outputTokens,
          cachedInputTokens,
          steps,
        }),
      )
    },
  }
}
