const MINUTE_MS = 60_000
const DAY_MS = 86_400_000

type Window = { start: number; count: number }
type Entry = { minute: Window; day: Window }
export type Take = { ok: true } | { ok: false; retryAfterSec: number }

// Fixed windows: each starts at a key's first request and resets once its length has passed.
export function createRateLimiter(opts: { perMinute: number; perDay: number; now: () => number }) {
  const entries = new Map<string, Entry>()
  let lastSweep = opts.now()

  const sweep = (t: number) => {
    if (t - lastSweep < MINUTE_MS) return
    lastSweep = t
    for (const [key, e] of entries) if (t - e.day.start >= DAY_MS) entries.delete(key)
  }

  return {
    take(key: string): Take {
      const t = opts.now()
      sweep(t)
      let e = entries.get(key)
      if (!e) entries.set(key, (e = { minute: { start: t, count: 0 }, day: { start: t, count: 0 } }))
      if (t - e.minute.start >= MINUTE_MS) e.minute = { start: t, count: 0 }
      if (t - e.day.start >= DAY_MS) e.day = { start: t, count: 0 }

      const waits: number[] = []
      if (e.minute.count >= opts.perMinute) waits.push(e.minute.start + MINUTE_MS - t)
      if (e.day.count >= opts.perDay) waits.push(e.day.start + DAY_MS - t)
      if (waits.length) return { ok: false, retryAfterSec: Math.max(1, Math.ceil(Math.max(...waits) / 1000)) }

      e.minute.count++
      e.day.count++
      return { ok: true }
    },
  }
}

export type RateLimiter = ReturnType<typeof createRateLimiter>
