import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Lang } from '../packs/types.ts'
import { chunkMarkdown, type KnowledgeDoc } from './chunk.ts'

type Guide = {
  slug: string
  title: string
  summary?: string
  sections?: { heading: string; text: string }[]
  steps?: { title: string; text: string }[]
  faqs?: { q: string; a: string }[]
  cta?: { label: string; href: string }
}

function guideToMarkdown(g: Guide): string {
  const out = [`# ${g.title}`]
  if (g.summary) out.push(g.summary)
  for (const s of g.sections ?? []) out.push(`## ${s.heading}\n\n${s.text}`)
  if (g.steps?.length) {
    out.push(`## Steps\n\n${g.steps.map((s, i) => `${i + 1}. ${s.title}: ${s.text}`).join('\n')}`)
  }
  if (g.faqs?.length) {
    out.push(`## Questions\n\n${g.faqs.map((f) => `### ${f.q}\n\n${f.a}`).join('\n\n')}`)
  }
  if (g.cta) out.push(`[${g.cta.label}](${g.cta.href})`)
  return out.join('\n\n')
}

function langOf(file: string): { lang: Lang; base: string } {
  const m = file.match(/^(.*)\.(kh|nl)\.md$/)
  return m ? { lang: m[2] as Lang, base: m[1]! } : { lang: 'en', base: file.replace(/\.md$/, '') }
}

async function helpCenterDocs(feRepoPath: string): Promise<KnowledgeDoc[]> {
  const file = join(feRepoPath, 'src/content/help/guides.mjs')
  const { GUIDES } = (await import(pathToFileURL(file).href)) as { GUIDES: Guide[] }
  return GUIDES.flatMap((g) =>
    chunkMarkdown(guideToMarkdown(g), { pack: 'support', lang: 'en', source: `help/${g.slug}`, title: g.title }),
  )
}

async function packDocs(packsDir: string): Promise<KnowledgeDoc[]> {
  const docs: KnowledgeDoc[] = []
  const packs = await readdir(packsDir, { withFileTypes: true })
  for (const pack of packs.filter((p) => p.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const dir = join(packsDir, pack.name, 'knowledge')
    const files = await readdir(dir).catch(() => [] as string[])
    for (const file of files.filter((f) => f.endsWith('.md')).sort()) {
      const markdown = await readFile(join(dir, file), 'utf8')
      const { lang, base } = langOf(file)
      const title = markdown.match(/^# (.+)$/m)?.[1] ?? base
      docs.push(...chunkMarkdown(markdown, { pack: pack.name, lang, source: `${pack.name}/${base}`, title }))
    }
  }
  return docs
}

export async function loadSources(opts: { feRepoPath: string; packsDir: string }): Promise<KnowledgeDoc[]> {
  return [...(await helpCenterDocs(opts.feRepoPath)), ...(await packDocs(opts.packsDir))]
}
