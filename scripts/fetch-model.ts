import { resolve } from 'node:path'
import { DEFAULT_EMBED_REVISION, embedderFromEnv, mirrorTokenizer } from '../src/knowledge/embedder.ts'

const started = Date.now()
const embedder = embedderFromEnv()
await embedder.warm()
if (!/^(1|true)$/i.test(process.env.HF_HUB_OFFLINE ?? '')) {
  const cacheDir = resolve(import.meta.dirname, '..', process.env.MODEL_CACHE_DIR || '.cache/models')
  await mirrorTokenizer(cacheDir, embedder.model.split('@')[0]!, process.env.EMBED_REVISION || DEFAULT_EMBED_REVISION)
}
console.log(JSON.stringify({ evt: 'model_fetched', model: embedder.model, dims: embedder.dims, ms: Date.now() - started }))
