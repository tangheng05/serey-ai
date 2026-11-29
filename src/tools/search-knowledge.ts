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
          "A standalone search query, in the user's language or English, rewritten so it makes sense without the chat history.",
        ),
    }),
    execute: async ({ query }) => {
      if (!ctx.embedder) {
        console.warn(JSON.stringify({ evt: 'search_unavailable', lang: ctx.lang }))
        return []
      }
      const hits = await searchKnowledge({ query, lang: ctx.lang }, { db: ctx.db, embedder: ctx.embedder })
      return hits.map(({ title, source, text }) => ({ title, source, text }))
    },
  })
}
