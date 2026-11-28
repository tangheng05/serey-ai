import { Hono } from 'hono'
import type { LanguageModel } from 'ai'
import type { Config } from './config.ts'
import type { Db } from './db/client.ts'
import { health } from './routes/health.ts'

export type AppDeps = {
  config: Config
  db: Db
  model?: (id: string) => LanguageModel
  fetch?: typeof fetch
  now?: () => number
}

export function createApp(_deps: AppDeps): Hono {
  const app = new Hono()
  app.route('/', health)
  return app
}
