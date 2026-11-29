import { spawnSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { createEmbedder } from '../src/knowledge/embedder.ts'
import { dedupe, percentile, recallAtK, reciprocalRank } from '../src/knowledge/retrieval-metrics.ts'
import { loadSources } from '../src/knowledge/sources.ts'

type Item = { id: string; lang: 'en' | 'kh' | 'nl'; query: string; expected: string[] }
type Scores = { all: number; en: number; kh: number; nl: number; mrr: number }
type Result = {
  model: string
  dtype: string
  dims: number
  recall: Scores
  queryP50: number
  queryP95: number
  rssMb: number
  docEmbedMs: number
  rerank?: Scores & { p95: number }
}

const CANDIDATES = [
  { model: 'Xenova/multilingual-e5-small', dtype: 'q8' },
  { model: 'Xenova/bge-m3', dtype: 'q8' },
  { model: 'onnx-community/embeddinggemma-300m-ONNX', dtype: 'q8' },
  { model: 'ibm-granite/granite-embedding-97m-multilingual-r2', dtype: 'fp32' },
]
const RERANKER = 'onnx-community/bge-reranker-v2-m3-ONNX'
const RERANK_TOP = 20
const WARMUP = ['warm up one', 'how does this work', 'pricing question', 'account help', 'podcast feed']

const { values: args } = parseArgs({
  options: {
    child: { type: 'boolean', default: false },
    model: { type: 'string' },
    dtype: { type: 'string' },
    rerank: { type: 'boolean', default: false },
  },
})

const root = fileURLToPath(new URL('..', import.meta.url))
const cacheDir = resolve(root, process.env.MODEL_CACHE_DIR ?? '.cache/models')

function score(rankings: string[][], items: Item[]): Scores {
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN)
  const recall = (lang?: string) =>
    mean(items.flatMap((it, i) => (!lang || it.lang === lang ? [recallAtK(rankings[i]!, it.expected, 3)] : [])))
  return {
    all: recall(),
    en: recall('en'),
    kh: recall('kh'),
    nl: recall('nl'),
    mrr: mean(items.map((it, i) => reciprocalRank(rankings[i]!, it.expected))),
  }
}

function dot(a: Float32Array, b: Float32Array): number {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!
  return s
}

function contextual(title: string, markdown: string): string {
  const heading = markdown.match(/^##+ (.+)$/)?.[1]
  return `${heading ? `${title} › ${heading}` : title}\n\n${markdown}`
}

async function loadReranker() {
  const { AutoTokenizer, AutoModelForSequenceClassification, env } = await import('@huggingface/transformers')
  env.cacheDir = cacheDir
  const tokenizer = await AutoTokenizer.from_pretrained(RERANKER)
  const model = await AutoModelForSequenceClassification.from_pretrained(RERANKER, { dtype: 'q8' })
  return async (query: string, docs: string[]): Promise<number[]> => {
    const inputs = tokenizer(new Array(docs.length).fill(query), { text_pair: docs, padding: true, truncation: true })
    const { logits } = await model(inputs)
    return Array.from(logits.data as Float32Array)
  }
}

async function runChild(model: string, dtype: string, rerank: boolean): Promise<Result> {
  let peak = 0
  const sample = () => (peak = Math.max(peak, process.memoryUsage().rss))
  const timer = setInterval(sample, 20)

  const feRepoPath = process.env.FE_REPO_PATH
  if (!feRepoPath) throw new Error('FE_REPO_PATH is required')
  const chunks = await loadSources({ feRepoPath, packsDir: resolve(root, 'src/packs') })
  const items = JSON.parse(await readFile(resolve(root, 'evals/retrieval.json'), 'utf8')) as Item[]
  const texts = chunks.map((c) => contextual(c.fields.title, c.markdown))

  const embedder = createEmbedder({ model, dtype, cacheDir })
  await embedder.warm()
  sample()

  let start = performance.now()
  const docVecs = await embedder.embedDocs(texts)
  const docEmbedMs = performance.now() - start
  sample()

  for (const q of WARMUP) await embedder.embedQuery(q)

  const latencies: number[] = []
  const chunkRanks: number[][] = []
  for (const item of items) {
    start = performance.now()
    const vec = await embedder.embedQuery(item.query)
    latencies.push(performance.now() - start)
    sample()
    const scored = docVecs.map((d, i) => ({ i, s: dot(vec, d) }))
    chunkRanks.push(scored.sort((a, b) => b.s - a.s).map((x) => x.i))
  }
  const toSources = (ranks: number[]) => dedupe(ranks.map((i) => chunks[i]!.fields.source))

  const result: Result = {
    model,
    dtype,
    dims: docVecs[0]!.length,
    recall: score(chunkRanks.map(toSources), items),
    queryP50: percentile(latencies, 50),
    queryP95: percentile(latencies, 95),
    rssMb: 0,
    docEmbedMs,
  }

  if (rerank) {
    const rerankFn = await loadReranker()
    for (const q of WARMUP) await rerankFn(q, texts.slice(0, RERANK_TOP))
    const rerankLatencies: number[] = []
    const reranked: string[][] = []
    for (const [n, item] of items.entries()) {
      const top = chunkRanks[n]!.slice(0, RERANK_TOP)
      start = performance.now()
      const scores = await rerankFn(item.query, top.map((i) => texts[i]!))
      rerankLatencies.push(performance.now() - start)
      sample()
      const order = top.map((i, k) => ({ i, s: scores[k]! })).sort((a, b) => b.s - a.s).map((x) => x.i)
      reranked.push(toSources([...order, ...chunkRanks[n]!.slice(RERANK_TOP)]))
    }
    result.rerank = { ...score(reranked, items), p95: percentile(rerankLatencies, 95) }
  }

  clearInterval(timer)
  sample()
  result.rssMb = peak / 1024 / 1024
  return result
}

const f2 = (n: number) => n.toFixed(2)
const f0 = (n: number) => n.toFixed(0)

function table(results: Result[]): string {
  const rows = [
    '| Model | dtype | dims | recall@3 all | en | kh | nl | MRR | query p50 ms | query p95 ms | peak RSS MB | doc embed ms |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|',
  ]
  for (const r of results) {
    const { all, en, kh, nl, mrr } = r.recall
    rows.push(
      `| ${r.model} | ${r.dtype} | ${r.dims} | ${f2(all)} | ${f2(en)} | ${f2(kh)} | ${f2(nl)} | ${f2(mrr)} | ${f0(r.queryP50)} | ${f0(r.queryP95)} | ${f0(r.rssMb)} | ${f0(r.docEmbedMs)} |`,
    )
  }
  const reranked = results.filter((r) => r.rerank)
  if (reranked.length) {
    rows.push('', `Reranked (top ${RERANK_TOP}, ${RERANKER} q8):`, '')
    rows.push('| Embedder | recall@3 all | en | kh | nl | MRR | rerank p95 ms | peak RSS MB (both) |', '|---|---|---|---|---|---|---|---|')
    for (const r of reranked) {
      const { all, en, kh, nl, mrr, p95 } = r.rerank!
      rows.push(`| ${r.model} | ${f2(all)} | ${f2(en)} | ${f2(kh)} | ${f2(nl)} | ${f2(mrr)} | ${f0(p95)} | ${f0(r.rssMb)} |`)
    }
  }
  return rows.join('\n')
}

if (args.child) {
  const result = await runChild(args.model!, args.dtype!, args.rerank!)
  console.log(JSON.stringify(result))
} else {
  const picked = args.model ? [{ model: args.model, dtype: args.dtype ?? 'q8' }] : CANDIDATES
  const results: Result[] = []
  for (const c of picked) {
    console.error(`benchmarking ${c.model} (${c.dtype})${args.rerank ? ' + rerank' : ''}`)
    // A fresh process per model keeps peak RSS per model.
    const child = spawnSync(
      process.execPath,
      [fileURLToPath(import.meta.url), '--child', '--model', c.model, '--dtype', c.dtype, ...(args.rerank ? ['--rerank'] : [])],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 16 * 1024 * 1024 },
    )
    const line = child.stdout.trim().split('\n').at(-1)
    if (child.status !== 0 || !line) {
      console.error(`failed: ${c.model} (exit ${child.status})`)
      continue
    }
    results.push(JSON.parse(line) as Result)
  }
  console.log(table(results))
}
