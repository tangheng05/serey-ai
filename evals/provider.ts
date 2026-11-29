import { randomUUID } from 'node:crypto'
import type { LanguageModel } from 'ai'
import { buildAgent } from '../src/agent/build-agent.ts'
import { loadConfig } from '../src/config.ts'
import { support } from '../src/packs/support/pack.ts'
import type { Lang } from '../src/packs/types.ts'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDb } from '../src/db/client.ts'
import { createEmbedder } from '../src/knowledge/embedder.ts'

const shared = (() => {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is required for evals')
  return {
    db: createDb(url),
    embedder: createEmbedder({
      model: process.env.EMBED_MODEL || 'Xenova/bge-m3',
      dtype: process.env.EMBED_DTYPE || 'q8',
      cacheDir: resolve(fileURLToPath(new URL('..', import.meta.url)), process.env.MODEL_CACHE_DIR || '.cache/models'),
    }),
  }
})()

type Options = { model?: (id: string) => LanguageModel }

export async function answer(question: string, lang: Lang, options: Options = {}): Promise<string> {
  const config = loadConfig(process.env)
  const agent = buildAgent(
    { pack: support, identity: { kind: 'anonymous', ip: 'eval' }, lang, page: '/help', conversationId: randomUUID() },
    { config, db: shared.db, embedder: shared.embedder, model: options.model },
  )
  const { text } = await agent.generate({ prompt: question })
  return text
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
      return { output: await answer(prompt, lang) }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  }
}
