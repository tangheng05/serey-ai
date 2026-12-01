import type { ToolContext } from '../packs/types.ts'

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE'
export type SereyApiResult<T> = { ok: true; data: T } | { ok: false; status: number; message: string }

const FALLBACK = 'Serey could not do that right now.'

export async function callSereyApi<T>(
  ctx: ToolContext,
  method: Method,
  path: string,
  opts: { query?: Record<string, string | number>; body?: unknown; anonymous?: boolean; timeoutMs?: number } = {},
): Promise<SereyApiResult<T>> {
  const { config, identity } = ctx
  const headers: Record<string, string> = {}
  if (identity.kind === 'user' && !opts.anonymous) headers[config.sereyApiTokenHeader] = `Bearer ${identity.jwt}`
  if (config.sereyInternalProxySecret) headers['x-internal-proxy-secret'] = config.sereyInternalProxySecret
  if (opts.body !== undefined) headers['content-type'] = 'application/json'
  try {
    const url = new URL(`${config.sereyApiUrl}/api/v2${path}`)
    for (const [k, v] of Object.entries(opts.query ?? {})) url.searchParams.set(k, String(v))
    const res = await ctx.fetch(url, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
    })
    const json: any = await res.json().catch(() => undefined)
    if (!res.ok) {
      const text = json?.message ?? json?.error
      return { ok: false, status: res.status, message: typeof text === 'string' && text ? text : FALLBACK }
    }
    if (json === null || typeof json !== 'object') return { ok: false, status: res.status, message: FALLBACK }
    return { ok: true, data: json as T }
  } catch {
    return { ok: false, status: 0, message: FALLBACK }
  }
}
