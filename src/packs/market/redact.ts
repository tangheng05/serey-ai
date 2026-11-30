const MARK = '[removed]'

// Every pattern is anchored to a token start so hostile input stays linear.
const CHANNEL_HOSTS = 't\\.me|telegram\\.(?:me|org)|wa\\.me|whatsapp\\.com|facebook\\.com|fb\\.com|fb\\.me|m\\.me|messenger\\.com|instagram\\.com|tiktok\\.com|line\\.me|linktr\\.ee'
const LABELS = 'telegram|tg|whatsapp|wechat|viber|messenger|facebook|fb|instagram|ig|tiktok|skype|line id|tel|phone|mobile|hotline'

const TAG = /<[^<>]*>/g
const EMAIL_AT = /(?<![\w.+-])[\w.+-]+\s*[[(]\s*at\s*[\])]\s*[\w-]+(?:\s*[[(]\s*dot\s*[\])]\s*[\w-]+)+/giu
const EMAIL = /(?<![\w.+-])[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gu
const TG_SCHEME = /(?<![\w.-])tg:\/\/\S*/giu
const CHANNEL_URL = new RegExp(`(?<![\\w.-])(?:https?:\\/\\/)?(?:[\\w-]+\\.)*(?:${CHANNEL_HOSTS})(?![\\w-])\\S*`, 'giu')
const LABELLED = new RegExp(`(?<![\\p{L}\\p{N}])(?:${LABELS})\\s*[:：=]\\s*(?![+(\\p{Nd}])\\S+`, 'giu')
const HANDLE = /(?<![\p{L}\p{N}_])@[\p{L}\p{N}_.]{3,}/gu
const NUMBER_RUN = /(?<!\p{N})\+?\(?\p{Nd}+(?:[\s().-]+\p{Nd}+)*/gu
const GROUP = /\p{Nd}+/gu

function digitValue(d: string) {
  const c = d.codePointAt(0)!
  if (c >= 0x17e0 && c <= 0x17e9) return c - 0x17e0
  return Number(d) || 0
}
const digits = (s: string) => s.replace(/\p{Nd}/gu, (d) => String(digitValue(d)))

// A prefix of digit groups that looks like a phone number; plain lists, dates and decimals never do.
function isPhone(text: string, groups: string[]) {
  if (groups.some((g) => g.length < 2)) return false
  const d = digits(groups.join(''))
  if (text.startsWith('+') || text.startsWith('(+')) return d.length >= 8 && d.length <= 15
  if (d.startsWith('855')) return d.length >= 11 && d.length <= 12
  return d.startsWith('0') && d.length >= 8 && d.length <= 10
}

function redactNumbers(s: string) {
  return s.replace(NUMBER_RUN, (run) => {
    const groups = [...run.matchAll(GROUP)].map((m) => ({ text: m[0], start: m.index!, end: m.index! + m[0].length }))
    let out = ''
    let pos = 0
    let i = 0
    while (i < groups.length) {
      let best = -1
      let total = 0
      for (let j = i; j < groups.length && total + groups[j].text.length <= 15; j++) {
        total += groups[j].text.length
        const from = i === 0 ? 0 : groups[i].start
        if (isPhone(run.slice(from, groups[j].end), groups.slice(i, j + 1).map((g) => g.text))) best = j
      }
      if (best < 0) { i++; continue }
      const from = i === 0 ? 0 : groups[i].start
      out += run.slice(pos, from) + MARK
      pos = groups[best].end
      i = best + 1
    }
    return out + run.slice(pos)
  })
}

export function redact(input: string): string {
  return redactNumbers(
    input
      .replace(TAG, ' ')
      .replace(EMAIL_AT, MARK)
      .replace(EMAIL, MARK)
      .replace(TG_SCHEME, MARK)
      .replace(CHANNEL_URL, MARK)
      .replace(LABELLED, MARK)
      .replace(HANDLE, MARK),
  )
    .replace(/\s+/g, ' ')
    .trim()
}

// Redacts first so a contact cut by the limit cannot survive.
export function clean(input: unknown, max: number, fallback = ''): string {
  const s = redact(String(input ?? '')).slice(0, max).replace(/[\uD800-\uDBFF]$/, '').trim()
  return s.replace(/\[removed\]|[\s\p{P}]/gu, '') ? s : fallback
}
