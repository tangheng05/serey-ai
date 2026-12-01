import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export type Embedder = {
  // Identity of the vectors: model@revision:dtype.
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
type Loader = (opts: { model: string; dtype?: string; revision?: string; cacheDir?: string; pooling: Profile['pooling'] }) => Promise<EmbedFn>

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

const loadTransformers: Loader = async ({ model, dtype, revision, cacheDir, pooling }) => {
  const { pipeline, env } = await import('@huggingface/transformers')
  if (cacheDir) env.cacheDir = cacheDir
  if (/^(1|true)$/i.test(process.env.HF_HUB_OFFLINE ?? '')) env.allowRemoteModels = false
  const extractor = await pipeline('feature-extraction', model, {
    ...(dtype ? { dtype: dtype as 'q8' } : {}),
    ...(revision ? { revision } : {}),
  })
  return async (texts) => {
    const out = await extractor(texts, { pooling, normalize: true })
    const [n, d] = out.dims as [number, number]
    const data = out.data as Float32Array
    return Array.from({ length: n }, (_, i) => data.slice(i * d, (i + 1) * d))
  }
}

export const DEFAULT_EMBED_REVISION = '4de13258303883538bd53b696b452bf8099f0858'

export function createEmbedder(opts: {
  model: string
  dtype?: string
  revision?: string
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
    model: `${opts.model}@${opts.revision ?? 'main'}:${opts.dtype ?? 'default'}`,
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
      if (texts.length === 0) return []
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

export function embedderFromEnv(env: NodeJS.ProcessEnv = process.env): Embedder {
  const root = fileURLToPath(new URL('../..', import.meta.url))
  return createEmbedder({
    model: env.EMBED_MODEL || 'Xenova/bge-m3',
    dtype: env.EMBED_DTYPE || 'q8',
    revision: env.EMBED_REVISION || DEFAULT_EMBED_REVISION,
    cacheDir: resolve(root, env.MODEL_CACHE_DIR || '.cache/models'),
  })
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

// Offline, transformers.js reads the tokenizer from the model root, not the revision folder.
export async function mirrorTokenizer(cacheDir: string, model: string, revision: string): Promise<void> {
  const { copyFile } = await import('node:fs/promises')
  const { join } = await import('node:path')
  for (const file of ['tokenizer.json', 'tokenizer_config.json']) {
    await copyFile(join(cacheDir, model, revision, file), join(cacheDir, model, file))
  }
}
