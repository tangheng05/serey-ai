import { serve } from '@hono/node-server'
import { createApp } from './app.ts'
import { loadConfig } from './config.ts'
import { createDb } from './db/client.ts'
import { schedulePurge } from './db/conversations.ts'
import { embedderFromEnv } from './knowledge/embedder.ts'
import { scheduleSiteSync } from './knowledge/schedule.ts'
import { checkKnowledge } from './knowledge/store.ts'

const config = loadConfig(process.env)
const db = createDb(config.databaseUrl)
const embedder = embedderFromEnv()

const started = Date.now()
try {
  await embedder.warm()
} catch (err) {
  console.error(JSON.stringify({ evt: 'embedder_failed', model: embedder.model, error: err instanceof Error ? err.message : String(err) }))
  process.exit(1)
}
console.log(JSON.stringify({ evt: 'embedder_ready', model: embedder.model, dims: embedder.dims, ms: Date.now() - started }))
await checkKnowledge(db, embedder.model).catch((err) =>
  console.error(JSON.stringify({ evt: 'knowledge_check_failed', error: err instanceof Error ? err.message : String(err) })),
)
scheduleSiteSync({ db, embedder, config })

const app = createApp({ config, db, embedder })
schedulePurge(db)

serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`serey-ai listening on :${info.port}`)
})
