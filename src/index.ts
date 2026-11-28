import { serve } from '@hono/node-server'
import { createApp } from './app.ts'
import { loadConfig } from './config.ts'

const config = loadConfig(process.env)
const app = createApp({ config, db: undefined })

serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`serey-ai listening on :${info.port}`)
})
