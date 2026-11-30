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

const sp = (c: string) => c.split(' ').join('\\s+')
const STRONG = ['call us', 'contact us', 'contact number', 'phone number', 'tel no', 'telefoonnummer', 'hotline', 'whatsapp', 'telegram', 'tg', 'viber', 'zalo', 'wechat', 'tel', 'call', 'bel', 'ទាក់ទង(?:តាម)?(?:លេខ)?', 'លេខទូរស័ព្ទ', 'ទូរស័ព្ទលេខ', 'តេឡេក្រាម', 'តេ']
const WEAK = ['phone', 'mobile', 'app', 'line', 'signal', 'contact', 'mobiel', 'telefoon', 'telephone', 'insta', 'instagram', 'ig', 'facebook', 'fb', 'messenger', 'tiktok', 'skype', 'ទូរស័ព្ទ', 'លេខ']
const CHANNEL_SET = new Set(['whatsapp', 'telegram', 'tg', 'viber', 'zalo', 'signal', 'line', 'insta', 'instagram', 'ig', 'facebook', 'fb', 'messenger', 'tiktok', 'wechat', 'skype', 'តេឡេក្រាម'])
const DIRECT_WEAK = new Set(['phone', 'mobile', 'ទូរស័ព្ទ'])
const khmer = (c: string) => /[^\x00-\x7f]/.test(c)
const cueAlt = (list: string[], test: (c: string) => boolean) =>
  list.filter(test).sort((x, y) => y.length - x.length).map((c) => sp(c.normalize('NFKC'))).join('|')
const CUE = new RegExp(
  `(?<![\\p{L}\\p{N}])(${cueAlt([...STRONG, ...WEAK], (c) => !khmer(c))})(?![\\p{L}])|(${cueAlt([...STRONG, ...WEAK], khmer)})(?![\\p{L}\\p{M}])`,
  'giu',
)
const STRONG_RE = new RegExp(`^(?:${[...STRONG].map((c) => sp(c.normalize('NFKC'))).join('|')})$`, 'iu')
const UNIT = /^ {0,2}(?:[៛$€%]|(?:riel|khr|usd|eur|euro|dollars?|pcs?|pieces?|items?|rows?|sets?|cm|mm|km|m|kg|mg|g|ml|l|mb|gb|kb|tb|months?|hours?|hrs?|days?|weeks?|years?|yrs?|mins?|minutes?|w|v|kw|mah)(?![\p{L}])|(?:រៀល|ខែ|ថ្ងៃ|ម៉ោង|ឆ្នាំ|ដុល្លារ|គីឡូ|នាក់|ក្បាល)(?![\p{L}\p{M}]))/iu
const CURRENCY = /^ {0,2}(?:[៛]|(?:riels?|khr|usd|dollars?|euros?|eur)(?![\p{L}])|(?:រៀល|ដុល្លារ)(?![\p{L}\p{M}])|[$€](?! *\d))/iu
const THOUSANDS = /^[1-9]\d{0,2}(?:[,.]\d{3})+$/
const ID_ONLY = /(?<![\p{L}\p{N}])id\s*[:=：]\s*(?=[\p{L}\p{N}_.]*[\p{N}_.])[\p{L}\p{N}_.]{3,}/giu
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
  let t = input.normalize('NFKC')
  for (let i = 0; i < 3; i++) {
    const d = decodeEntities(t)
    if (d === t) break
    t = d
  }
  return t
    .replace(/<\/?[a-z][^<>]*>|<!--[^<>]*-->/gi, ' ')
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

function isAscending(run: string) {
  const g = run.match(/\d+/g) ?? []
  return g.length >= 3 && g.every((x) => x.length <= 3 && x.length === g[0]?.length) && g.every((x, i) => i === 0 || Number(x) > Number(g[i - 1] ?? 0))
}

function cueRanges(m: string, out: Range[]) {
  for (const c of m.matchAll(CUE)) {
    const word = (c[1] ?? c[2] ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ')
    const end = c.index! + c[0].length
    const strong = STRONG_RE.test(word)
    let p = end
    let skipped = 0
    let colon = false
    while (skipped < 10 && p < m.length && /[\s:：=\-–—.#]/.test(m[p])) { if (/[:：=]/.test(m[p])) colon = true; p++; skipped++ }
    const hard = strong || colon || /\s[-–—]\s/.test(m.slice(end, p))
    let digits = 0
    let last = -1
    for (let i = p; i < m.length; i++) {
      const ch = m[i]
      if (D.test(ch)) { digits++; last = i + 1 } else if (!(i === p ? /[+(]/ : /[\s.,/()+-]/).test(ch)) break
    }
    if (last > 0 && digits >= 7) {
      const run = m.slice(p, last)
      const ds = run.replace(/\D/g, '')
      const shaped = /^[(]?\+/.test(run) || ds.startsWith('00') || ds.startsWith('855') || ds.startsWith('0')
      const excepted = !shaped && (hard ? CURRENCY.test(m.slice(last)) : UNIT.test(m.slice(last)) || THOUSANDS.test(run) || isAscending(run))
      const direct = DIRECT_WEAK.has(word) && /^\s*$/.test(m.slice(end, p)) && digits >= 8 && digits <= 9
      const ok = strong ? digits >= 8 : hard || shaped || direct
      if (ok && !excepted) { out.push([p, last]); continue }
    }
    if (CHANNEL_SET.has(word)) {
      const after = /^\s+id(?![\p{L}])/iu.exec(m.slice(end, end + 8))
      const at = end + (after ? after[0].length : 0)
      HANDLE_AFTER.lastIndex = at
      const h = HANDLE_AFTER.exec(m)
      if (h) { out.push([at, at + h[0].length]); continue }
      if (after) {
        const t = /^\s+([\p{L}\p{N}_.]{3,})/u.exec(m.slice(at, at + 80))
        if (t && /[\p{N}_.]/u.test(t[1])) out.push([at, at + t[0].length])
      }
    }
  }
  for (const x of m.matchAll(ID_ONLY)) out.push([x.index!, x.index! + x[0].length])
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
