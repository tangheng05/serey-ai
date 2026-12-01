import type { ToolApprovalConfiguration, ToolSet } from 'ai'
import type { Config } from '../config.ts'
import type { Identity } from '../auth/identity.ts'
import type { Db } from '../db/client.ts'
import type { Embedder } from '../knowledge/embedder.ts'

export type Lang = 'en' | 'kh' | 'nl'

export type ToolContext = {
  identity: Identity
  lang: Lang
  page: string
  section?: string
  communityId?: number
  // Title of the active platform, when known.
  platformTitle?: string
  conversationId: string
  owner: string
  config: Config
  fetch: typeof fetch
  db: Db
  // Optional; search_knowledge returns [] without one.
  embedder?: Embedder
}

export type Pack = {
  id: string
  pages: string[]
  // Also matches when the request's section is listed, ahead of any page match.
  sections?: string[]
  access: 'anyone' | 'user' | 'owner'
  greeting: Record<Lang, string>
  chips: { label: Record<Lang, string>; query: Record<Lang, string> }[]
  guide: string
  tools?: (ctx: ToolContext) => ToolSet
  toolApproval?: ToolApprovalConfiguration<ToolSet, unknown>
  model?: string
  reasoningEffort?: 'none' | 'low' | 'medium' | 'high'
}
