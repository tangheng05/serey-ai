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
  communityId?: number
  config: Config
  fetch: typeof fetch
  db: Db
  // Missing until the app creates one; search then returns [].
  embedder?: Embedder
}

export type Pack = {
  id: string
  pages: string[]
  access: 'anyone' | 'user' | 'owner'
  greeting: Record<Lang, string>
  chips: { label: Record<Lang, string>; query: Record<Lang, string> }[]
  guide: string
  tools?: (ctx: ToolContext) => ToolSet
  toolApproval?: ToolApprovalConfiguration<ToolSet, unknown>
  model?: string
  reasoningEffort?: 'none' | 'low' | 'medium' | 'high'
}
