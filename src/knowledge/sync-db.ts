import type { Db } from '../db/client.ts'
import { chunkHash, chunkHeading, contextualText, type KnowledgeDoc } from './chunk.ts'
import type { Embedder } from './embedder.ts'
import { loadSources } from './sources.ts'
import { applyChunkChanges, listChunkHashes, type StoredChunk } from './store.ts'
import { planSync } from './sync.ts'

export async function syncKnowledge(opts: {
  db: Db
  embedder: Embedder
  knowledgeDir: string
  packsDir: string
  dryRun?: boolean
}): Promise<{ upload: number; remove: number }> {
  const { db, embedder } = opts
  const sources = await loadSources({ knowledgeDir: opts.knowledgeDir, packsDir: opts.packsDir })
  const desired: KnowledgeDoc[] = sources.map((d) => ({
    ...d,
    fields: { ...d.fields, hash: chunkHash(embedder.model, d.fields, d.markdown) },
  }))
  const existing = (await listChunkHashes(db)).map((r) => ({ id: r.id, name: r.id, hash: r.hash }))
  const plan = planSync(existing, desired)
  // Edited chunks keep their id, so they are upserted rather than deleted.
  const uploading = new Set(plan.upload.map((d) => d.name))
  const remove = plan.remove.filter((id) => !uploading.has(id))
  console.log(`upload ${plan.upload.length}, remove ${remove.length}`)
  if (opts.dryRun) return { upload: plan.upload.length, remove: remove.length }
  if (plan.upload.length === 0 && remove.length === 0) return { upload: 0, remove: 0 }

  const vectors = await embedder.embedDocs(plan.upload.map((d) => contextualText(d.fields.title, d.markdown)))
  const upserts: StoredChunk[] = plan.upload.map((d, i) => ({
    id: d.name,
    pack: d.fields.pack,
    lang: d.fields.lang,
    source: d.fields.source,
    title: d.fields.title,
    heading: chunkHeading(d.markdown),
    body: d.markdown,
    hash: d.fields.hash,
    model: embedder.model,
    embedding: vectors[i]!,
  }))
  await applyChunkChanges(db, upserts, remove)
  return { upload: upserts.length, remove: remove.length }
}
