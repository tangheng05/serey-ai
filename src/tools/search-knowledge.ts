import { tool } from 'ai'
import { z } from 'zod'
import type { ToolContext } from '../packs/types.ts'
import { searchKnowledge } from '../knowledge/search.ts'

export function searchKnowledgeTool(ctx: ToolContext) {
  return tool({
    description: "Search Serey's Help Center and docs for answers.",
    inputSchema: z.object({
      query: z
        .string()
        .describe(
          "a standalone search query in English or the user's language, rewritten so it makes sense without the chat history",
        ),
    }),
    execute: async ({ query }) => {
      const hits = await searchKnowledge({ query, lang: ctx.lang }, { config: ctx.config, fetch: ctx.fetch })
      return hits.map(({ title, source, text }) => ({ title, source, text }))
    },
  })
}
