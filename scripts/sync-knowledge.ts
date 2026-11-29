import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDb } from '../src/db/client.ts'
import { createEmbedder } from '../src/knowledge/embedder.ts'
import { syncKnowledge } from '../src/knowledge/sync-db.ts'

const { DATABASE_URL: databaseUrl, EMBED_MODEL, EMBED_DTYPE, MODEL_CACHE_DIR } = process.env
if (!databaseUrl) {
  console.error('DATABASE_URL is required')
  process.exit(1)
}

const db = createDb(databaseUrl)
try {
  await syncKnowledge({
    db,
    embedder: createEmbedder({
      model: EMBED_MODEL || 'Xenova/bge-m3',
      dtype: EMBED_DTYPE || 'q8',
      cacheDir: resolve(fileURLToPath(new URL('..', import.meta.url)), MODEL_CACHE_DIR || '.cache/models'),
    }),
    knowledgeDir: fileURLToPath(new URL('../knowledge', import.meta.url)),
    packsDir: fileURLToPath(new URL('../src/packs', import.meta.url)),
    dryRun: process.argv.includes('--dry-run'),
  })
} finally {
  await db.end()
}
