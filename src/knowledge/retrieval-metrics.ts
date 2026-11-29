export function dedupe(values: string[]): string[] {
  return [...new Set(values)]
}

export function recallAtK(ranked: string[], expected: string[], k: number): number {
  if (expected.length === 0 || k <= 0) return 0
  const top = new Set(ranked.slice(0, k))
  const want = new Set(expected)
  let hits = 0
  for (const id of want) if (top.has(id)) hits++
  return hits / want.size
}

export function reciprocalRank(ranked: string[], expected: string[]): number {
  const want = new Set(expected)
  const i = ranked.findIndex((id) => want.has(id))
  return i === -1 ? 0 : 1 / (i + 1)
}

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return NaN
  const sorted = [...values].sort((a, b) => a - b)
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length))
  return sorted[Math.min(rank, sorted.length) - 1]!
}
