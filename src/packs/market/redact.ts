const MARK = '[removed]'

// Text is normalized once; matching runs on a same-length copy with Khmer digits mapped to ASCII.
// Every pattern is anchored to a token start and scans are bounded so hostile input stays linear.
const HOSTS = 't\\s*\\.\\s*me|telegram\\s*\\.\\s*(?:me|org)|wa\\s*\\.\\s*me|whatsapp\\s*\\.\\s*com|facebook\\s*\\.\\s*com|fb\\s*\\.\\s*(?:com|me)|m\\s*\\.\\s*me|messenger\\s*\\.\\s*com|instagram\\s*\\.\\s*com|tiktok\\s*\\.\\s*com|line\\s*\\.\\s*me|linktr\\s*\\.\\s*ee'
const MAIL_HOSTS = 'gmail|yahoo|hotmail|outlook|icloud|proton|protonmail|live|msn|aol'

const EMAIL_AT = /(?<![\w.+-])[\w.+-]+\s*(?:[[(]\s*(?:at|@)\s*[\])]|\(@\))\s*[\w-]+(?:(?:\s*[[(]\s*dot\s*[\])]\s*|\.)[\w-]+)+/giu
const EMAIL_WORDS = new RegExp(`(?<![\\w.+-])[\\w.+-]+\\s+at\\s+(?:${MAIL_HOSTS})(?:\\s+dot\\s+|\\.)\\w+`, 'giu')
const EMAIL = /(?<![\w.+-])[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gu
const TG_SCHEME = /(?<![\w.-])tg:\/\/\S*/giu
const CHANNEL_URL = new RegExp(`(?<![\\w.-])(?:https?:\\/\\/)?(?:[\\w-]+\\.)*(?:${HOSTS})(?![\\w-])(?:\\s*\\/\\s*\\S+|\\S*)`, 'giu')
const HANDLE = /(?<![\p{L}\p{N}_])@[\p{L}\p{N}_.]{3,}/gu

const CHANNEL = ['whatsapp', 'telegram', 'tg', 'viber', 'zalo', 'signal', 'line', 'insta', 'instagram', 'ig', 'facebook', 'fb', 'messenger', 'tiktok', 'wechat', 'skype', 'តេឡេក្រាម']
const PLAIN = ['tel', 'telephone', 'phone', 'call', 'mobile', 'hotline', 'contact', 'bel', 'telefoon', 'mobiel', 'app', 'ទូរស័ព្ទ', 'ទាក់ទង', 'លេខ', 'តេ']
const CHANNEL_SET = new Set(CHANNEL.map((c) => c.normalize('NFKC')))
const CUE = new RegExp(
  `(?<![\\p{L}\\p{N}])(${[...CHANNEL, ...PLAIN].filter((c) => /^[a-z]+$/.test(c)).join('|')})(?![\\p{L}])|(${[...CHANNEL, ...PLAIN].filter((c) => !/^[a-z]+$/.test(c)).map((c) => c.normalize('NFKC')).join('|')})(?![\\p{L}\\p{M}])`,
  'giu',
)
const HANDLE_AFTER = /\s*(?::|：|=|@|[–—]|(?<=\s)-(?=\s))\s*@?[\p{L}\p{N}_.]{2,}/uy
const NUMBER_RUN = /(?<![+(\p{N}])[+(]*\p{Nd}+(?:[\s().,/-]+\p{Nd}+)*/gu

const NAMED: Record<string, string> = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", commat: '@', plus: '+', period: '.', colon: ':', lpar: '(', rpar: ')',
  sol: '/', hyphen: '-', dash: '-', minus: '-', num: '#', lowbar: '_', excl: '!', comma: ',', semi: ';', equals: '=', lsqb: '[', rsqb: ']', ensp: ' ', emsp: ' ', thinsp: ' ',
}
const decodeEntities = (s: string) =>
  s.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z]{2,8}));/g, (m, dec, hex, name) => {
    if (name) return NAMED[name.toLowerCase()] ?? m
    const c = dec ? Number(dec) : parseInt(hex, 16)
    return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : m
  })

const khmerToAscii = (s: string) => s.replace(/[០-៩]/g, (d) => String(d.charCodeAt(0) - 0x17e0))

function normalize(input: string) {
  return decodeEntities(input.normalize('NFKC'))
    .replace(/<[^<>]*>/g, ' ')
    .replace(/(?!​)\p{Cf}/gu, '')
    .replace(/(?<=\p{Nd})​+(?=\p{Nd})/gu, '')
    .replace(/\s+/g, ' ')
}

type Range = [number, number]
const D = /\d/

function groupsOf(run: string) {
  return [...run.matchAll(/\d+/g)].map((m) => ({ text: m[0], start: m.index!, end: m.index! + m[0].length }))
}

// Does this prefix of digit groups look like a phone number?
function isPhone(run: string, groups: { text: string; start: number; end: number }[]) {
  const d = groups.map((g) => g.text).join('')
  const first = groups[0]
  if (/\+\(?$/.test(run.slice(0, first.start))) return d.length >= 7 && d.length <= 15
  if (d.startsWith('00')) return /(^|\s)$/.test(run.slice(0, first.start)) && d.length - 2 >= 7 && d.length - 2 <= 15
  if (d.startsWith('855')) return d.length >= 11 && d.length <= 12
  if (first.text.length >= 2 && /^0[1-9]/.test(d)) return d.length >= 8 && d.length <= 11
  if (first.text === '0' && /(^|\s)$/.test(run.slice(0, first.start)) && groups.length > 2 && /^0[1-9]/.test(d) && groups.every((g, k) => k === 0 || g.text.length >= 2) && !/[.,]/.test(run.slice(first.end, groups[1].start))) return d.length >= 8 && d.length <= 11
  return groups.length === 3 && groups[0].text.length === 3 && groups[1].text.length === 3 && groups[2].text.length === 4
}

function phoneRanges(m: string, out: Range[]) {
  for (const run of m.matchAll(NUMBER_RUN)) {
    const text = run[0]
    const base = run.index!
    const groups = groupsOf(text)
    let i = 0
    while (i < groups.length) {
      const c = groups[i].text[0]
      const maybe = c === '0' || c === '8' || /\+\(?$/.test(text.slice(0, groups[i].start)) || groups[i].text.length === 3
      let best = -1
      if (maybe) {
        let total = 0
        for (let j = i; j < groups.length && total + groups[j].text.length <= 17; j++) {
          total += groups[j].text.length
          if (isPhone(text, groups.slice(i, j + 1))) best = j
        }
      }
      if (best < 0) { i++; continue }
      let end = best
      let total = groups.slice(i, best + 1).reduce((n, g) => n + g.text.length, 0)
      while (end + 1 < groups.length && total + groups[end + 1].text.length <= 15) total += groups[++end].text.length
      let start = groups[i].start
      while (start > 0 && (text[start - 1] === '+' || text[start - 1] === '(')) start--
      out.push([base + start, base + groups[end].end])
      i = end + 1
    }
  }
}

function cueRanges(m: string, out: Range[]) {
  for (const c of m.matchAll(CUE)) {
    const word = (c[1] ?? c[2]).normalize('NFKC').toLowerCase()
    let p = c.index! + c[0].length
    let skipped = 0
    while (skipped < 10 && p < m.length && /[\s:：=\-–—.#]/.test(m[p])) { p++; skipped++ }
    let digits = 0
    let last = -1
    for (let i = p; i < m.length; i++) {
      const ch = m[i]
      if (D.test(ch)) { digits++; last = i + 1 } else if (!(i === p ? /[+(]/ : /[\s.,/()+-]/).test(ch)) break
    }
    if (digits >= 6) { out.push([p, last]); continue }
    if (CHANNEL_SET.has(word)) {
      HANDLE_AFTER.lastIndex = c.index! + c[0].length
      const h = HANDLE_AFTER.exec(m)
      if (h) out.push([c.index! + c[0].length, c.index! + c[0].length + h[0].length])
    }
  }
}

export function redact(input: string): string {
  const n = normalize(input)
  const m = khmerToAscii(n)
  const ranges: Range[] = []
  for (const re of [EMAIL_AT, EMAIL_WORDS, EMAIL, TG_SCHEME, CHANNEL_URL, HANDLE]) for (const x of m.matchAll(re)) ranges.push([x.index!, x.index! + x[0].length])
  cueRanges(m, ranges)
  phoneRanges(m, ranges)
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1])
  let out = ''
  let pos = 0
  for (const [a, b] of ranges) {
    if (b <= pos) continue
    out += n.slice(pos, Math.max(a, pos)) + (a < pos ? '' : MARK)
    pos = b
  }
  return (out + n.slice(pos)).replace(/(?:\[removed\]\s*)+\[removed\]/g, MARK).replace(/\s+/g, ' ').trim()
}

// Redacts first so a contact cut by the limit cannot survive.
export function clean(input: unknown, max: number, fallback = ''): string {
  const s = redact(String(input ?? '')).slice(0, max).replace(/[\uD800-\uDBFF]$/, '').trim()
  return s.replace(/\[removed\]|[\s\p{P}]/gu, '') ? s : fallback
}
