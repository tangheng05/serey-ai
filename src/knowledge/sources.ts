import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Lang } from '../packs/types.ts'
import { chunkMarkdown, type KnowledgeDoc } from './chunk.ts'

export type Guide = {
  slug: string
  title: string
  summary?: string
  sections?: { heading: string; text: string }[]
  steps?: { title: string; text: string }[]
  faqs?: { q: string; a: string }[]
  cta?: { label: string; href: string }
}

export function guideToMarkdown(g: Guide): string {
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

async function loadGuides(feRepoPath: string): Promise<Guide[]> {
  const file = join(feRepoPath, 'src/content/help/guides.mjs')
  return ((await import(pathToFileURL(file).href)) as { GUIDES: Guide[] }).GUIDES
}

export async function exportHelpCenter(feRepoPath: string, knowledgeDir: string): Promise<number> {
  const guides = await loadGuides(feRepoPath)
  const dir = join(knowledgeDir, 'help')
  await rm(dir, { recursive: true, force: true })
  await mkdir(dir, { recursive: true })
  for (const g of guides) {
    const video = (g as Guide & { video?: { en?: { url?: string } } }).video?.en?.url
    await writeFile(join(dir, `${g.slug}.md`), `${guideToMarkdown(g)}${video ? `\n\nVideo: ${video}` : ''}\n`)
  }
  return guides.length
}

async function markdownFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  const files: string[] = []
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.isDirectory()) files.push(...(await markdownFiles(join(dir, e.name))).map((f) => `${e.name}/${f}`))
    else if (e.name.endsWith('.md')) files.push(e.name)
  }
  return files
}

async function knowledgeDocs(knowledgeDir: string): Promise<KnowledgeDoc[]> {
  const docs: KnowledgeDoc[] = []
  for (const file of await markdownFiles(knowledgeDir)) {
    const markdown = await readFile(join(knowledgeDir, file), 'utf8')
    const source = file.replace(/\.md$/, '')
    const title = markdown.match(/^# (.+)$/m)?.[1] ?? source
    docs.push(...chunkMarkdown(markdown, { pack: 'support', lang: 'en', source, title }))
  }
  return docs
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

export async function loadSources(opts: { knowledgeDir: string; packsDir: string }): Promise<KnowledgeDoc[]> {
  return [...(await knowledgeDocs(opts.knowledgeDir)), ...(await packDocs(opts.packsDir))]
}
