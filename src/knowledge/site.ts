import type { Db } from '../db/client.ts'
import type { Lang } from '../packs/types.ts'
import { chunkMarkdown, type KnowledgeDoc } from './chunk.ts'
import { guideToMarkdown, type Guide } from './sources.ts'

export type SiteGuide = Guide & {
  topic: string
  video?: Partial<Record<Lang, { url: string }>>
  i18n?: Partial<Record<Lang, Partial<Guide>>>
}

export type SiteFaqGroup = {
  id: string
  title: Partial<Record<Lang, string>>
  items: { q: Partial<Record<Lang, string>>; a: Partial<Record<Lang, string[]>> }[]
}

export type SitePayload = { version: string; guides: SiteGuide[]; faq: SiteFaqGroup[] }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown) => typeof v === 'string' && v.length > 0

const validGuide = (g: unknown) => isObj(g) && isStr(g.slug) && isStr(g.title)
const validFaqGroup = (f: unknown) =>
  isObj(f) && isStr(f.id) && isObj(f.title) && Array.isArray(f.items) && f.items.every((i) => isObj(i) && isObj(i.q) && isObj(i.a))

export async function fetchSitePayload(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; payload: SitePayload } | { ok: false; reason: string }> {
  try {
    const res = await fetchImpl(url, { headers: { 'user-agent': 'serey-ai' }, signal: AbortSignal.timeout(15000) })
    if (res.status !== 200) return { ok: false, reason: `status ${res.status}` }
    const body = (await res.json()) as Partial<SitePayload> | null
    if (!body || typeof body.version !== 'string' || !body.version) return { ok: false, reason: 'missing version' }
    if (!Array.isArray(body.guides) || body.guides.length === 0) return { ok: false, reason: 'no guides' }
    if (!body.guides.every(validGuide)) return { ok: false, reason: 'malformed guides' }
    if (!Array.isArray(body.faq) || !body.faq.every(validFaqGroup)) return { ok: false, reason: 'malformed faq' }
    return { ok: true, payload: { version: body.version, guides: body.guides, faq: body.faq } }
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : 'fetch failed' }
  }
}

const suffix = (lang: Lang) => (lang === 'en' ? '' : `.${lang}`)

function guideDocs(g: SiteGuide): KnowledgeDoc[] {
  const langs = new Set<Lang>(['en', ...(Object.keys(g.i18n ?? {}) as Lang[])])
  return [...langs].flatMap((lang) => {
    const guide: Guide = { ...g, ...(lang === 'en' ? {} : g.i18n?.[lang]) }
    const video = g.video?.[lang]?.url
    const markdown = `${guideToMarkdown(guide)}${video ? `\n\nVideo: ${video}` : ''}`
    return chunkMarkdown(markdown, { pack: 'support', lang, source: `help/${g.slug}${suffix(lang)}`, title: guide.title })
  })
}

function faqDocs(group: SiteFaqGroup): KnowledgeDoc[] {
  const langs = new Set<Lang>()
  for (const l of Object.keys(group.title) as Lang[]) langs.add(l)
  for (const item of group.items) for (const l of Object.keys(item.q) as Lang[]) langs.add(l)
  return [...langs].flatMap((lang) => {
    const title = group.title[lang] ?? group.id
    const entries = group.items.flatMap((item) => {
      const q = item.q[lang]
      const a = item.a[lang]
      return q && a?.length ? [`## ${q}\n\n${a.join('\n\n')}`] : []
    })
    if (entries.length === 0) return []
    return chunkMarkdown(`# ${title}\n\n${entries.join('\n\n')}`, { pack: 'support', lang, source: `faq/${group.id}${suffix(lang)}`, title })
  })
}

export function siteDocs(p: SitePayload): KnowledgeDoc[] {
  return [...p.guides.flatMap(guideDocs), ...p.faq.flatMap(faqDocs)]
}

export type SiteResolution = { docs: KnowledgeDoc[]; source: 'fresh' | 'stored' | 'none'; version?: string; reason?: string }

export async function resolveSite(db: Db, url: string, fetchImpl?: typeof fetch, opts: { dryRun?: boolean } = {}): Promise<SiteResolution> {
  const [stored] = await db`select version, payload from site_knowledge where id = 1`
  const fetched = await fetchSitePayload(url, fetchImpl)
  if (fetched.ok) {
    const { payload } = fetched
    if (stored?.version !== payload.version && !opts.dryRun) {
      // epoch keeps the row stale until markSiteFresh runs after the sync succeeds
      await db`
        insert into site_knowledge (id, version, fetched_at, payload)
        values (1, ${payload.version}, to_timestamp(0), ${db.json(payload as never)})
        on conflict (id) do update set version = excluded.version, fetched_at = excluded.fetched_at, payload = excluded.payload`
    }
    return { docs: siteDocs(payload), source: 'fresh', version: payload.version }
  }
  if (stored) {
    try {
      return { docs: siteDocs(stored.payload as SitePayload), source: 'stored', version: stored.version, reason: fetched.reason }
    } catch {
      // unusable stored row counts as none
    }
  }
  return { docs: [], source: 'none', reason: fetched.reason }
}

export async function markSiteFresh(db: Db): Promise<void> {
  await db`update site_knowledge set fetched_at = now() where id = 1`
}
