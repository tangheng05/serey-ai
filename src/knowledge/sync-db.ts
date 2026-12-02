import type { Db } from '../db/client.ts'
import { chunkHash, chunkHeading, contextualText, type KnowledgeDoc } from './chunk.ts'
import type { Embedder } from './embedder.ts'
import { fetchPageDocs } from './pages.ts'
import { markSiteFresh, resolveSite, type SiteResolution } from './site.ts'
import { loadSources } from './sources.ts'
import { applyChunkChanges, listChunkHashes, type StoredChunk } from './store.ts'
import { planSync } from './sync.ts'

export async function syncKnowledge(opts: {
  db: Db
  embedder: Embedder
  knowledgeDir: string
  packsDir: string
  dryRun?: boolean
  site?: { url: string; fetch?: typeof fetch }
  pagesBaseUrl?: string
}): Promise<{ upload: number; remove: number; site?: Pick<SiteResolution, 'source' | 'version' | 'reason'> }> {
  const { db, embedder } = opts
  let sources = await loadSources({ knowledgeDir: opts.knowledgeDir, packsDir: opts.packsDir })
  let keepPrefixes: string[] = []
  let siteInfo: Pick<SiteResolution, 'source' | 'version' | 'reason'> | undefined
  if (opts.site) {
    const site = await resolveSite(db, opts.site.url, opts.site.fetch, { dryRun: opts.dryRun })
    const replaced = new Set(site.docs.map((d) => d.fields.source))
    sources = [...sources.filter((d) => !replaced.has(d.fields.source)), ...site.docs]
    siteInfo = { source: site.source, version: site.version, reason: site.reason }
    if (site.source === 'none') keepPrefixes = ['help/', 'faq/']
  }
  if (opts.pagesBaseUrl) {
    const pages = await fetchPageDocs(opts.pagesBaseUrl, undefined, opts.site?.fetch)
    sources = [...sources, ...pages.docs]
    keepPrefixes = [...keepPrefixes, ...pages.failed.map((p) => `page/${p}`)]
  }
  const desired: KnowledgeDoc[] = sources.map((d) => ({
    ...d,
    fields: { ...d.fields, hash: chunkHash(embedder.model, d.fields, d.markdown) },
  }))
  const existing = (await listChunkHashes(db))
    .map((r) => ({ id: r.id, name: r.id, hash: r.hash }))
  const plan = planSync(existing, desired)
  // Edited chunks keep their id, so they are upserted rather than deleted.
  const uploading = new Set(plan.upload.map((d) => d.name))
  const wanted = new Set(desired.map((d) => d.name))
  const kept = (id: string) => !wanted.has(id) && keepPrefixes.some((p) => id.startsWith(p))
  const remove = plan.remove.filter((id) => !uploading.has(id) && !kept(id))
  console.log(`upload ${plan.upload.length}, remove ${remove.length}`)
  if (opts.dryRun) return { upload: plan.upload.length, remove: remove.length, ...(siteInfo && { site: siteInfo }) }
  if (plan.upload.length === 0 && remove.length === 0) {
    if (siteInfo?.source === 'fresh') await markSiteFresh(db)
    return { upload: 0, remove: 0, ...(siteInfo && { site: siteInfo }) }
  }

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
  if (siteInfo?.source === 'fresh') await markSiteFresh(db)
  return { upload: upserts.length, remove: remove.length, ...(siteInfo && { site: siteInfo }) }
}
