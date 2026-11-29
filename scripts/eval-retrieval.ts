import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDb, type Db } from '../src/db/client.ts'
import { createEmbedder, type Embedder } from '../src/knowledge/embedder.ts'
import { dedupe, percentile, recallAtK, reciprocalRank } from '../src/knowledge/retrieval-metrics.ts'
import { createSearchCache, searchKnowledge } from '../src/knowledge/search.ts'
import { syncKnowledge } from '../src/knowledge/sync-db.ts'
import type { Lang } from '../src/packs/types.ts'

type Case = { id: string; lang: Lang; query: string; expected: string[] }
type LangResult = { lang: Lang; queries: number; recall3: number; mrr: number; threshold: number; failed: string[] }
export type RetrievalReport = { languages: LangResult[]; p50: number; p95: number; passed: boolean }

const THRESHOLDS: Record<Lang, number> = { en: 0.9, kh: 0.8, nl: 0.8 }
const root = fileURLToPath(new URL('..', import.meta.url))

export function embedderFromEnv(env: NodeJS.ProcessEnv = process.env): Embedder {
  return createEmbedder({
    model: env.EMBED_MODEL || 'Xenova/bge-m3',
    dtype: env.EMBED_DTYPE || 'q8',
    cacheDir: resolve(root, env.MODEL_CACHE_DIR || '.cache/models'),
  })
}

export async function runRetrievalEval(opts: { db: Db; embedder: Embedder }): Promise<RetrievalReport> {
  const { db, embedder } = opts
  const log = console.log
  console.log = () => {}
  try {
    const cases: Case[] = JSON.parse(await readFile(resolve(root, 'evals/retrieval.json'), 'utf8'))
    await syncKnowledge({ db, embedder, knowledgeDir: resolve(root, 'knowledge'), packsDir: resolve(root, 'src/packs') })
    await embedder.embedQuery('warm up')

    const timings: number[] = []
    const scores = new Map<Lang, { recall: number[]; rr: number[]; failed: string[] }>()
    for (const c of cases) {
      const started = performance.now()
      const hits = await searchKnowledge({ query: c.query, lang: c.lang, limit: 10 }, { db, embedder, cache: createSearchCache() })
      timings.push(performance.now() - started)
      const ranked = dedupe(hits.map((h) => h.source))
      const entry = scores.get(c.lang) ?? { recall: [], rr: [], failed: [] }
      const recall = recallAtK(ranked, c.expected, 3)
      entry.recall.push(recall)
      entry.rr.push(reciprocalRank(ranked, c.expected))
      if (recall < 1) entry.failed.push(c.id)
      scores.set(c.lang, entry)
    }

    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
    const languages = (Object.keys(THRESHOLDS) as Lang[])
      .filter((lang) => scores.has(lang))
      .map((lang) => {
        const s = scores.get(lang)!
        return { lang, queries: s.recall.length, recall3: mean(s.recall), mrr: mean(s.rr), threshold: THRESHOLDS[lang], failed: s.failed }
      })
    return {
      languages,
      p50: percentile(timings, 50),
      p95: percentile(timings, 95),
      passed: languages.every((l) => l.recall3 >= l.threshold),
    }
  } finally {
    console.log = log
  }
}

export function formatReport(report: RetrievalReport): string {
  const lines = report.languages.map(
    (l) =>
      `${l.lang}  n=${l.queries}  recall@3=${l.recall3.toFixed(3)} (min ${l.threshold})  MRR=${l.mrr.toFixed(3)}` +
      (l.failed.length ? `  missed: ${l.failed.join(', ')}` : ''),
  )
  lines.push(`search p50=${report.p50.toFixed(0)}ms  p95=${report.p95.toFixed(0)}ms`)
  return lines.join('\n')
}

if (import.meta.main) {
  const url = process.env.DATABASE_URL
  if (!url) {
    console.error('DATABASE_URL is required')
    process.exit(1)
  }
  const db = createDb(url)
  try {
    const report = await runRetrievalEval({ db, embedder: embedderFromEnv() })
    console.log(formatReport(report))
    if (!report.passed) process.exitCode = 1
  } finally {
    await db.end()
  }
}
