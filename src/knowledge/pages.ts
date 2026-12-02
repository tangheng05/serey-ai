import { chunkMarkdown, type KnowledgeDoc } from './chunk.ts'

export const PAGE_PATHS = [
  'about-us',
  'founders',
  'verifyteam',
  'investors',
  'our-philosophy',
  'rules-and-values',
  'alliances',
  'partner',
  'owner-partnership-program',
  'creator-ownership-program',
  'referral-rewards',
  'serey-apps',
  'serey-wallet',
  'serey-link',
  'developers',
  'advertise-with-us',
  'advertising-terms',
  'security-disclosure-program',
  'privacy-policy',
  'platform-plan-terms',
  'cambodia-terms',
  'cambodia-payment-terms',
  'contact',
]

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

export function htmlToMarkdown(html: string): { title: string; markdown: string } {
  const main = html.match(/<main[\s\S]*?<\/main>/i)?.[0] ?? html
  const text = main
    .replace(/<(script|style|noscript|svg|nav|header|footer|form|button)[\s\S]*?<\/\1>/gi, '')
    .replace(/<h([1-3])[^>]*>/gi, (_, n) => `\n\n${'#'.repeat(Number(n))} `)
    .replace(/<\/h[1-3]>/gi, '\n\n')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|section|tr|ul|ol)>|<br\s*\/?>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/gi, (m, e) => ENTITIES[e.toLowerCase()] ?? m)
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  const title = text.match(/^#+ (.+)$/m)?.[1] ?? html.match(/<title>([^<]*)<\/title>/i)?.[1]?.trim() ?? ''
  return { title, markdown: text }
}

export type PagesResolution = { docs: KnowledgeDoc[]; failed: string[] }

export async function fetchPageDocs(baseUrl: string, paths: string[] = PAGE_PATHS, fetchImpl: typeof fetch = fetch): Promise<PagesResolution> {
  const docs: KnowledgeDoc[] = []
  const failed: string[] = []
  for (const path of paths) {
    try {
      const res = await fetchImpl(`${baseUrl.replace(/\/$/, '')}/${path}`, {
        headers: { 'user-agent': 'serey-ai', 'accept-language': 'en' },
        redirect: 'follow',
        signal: AbortSignal.timeout(15000),
      })
      if (res.status !== 200) throw new Error(`status ${res.status}`)
      const { title, markdown } = htmlToMarkdown(await res.text())
      if (markdown.length < 80) throw new Error('empty page')
      docs.push(...chunkMarkdown(markdown, { pack: 'support', lang: 'en', source: `page/${path}`, title: title || path }))
    } catch {
      failed.push(path)
    }
  }
  return { docs, failed }
}
