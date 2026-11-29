export type Embedder = {
  model: string
  dims: number
  embedQuery(text: string): Promise<Float32Array>
  embedDocs(texts: string[]): Promise<Float32Array[]>
  warm(): Promise<void>
}

type Profile = { pooling: 'mean' | 'cls'; query: string; doc: string; dims: number }

const PROFILES: Record<string, Profile> = {
  'Xenova/bge-m3': { pooling: 'cls', query: '', doc: '', dims: 1024 },
  'onnx-community/embeddinggemma-300m-ONNX': {
    pooling: 'mean',
    query: 'task: search result | query: ',
    doc: 'title: none | text: ',
    dims: 768,
  },
  'ibm-granite/granite-embedding-97m-multilingual-r2': { pooling: 'cls', query: '', doc: '', dims: 384 },
  'Xenova/multilingual-e5-small': { pooling: 'mean', query: 'query: ', doc: 'passage: ', dims: 384 },
}

type EmbedFn = (texts: string[]) => Promise<Float32Array[]>
type Loader = (opts: { model: string; dtype?: string; cacheDir?: string; pooling: Profile['pooling'] }) => Promise<EmbedFn>

const BATCH = 16
const CACHE_MAX = 500
const CACHE_TTL_MS = 60 * 60_000

function profileOf(model: string): Profile {
  const profile = PROFILES[model]
  if (!profile) throw new Error(`unknown embedding model: ${model}`)
  return profile
}

export function applyPrefix(model: string, kind: 'query' | 'doc', text: string): string {
  return profileOf(model)[kind] + text
}

const loadTransformers: Loader = async ({ model, dtype, cacheDir, pooling }) => {
  const { pipeline, env } = await import('@huggingface/transformers')
  if (cacheDir) env.cacheDir = cacheDir
  if (/^(1|true)$/i.test(process.env.HF_HUB_OFFLINE ?? '')) env.allowRemoteModels = false
  const extractor = await pipeline('feature-extraction', model, dtype ? { dtype: dtype as 'q8' } : {})
  return async (texts) => {
    const out = await extractor(texts, { pooling, normalize: true })
    const [n, d] = out.dims as [number, number]
    const data = out.data as Float32Array
    return Array.from({ length: n }, (_, i) => data.slice(i * d, (i + 1) * d))
  }
}

export function createEmbedder(opts: {
  model: string
  dtype?: string
  cacheDir?: string
  now?: () => number
  load?: Loader
}): Embedder {
  const profile = profileOf(opts.model)
  const now = opts.now ?? Date.now
  const load = opts.load ?? loadTransformers
  const cache = new Map<string, { vec: Float32Array; expires: number }>()
  let embed: Promise<EmbedFn> | undefined

  const ready = () => (embed ??= load({ ...opts, pooling: profile.pooling }))

  const self: Embedder = {
    model: opts.model,
    dims: profile.dims,
    async warm() {
      const [vec] = await (await ready())([applyPrefix(opts.model, 'query', 'warmup')])
      if (vec) self.dims = vec.length
    },
    async embedQuery(text) {
      const hit = cache.get(text)
      if (hit) {
        cache.delete(text)
        if (hit.expires > now()) {
          cache.set(text, hit)
          return hit.vec
        }
      }
      const [vec] = await (await ready())([applyPrefix(opts.model, 'query', text)])
      cache.set(text, { vec: vec!, expires: now() + CACHE_TTL_MS })
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!)
      return vec!
    },
    async embedDocs(texts) {
      const run = await ready()
      const out: Float32Array[] = []
      for (let i = 0; i < texts.length; i += BATCH) {
        const batch = texts.slice(i, i + BATCH).map((t) => applyPrefix(opts.model, 'doc', t))
        out.push(...(await run(batch)))
      }
      return out
    },
  }
  return self
}

function hashVector(text: string, dims: number): Float32Array {
  const vec = new Float32Array(dims)
  for (const word of text.toLowerCase().split(/\s+/).filter(Boolean)) {
    let h = 2166136261
    for (let i = 0; i < word.length; i++) h = Math.imul(h ^ word.charCodeAt(i), 16777619)
    vec[(h >>> 0) % dims]! += h & 0x100 ? 1 : -1
  }
  const norm = Math.hypot(...vec) || 1
  return vec.map((v) => v / norm)
}

export function createFakeEmbedder(dims = 8): Embedder {
  return {
    model: 'fake',
    dims,
    async embedQuery(text) {
      return hashVector(text, dims)
    },
    async embedDocs(texts) {
      return texts.map((t) => hashVector(t, dims))
    },
    async warm() {},
  }
}
