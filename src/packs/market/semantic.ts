import { createHash } from 'node:crypto'
import type { ToolContext } from '../types.ts'
import { clean } from './redact.ts'

const PAGE_SIZE = 200 // the API caps pages at 50, so ask for the max and follow `total`
const MAX_PAGES = 10
const MAX_VECTORS = 3000
export const MIN_SIMILARITY = 0.58

type Fetch = (path: string, query: Record<string, string | number>) => Promise<{ ok: true; data: any } | { ok: false; message: string }>
const vectors = new Map<string, { hash: string; vec: Float32Array }>()

// Descriptions and shop names tested worse on real data (more noise, same recall), so name + category only.
const docText = (p: any) => [p.name, p.category_name].map((s) => clean(s, 200)).filter(Boolean).join(' - ')

const dot = (a: Float32Array, b: Float32Array) => {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!
  return s
}

async function listAll(fetch: Fetch, path: string): Promise<any[]> {
  const first = await fetch(path, { page: 1, pageSize: PAGE_SIZE })
  if (!first.ok) return []
  const rows: any[] = [...(first.data.data?.products ?? [])]
  const per = rows.length
  const total = Number(first.data.data?.total) || 0
  const pages = per ? Math.min(MAX_PAGES, Math.ceil(total / per)) : 1
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => fetch(path, { page: i + 2, pageSize: PAGE_SIZE })))
  for (const r of rest) if (r.ok) rows.push(...(r.data.data?.products ?? []))
  return rows
}

// Products ranked by similarity to the query; [] when there is no embedder or anything fails.
export async function semanticProducts(
  ctx: ToolContext,
  fetch: Fetch,
  path: string,
  query: string,
  isLive: (p: any) => boolean,
  min = MIN_SIMILARITY,
): Promise<{ p: any; score: number }[]> {
  const embedder = ctx.embedder
  if (!embedder || !query.trim()) return []
  try {
    const [rows, qv] = await Promise.all([listAll(fetch, path), embedder.embedQuery(query.trim())])
    const items = rows.filter((p) => p && isLive(p))
    const stale: { id: string; text: string; hash: string }[] = []
    for (const p of items) {
      const text = docText(p)
      const hash = createHash('sha1').update(embedder.model).update(text).digest('hex')
      if (vectors.get(String(p.id))?.hash !== hash) stale.push({ id: String(p.id), text, hash })
    }
    if (stale.length) {
      const vecs = await embedder.embedDocs(stale.map((s) => s.text))
      stale.forEach((s, i) => {
        vectors.delete(s.id)
        vectors.set(s.id, { hash: s.hash, vec: vecs[i]! })
      })
      while (vectors.size > MAX_VECTORS) vectors.delete(vectors.keys().next().value!)
    }
    return items
      .map((p) => ({ p, score: dot(qv, vectors.get(String(p.id))?.vec ?? new Float32Array(qv.length)) }))
      .filter((x) => x.score >= min)
      .sort((a, b) => b.score - a.score)
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'market_semantic_failed', error: String((e as Error).message ?? e) }))
    return []
  }
}
