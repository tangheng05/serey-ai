import { createHash } from 'node:crypto'
import type { Lang } from '../packs/types.ts'

export type KnowledgeDoc = {
  name: string
  markdown: string
  fields: { pack: string; lang: Lang; source: string; title: string; hash: string }
}

type Meta = { pack: string; lang: Lang; source: string; title: string }

const SMALL = 1200
const MAX = 3200

function splitSections(markdown: string): string[] {
  const sections: string[] = []
  let current: string[] = []
  for (const line of markdown.split('\n')) {
    if (/^#{1,2} /.test(line) && current.some((l) => l.trim())) {
      sections.push(current.join('\n').trim())
      current = []
    }
    current.push(line)
  }
  if (current.some((l) => l.trim())) sections.push(current.join('\n').trim())
  return sections
}

function mergeSections(sections: string[]): string[] {
  const merged: string[] = []
  for (const section of sections) {
    const last = merged[merged.length - 1]
    if (last !== undefined && (last.length < SMALL || section.length < SMALL) && last.length + section.length + 2 <= MAX) {
      merged[merged.length - 1] = `${last}\n\n${section}`
    } else {
      merged.push(section)
    }
  }
  return merged
}

function hardSplit(text: string): string[] {
  const parts: string[] = []
  let rest = text
  while (rest.length > MAX) {
    let cut = rest.lastIndexOf(' ', MAX)
    for (const ws of ['\n', '\t']) cut = Math.max(cut, rest.lastIndexOf(ws, MAX))
    if (cut <= 0) cut = MAX
    parts.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  if (rest) parts.push(rest)
  return parts
}

function splitLarge(section: string): string[] {
  if (section.length <= MAX) return [section]
  const pieces: string[] = []
  let current = ''
  for (const paragraph of section.split(/\n\s*\n/).flatMap((p) => hardSplit(p))) {
    if (current && current.length + paragraph.length + 2 > MAX) {
      pieces.push(current)
      current = paragraph
    } else {
      current = current ? `${current}\n\n${paragraph}` : paragraph
    }
  }
  if (current) pieces.push(current)
  return pieces
}

export function chunkHash(model: string, meta: Meta, markdown: string): string {
  return createHash('sha256')
    .update(`${model}\n${meta.pack}${meta.lang}${meta.source}${meta.title}\n${markdown}`)
    .digest('hex')
}

export function chunkHeading(markdown: string): string {
  return markdown.match(/^##+ (.+)$/m)?.[1] ?? ''
}

export function contextualText(title: string, markdown: string): string {
  const heading = chunkHeading(markdown)
  return `${heading ? `${title} › ${heading}` : title}\n\n${markdown}`
}

export function chunkMarkdown(markdown: string, meta: Meta): KnowledgeDoc[] {
  const chunks = mergeSections(splitSections(markdown)).flatMap(splitLarge)
  return chunks.map((chunk, n) => ({
    name: `${meta.source}#${n}`,
    markdown: chunk,
    fields: { ...meta, hash: chunkHash('', meta, chunk) },
  }))
}
