import { ToolLoopAgent, type ToolSet } from 'ai'
import { createXai } from '@ai-sdk/xai'
import type { AppDeps } from '../app.ts'
import type { Identity } from '../auth/identity.ts'
import type { Lang, Pack, ToolContext } from '../packs/types.ts'
import { searchKnowledgeTool } from '../tools/search-knowledge.ts'
import { buildInstructions } from './instructions.ts'

export type AgentInput = {
  pack: Pack
  identity: Identity
  lang: Lang
  page: string
  communityId?: number
  conversationId: string
}

export function buildAgent(input: AgentInput, deps: AppDeps) {
  const { pack, identity, lang, page, communityId, conversationId } = input
  const { config } = deps
  const id = pack.model ?? config.defaultModel
  const model = deps.model?.(id) ?? createXai({ apiKey: config.xaiApiKey })(id)
  const ctx: ToolContext = { identity, lang, page, communityId, config, fetch: deps.fetch ?? globalThis.fetch }

  const tools: ToolSet = { search_knowledge: searchKnowledgeTool(ctx), ...pack.tools?.(ctx) }

  return new ToolLoopAgent({
    model,
    instructions: buildInstructions(pack, { lang, page, loggedIn: identity.kind === 'user' }),
    tools,
    toolApproval: pack.toolApproval,
    experimental_toolApprovalSecret: config.toolApprovalSecret,
    providerOptions: {
      xai: {
        promptCacheKey: conversationId,
        reasoningEffort: pack.reasoningEffort ?? config.defaultReasoningEffort,
      },
    },
  })
}
