import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createEmbedder } from '../src/knowledge/embedder.ts'

const model = process.env.EMBED_MODEL || 'Xenova/bge-m3'
const cacheDir = resolve(fileURLToPath(new URL('..', import.meta.url)), process.env.MODEL_CACHE_DIR || '.cache/models')

const started = Date.now()
const embedder = createEmbedder({ model, dtype: process.env.EMBED_DTYPE || 'q8', cacheDir })
await embedder.warm()
console.log(JSON.stringify({ evt: 'model_fetched', model, dims: embedder.dims, cacheDir, ms: Date.now() - started }))
