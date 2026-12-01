import { readFileSync } from 'node:fs'
import type { Lang, Pack } from '../packs/types.ts'
import { describeScreen } from './screens.ts'
import { MAX_NOTE_CHARS, type Note } from '../db/user-memory.ts'

const coreRules = readFileSync(new URL('./core-rules.md', import.meta.url), 'utf8').trim()

// Values go into one line of the instructions: no separators, line breaks or control characters.
export const flatten = (s: string) => s.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').trim()
const clean = (s: string, max: number) => flatten(s.replace(/;/g, ' ')).slice(0, max)

type Ctx = {
  lang: Lang
  page: string
  loggedIn: boolean
  username?: string
  section?: string
  platform?: { title: string; dns: string | null }
  notes?: Note[]
}

export function buildInstructions(pack: Pack, ctx: Ctx): string {
  const screen = describeScreen(ctx.page, ctx.section) ?? ctx.page
  const parts = [`language=${ctx.lang}`, `page=${clean(ctx.page, 200)}`, `screen=${clean(screen, 200)}`, `logged_in=${ctx.loggedIn}`]
  const user = ctx.loggedIn && ctx.username ? ctx.username.replace(/[^\w.-]/g, '').slice(0, 64) : ''
  if (user) parts.push(`user=${JSON.stringify(user)}`)
  const title = ctx.platform && clean(ctx.platform.title, 80)
  if (ctx.platform && title) {
    const dns = ctx.platform.dns && clean(ctx.platform.dns, 253)
    parts.push(`platform=${JSON.stringify(title)}${dns ? ` dns=${JSON.stringify(dns)}` : ''}`)
  }
  const notes = ctx.notes?.length
    ? `\n\n## What you remember about this user\n${ctx.notes.map((n) => `- [${n.id}] ${JSON.stringify(flatten(n.note).slice(0, MAX_NOTE_CHARS))}`).join('\n')}`
    : ''
  return `${coreRules}\n\n## Section guide\n${pack.guide}${notes}\n\nContext: ${parts.join('; ')}`
}
