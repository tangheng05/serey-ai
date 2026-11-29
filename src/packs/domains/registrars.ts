import { readFileSync } from 'node:fs'

const SUFFIXES: [RegExp, string][] = [
  [/(^|\.)cloudflare\.com$/, 'cloudflare'],
  [/(^|\.)domaincontrol\.com$/, 'godaddy'],
  [/(^|\.)registrar-servers\.com$/, 'namecheap'],
  [/(^|\.)(squarespacedns\.com|googledomains\.com)$/, 'squarespace'],
  [/(^|\.)porkbun\.com$/, 'porkbun'],
  [/(^|\.)(dns-parking\.com|hostinger\.com)$/, 'hostinger'],
]

export function detectRegistrar(nameservers: string[]): string | null {
  for (const ns of nameservers) {
    const host = ns.toLowerCase().replace(/\.$/, '')
    for (const [re, id] of SUFFIXES) if (re.test(host)) return id
  }
  return null
}

export function registrarKnowledge(registrar: string | null): string {
  return readFileSync(new URL(`./knowledge/connect-${registrar ?? 'other'}.md`, import.meta.url), 'utf8')
}

export function apexWorkaround(registrar: string | null): string {
  const line = registrarKnowledge(registrar).split('\n').find((l) => l.startsWith('Apex:'))
  return line ? line.slice(5).trim() : 'Ask your registrar for ALIAS, ANAME or CNAME flattening.'
}
