import { embedderFromEnv } from '../src/knowledge/embedder.ts'

const started = Date.now()
const embedder = embedderFromEnv()
await embedder.warm()
console.log(JSON.stringify({ evt: 'model_fetched', model: embedder.model, dims: embedder.dims, ms: Date.now() - started }))
