import { serve } from '@hono/node-server'
import { createApp } from './app.ts'
import { loadConfig } from './config.ts'
import { createDb } from './db/client.ts'
import { schedulePurge } from './db/conversations.ts'

const config = loadConfig(process.env)
const db = createDb(config.databaseUrl)
const app = createApp({ config, db })
schedulePurge(db)

serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`serey-ai listening on :${info.port}`)
})
