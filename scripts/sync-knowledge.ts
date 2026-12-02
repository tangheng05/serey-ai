import { fileURLToPath } from 'node:url'
import { loadConfig } from '../src/config.ts'
import { createDb } from '../src/db/client.ts'
import { embedderFromEnv } from '../src/knowledge/embedder.ts'
import { withSiteLock } from '../src/knowledge/schedule.ts'
import { syncKnowledge } from '../src/knowledge/sync-db.ts'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) {
  console.error('DATABASE_URL is required')
  process.exit(1)
}

const db = createDb(databaseUrl)
try {
  const siteUrl = loadConfig(process.env).siteKnowledgeUrl
  const locked = await withSiteLock(db, () =>
    syncKnowledge({
      db,
      embedder: embedderFromEnv(),
      knowledgeDir: fileURLToPath(new URL('../knowledge', import.meta.url)),
      packsDir: fileURLToPath(new URL('../src/packs', import.meta.url)),
      dryRun: process.argv.includes('--dry-run'),
      site: { url: siteUrl },
      pagesBaseUrl: new URL(siteUrl).origin,
    }),
  )
  if (!locked.ran) {
    console.error('another site knowledge sync is running, try again shortly')
    process.exitCode = 1
  } else if (locked.value.site?.reason) {
    console.error(`site knowledge fetch failed: ${locked.value.site.reason} (used ${locked.value.site.source})`)
  }
} finally {
  await db.end()
}
