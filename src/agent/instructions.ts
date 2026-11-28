import { readFileSync } from 'node:fs'
import type { Lang, Pack } from '../packs/types.ts'

const coreRules = readFileSync(new URL('./core-rules.md', import.meta.url), 'utf8').trim()

export function buildInstructions(pack: Pack, ctx: { lang: Lang; page: string; loggedIn: boolean }): string {
  return `${coreRules}\n\n## Section guide\n${pack.guide}\n\nContext: language=${ctx.lang}; page=${ctx.page}; logged_in=${ctx.loggedIn}`
}
