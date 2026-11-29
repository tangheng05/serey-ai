import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { createApp } from './app.ts'
import { loadConfig } from './config.ts'
import { createDb } from './db/client.ts'
import { schedulePurge } from './db/conversations.ts'
import { createEmbedder } from './knowledge/embedder.ts'

const config = loadConfig(process.env)
const db = createDb(config.databaseUrl)
const embedder = createEmbedder({
  model: process.env.EMBED_MODEL || 'Xenova/bge-m3',
  dtype: process.env.EMBED_DTYPE || 'q8',
  cacheDir: resolve(fileURLToPath(new URL('..', import.meta.url)), process.env.MODEL_CACHE_DIR || '.cache/models'),
})

const started = Date.now()
try {
  await embedder.warm()
} catch (err) {
  console.error(JSON.stringify({ evt: 'embedder_failed', model: embedder.model, error: err instanceof Error ? err.message : String(err) }))
  process.exit(1)
}
console.log(JSON.stringify({ evt: 'embedder_ready', model: embedder.model, dims: embedder.dims, ms: Date.now() - started }))

const app = createApp({ config, db, embedder })
schedulePurge(db)

serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`serey-ai listening on :${info.port}`)
})
