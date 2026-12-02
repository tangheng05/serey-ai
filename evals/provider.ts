import { randomUUID } from 'node:crypto'
import type { LanguageModel } from 'ai'
import { buildAgent } from '../src/agent/build-agent.ts'
import { loadConfig } from '../src/config.ts'
import { packs } from '../src/packs/index.ts'
import type { Identity } from '../src/auth/identity.ts'
import { pickPack } from '../src/packs/pick.ts'
import type { Lang } from '../src/packs/types.ts'
import { createDb } from '../src/db/client.ts'
import { embedderFromEnv } from '../src/knowledge/embedder.ts'
import { searchKnowledge } from '../src/knowledge/search.ts'
import { prefetchHelp, withHelp } from '../src/chat/prefetch.ts'

const shared = (() => {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is required for evals')
  return {
    db: createDb(url),
    embedder: embedderFromEnv(),
  }
})()

type Options = { model?: (id: string) => LanguageModel; signedIn?: boolean; page?: string; section?: string; communityId?: number }

export async function run(question: string, lang: Lang, options: Options = {}): Promise<{ text: string; tools: string[] }> {
  const config = loadConfig(process.env)
  const identity = options.signedIn ? ({ kind: 'user', username: 'eval', ownedCommunityIds: [1], jwt: 'eval' } as Identity) : ({ kind: 'anonymous', ip: 'eval' } as Identity)
  const page = options.page ?? (options.signedIn ? '/' : '/help')
  const communityId = options.communityId ?? (options.signedIn ? 1 : undefined)
  const agent = await buildAgent(
    { pack: pickPack(page, options.section, identity, communityId, packs), identity, lang, section: options.section, page, communityId, conversationId: randomUUID(), owner: 'anon:eval' },
    { config, db: shared.db, embedder: shared.embedder, model: options.model },
  )
  const hits = await prefetchHelp(question, lang, (q) => searchKnowledge(q, { db: shared.db, embedder: shared.embedder }))
  const [withResults] = withHelp([{ id: 'q', role: 'user', parts: [{ type: 'text', text: question }] }], hits)
  const prompt = withResults.parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n\n')
  const { text, steps } = await agent.generate({ prompt })
  return { text, tools: steps.flatMap((s) => s.toolCalls.map((c) => c.toolName)) }
}

export default class SupportProvider {
  id() {
    return 'serey-support-pack'
  }

  async cleanup() {
    await shared.db.end()
  }

  async callApi(prompt: string, context?: { vars?: Record<string, unknown> }) {
    const lang = (context?.vars?.lang as Lang | undefined) ?? 'en'
    try {
      const { text, tools } = await run(prompt, lang, { signedIn: context?.vars?.signedIn === true, page: context?.vars?.page as string | undefined, section: context?.vars?.section as string | undefined, communityId: context?.vars?.communityId as number | undefined })
      return { output: text, metadata: { tools } }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  }
}
