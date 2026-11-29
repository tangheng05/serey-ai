import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import postgres from 'postgres'
import { migrate } from '../src/db/migrate.ts'
import { embedderFromEnv } from '../src/knowledge/embedder.ts'
import { formatReport, runRetrievalEval } from '../scripts/eval-retrieval.ts'

const url = process.env.TEST_DATABASE_URL
const skip = !url ? 'TEST_DATABASE_URL not set (docker compose up -d db)' : process.env.EMBED_TEST !== '1' ? 'EMBED_TEST=1 not set' : false
// Own schema, so this file does not race other DB tests on knowledge_chunks.
const db = url ? postgres(url, { onnotice: () => {}, connection: { search_path: 'retrieval_eval,public' } }) : undefined!

before(async () => {
  if (skip) return
  await db`drop schema if exists retrieval_eval cascade`
  await db`create schema retrieval_eval`
  await migrate(db)
})
after(async () => {
  if (!skip) await db`drop schema if exists retrieval_eval cascade`
  await db?.end()
})

test('retrieval meets recall@3 gates with the real embedder', { skip, timeout: 600_000 }, async () => {
  const report = await runRetrievalEval({ db, embedder: embedderFromEnv() })
  assert.ok(report.passed, formatReport(report))
})
