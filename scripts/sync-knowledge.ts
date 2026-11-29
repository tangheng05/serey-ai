import { fileURLToPath } from 'node:url'
import { createDb } from '../src/db/client.ts'
import { embedderFromEnv } from '../src/knowledge/embedder.ts'
import { syncKnowledge } from '../src/knowledge/sync-db.ts'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) {
  console.error('DATABASE_URL is required')
  process.exit(1)
}

const db = createDb(databaseUrl)
try {
  await syncKnowledge({
    db,
    embedder: embedderFromEnv(),
    knowledgeDir: fileURLToPath(new URL('../knowledge', import.meta.url)),
    packsDir: fileURLToPath(new URL('../src/packs', import.meta.url)),
    dryRun: process.argv.includes('--dry-run'),
  })
} finally {
  await db.end()
}
