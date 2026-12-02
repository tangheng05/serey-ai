import { ToolLoopAgent, type ToolSet } from 'ai'
import { createXai } from '@ai-sdk/xai'
import type { AppDeps } from '../app.ts'
import type { Config } from '../config.ts'
import type { Identity } from '../auth/identity.ts'
import type { Lang, Pack, ToolContext } from '../packs/types.ts'
import { searchKnowledgeTool } from '../tools/search-knowledge.ts'
import { memoryTools } from '../tools/memory.ts'
import { listNotes } from '../db/user-memory.ts'
import { withConsentApproval } from '../tools/platform-overview.ts'
import { buildInstructions } from './instructions.ts'
import { platformFor } from './screens.ts'

export type AgentInput = {
  pack: Pack
  identity: Identity
  lang: Lang
  page: string
  section?: string
  communityId?: number
  conversationId: string
  owner: string
}

export const modelId = (pack: Pack, config: Config) => pack.model ?? config.defaultModel

export async function buildAgent(input: AgentInput, deps: AppDeps) {
  const { pack, identity, lang, page, section, communityId, conversationId, owner } = input
  const { config } = deps
  const id = modelId(pack, config)
  const model = deps.model?.(id) ?? createXai({ apiKey: config.xaiApiKey })(id)
  const ctx: ToolContext = {
    identity,
    lang,
    page,
    section,
    communityId,
    conversationId,
    owner,
    config,
    fetch: deps.fetch ?? globalThis.fetch,
    db: deps.db,
    embedder: deps.embedder,
  }

  const [platform, notes] = await Promise.all([
    platformFor(ctx),
    identity.kind === 'user'
      ? listNotes(deps.db, identity.username).catch(() => {
          console.warn(JSON.stringify({ evt: 'memory_unavailable' }))
          return []
        })
      : [],
  ])
  ctx.platformTitle = platform?.title
  const tools: ToolSet = { search_knowledge: searchKnowledgeTool(ctx), ...memoryTools(ctx), ...pack.tools?.(ctx) }

  return new ToolLoopAgent({
    model,
    instructions: buildInstructions(pack, {
      lang,
      page,
      section,
      loggedIn: identity.kind === 'user',
      username: identity.kind === 'user' ? identity.username : undefined,
      platform,
      notes,
    }),
    tools,
    toolApproval: withConsentApproval(pack.toolApproval, ctx),
    experimental_toolApprovalSecret: config.toolApprovalSecret,
    // The chat route logs errors; the SDK default prints raw errors, request bodies included.
    onError: () => {},
    providerOptions: {
      xai: {
        // Shared per pack: the long instructions and tools prefix is the same for every conversation.
        promptCacheKey: `serey-${pack.id}`,
        reasoningEffort: pack.reasoningEffort ?? config.defaultReasoningEffort,
      },
    },
  })
}
