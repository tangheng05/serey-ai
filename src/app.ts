import { Hono } from 'hono'
import type { LanguageModel } from 'ai'
import type { Config } from './config.ts'
import { health } from './routes/health.ts'

// Placeholder until the postgres client type lands.
export type Db = unknown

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
