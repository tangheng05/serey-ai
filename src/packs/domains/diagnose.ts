import { apexWorkaround, detectRegistrar } from './registrars.ts'

export type Resolver = {
  resolveCname(name: string): Promise<string[]>
  resolveTxt(name: string): Promise<string[][]>
  resolveNs(name: string): Promise<string[]>
  resolve4(name: string): Promise<string[]>
  resolve6(name: string): Promise<string[]>
}

export type DiagnosedRecord = {
  type: 'CNAME' | 'TXT'
  host: string
  expected: string
  found: string[]
  ok: boolean
  hint: string | null
}

export type Diagnosis = {
  domain: string
  phase: string
  registrar: string | null
  records: DiagnosedRecord[]
  summary: string
}

export type DiagnoseDeps = { resolver: Resolver; timeoutMs?: number }

type Expected = { type: 'CNAME' | 'TXT'; host: string; expected: string }

const norm = (s: string) => s.trim().replace(/^"|"$/g, '').replace(/\.$/, '').toLowerCase()
const TRY_AGAIN = "We couldn't look this up yet; try again in a minute."
const MISSING = new Set(['ENODATA', 'ENOTFOUND', 'NXDOMAIN', 'ENOENT'])

// Mirrors fe-serey-web buildDnsRecords so the bot and the dashboard show the same records.
export function expectedRecords(d: any): Expected[] {
  const out: Expected[] = []
  if (d.cname_target) out.push({ type: 'CNAME', host: d.domain, expected: d.cname_target })
  const ov = d.ownership_verification
  // The CNAME also proves ownership; the TXT only matters without one.
  if (!d.cname_target && ov?.name && ov?.value) out.push({ type: String(ov.type || 'TXT').toUpperCase() === 'CNAME' ? 'CNAME' : 'TXT', host: ov.name, expected: ov.value })
  for (const rec of d.validation_records ?? []) {
    const host = rec?.txt_name ?? rec?.name
    const value = rec?.txt_value ?? rec?.value
    if (host && value) out.push({ type: 'TXT', host, expected: value })
  }
  return out
}

class Unknown extends Error {}

async function lookup(deps: DiagnoseDeps, run: () => Promise<string[]>): Promise<string[]> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Unknown('timeout')), deps.timeoutMs ?? 3000)
  })
  try {
    return await Promise.race([run(), timeout])
  } catch (e: any) {
    if (e instanceof Unknown) throw e
    if (MISSING.has(e?.code)) return []
    throw new Unknown(String(e?.code ?? e?.message ?? 'lookup failed'))
  } finally {
    clearTimeout(timer)
  }
}

const SUBSTACK = /(^|\.)substack(-custom-domains)?\.com$/

const FLATTENING = new Set(['cloudflare', 'namecheap', 'porkbun'])

const addresses = async (deps: DiagnoseDeps, name: string) => {
  const [v4, v6] = await Promise.all([
    lookup(deps, () => deps.resolver.resolve4(name)),
    lookup(deps, () => deps.resolver.resolve6(name)),
  ])
  return [...v4, ...v6]
}

const fetchFound = (deps: DiagnoseDeps, type: 'CNAME' | 'TXT', name: string) =>
  lookup(deps, async () =>
    type === 'CNAME' ? deps.resolver.resolveCname(name) : (await deps.resolver.resolveTxt(name)).map((c) => c.join('')),
  )

// Parent names of a domain with at least two labels, longest first.
const suffixes = (domain: string) => {
  const labels = domain.split('.')
  return labels.slice(0, -1).map((_, i) => labels.slice(i).join('.'))
}

async function findRegistrar(deps: DiagnoseDeps, domain: string): Promise<string | null> {
  for (const name of suffixes(domain)) {
    try {
      const ns = await lookup(deps, () => deps.resolver.resolveNs(name))
      if (ns.length) return detectRegistrar(ns)
    } catch {
      return null
    }
  }
  return null
}

const isApex = (domain: string) => domain.split('.').length === 2

async function diagnoseOne(deps: DiagnoseDeps, e: Expected, domain: string, registrar: string | null): Promise<DiagnosedRecord> {
  const base = { type: e.type, host: e.host, expected: e.expected }
  let found: string[]
  try {
    found = await fetchFound(deps, e.type, e.host)
  } catch {
    return { ...base, found: [], ok: false, hint: TRY_AGAIN }
  }
  if (found.some((f) => norm(f) === norm(e.expected))) return { ...base, found, ok: true, hint: null }
  if (found.some((f) => SUBSTACK.test(norm(f)))) {
    return { ...base, found, ok: false, hint: `This still points to Substack. Replace it with \`${e.expected}\`.` }
  }
  if (found.length) {
    return { ...base, found, ok: false, hint: `This record points to \`${found[0]}\`; change it to \`${e.expected}\`.` }
  }
  for (const parent of suffixes(domain)) {
    const doubled = `${e.host}.${parent}`
    const hit = await fetchFound(deps, e.type, doubled).catch(() => [])
    if (hit.length) {
      return { ...base, found, ok: false, hint: 'Type only `www` as the name; your registrar adds the domain itself.' }
    }
  }
  const apexCname = e.type === 'CNAME' && isApex(domain) && norm(e.host) === norm(domain)
  if (apexCname) {
    // Flattened CNAME/ALIAS records answer with addresses, so compare them with the target's.
    try {
      const [mine, theirs] = await Promise.all([addresses(deps, e.host), addresses(deps, e.expected)])
      if (mine.length && mine.some((a) => theirs.includes(a))) return { ...base, found: mine, ok: true, hint: null }
      if (mine.length) {
        return { ...base, found: mine, ok: false, hint: `This record points to \`${mine[0]}\`; change it to \`${e.expected}\`. ${apexWorkaround(registrar)}` }
      }
    } catch {
      return { ...base, found: [], ok: false, hint: TRY_AGAIN }
    }
  }
  if (apexCname) {
    const lead = FLATTENING.has(registrar ?? '') ? '' : "A CNAME can't sit on the root domain. "
    return { ...base, found, ok: false, hint: `${lead}${apexWorkaround(registrar)}` }
  }
  return { ...base, found, ok: false, hint: 'Add this record.' }
}

export async function diagnoseDomain(deps: DiagnoseDeps, d: any): Promise<Diagnosis> {
  const domain = String(d.domain).toLowerCase()
  const registrar = await findRegistrar(deps, domain)
  const expected = expectedRecords(d)
  const records = await Promise.all(expected.map((e) => diagnoseOne(deps, e, domain, registrar)))
  const bad = records.filter((r) => !r.ok)
  const summary = !records.length
    ? 'There are no DNS records to check for this domain.'
    : bad.length
      ? `${bad.length} of ${records.length} DNS records need attention.`
      : 'All DNS records are in place.'
  return { domain, phase: d.phase ?? 'unknown', registrar, records, summary }
}
