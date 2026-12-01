import type { Search } from './chat/prefetch.ts'
import { Hono } from 'hono'
import type { LanguageModel } from 'ai'
import type { Config } from './config.ts'
import type { Db } from './db/client.ts'
import type { Embedder } from './knowledge/embedder.ts'
import type { Pack } from './packs/types.ts'
import { requireServiceKey } from './auth/service-key.ts'
import { describeError } from './chat/describe-error.ts'
import { health } from './routes/health.ts'
import { chatRoute } from './routes/chat.ts'
import { feedbackRoute } from './routes/feedback.ts'

export type AppDeps = {
  config: Config
  db: Db
  embedder?: Embedder
  model?: (id: string) => LanguageModel
  fetch?: typeof fetch
  now?: () => number
  packs?: Pack[]
  search?: Search
}

export function createApp(deps: AppDeps): Hono {
  const app = new Hono()
  app.route('/', health)
  app.use('/v1/*', requireServiceKey(deps.config.serviceKey))
  app.route('/', chatRoute(deps))
  app.route('/', feedbackRoute(deps))
  app.onError((err, c) => {
    console.error(JSON.stringify({ evt: 'unhandled', error: describeError(err) }))
    return c.json({ error: 'internal' }, 500)
  })
  return app
}
