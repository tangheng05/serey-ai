import { test } from 'node:test'
import assert from 'node:assert/strict'
import { domainReadTools } from '../src/packs/domains/tools/read.ts'
import { detectRegistrar } from '../src/packs/domains/registrars.ts'
import type { Resolver } from '../src/packs/domains/diagnose.ts'
import { makeCtx, json } from './support/ctx.ts'

const opts = { toolCallId: 't', messages: [] } as any
const err = (code: string) => Object.assign(new Error(code), { code })

type Zone = { a?: Record<string, string[]>; cname?: Record<string, string[]>; txt?: Record<string, string[][]>; ns?: Record<string, string[]> }
const resolver = (z: Zone): Resolver => ({
  resolveCname: async (n) => z.cname?.[n] ?? Promise.reject(err('ENODATA')),
  resolveTxt: async (n) => z.txt?.[n] ?? Promise.reject(err('ENODATA')),
  resolveNs: async (n) => z.ns?.[n] ?? Promise.reject(err('ENODATA')),
  resolve4: async (n) => z.a?.[n] ?? Promise.reject(err('ENODATA')),
  resolve6: async () => Promise.reject(err('ENODATA')),
})

const payload = (domain: string) => ({
  domains: [{
    domain, phase: 'verifying', cname_target: 'edge.serey.io',
    ownership_verification: { type: 'txt', name: `_cf-custom-hostname.${domain}`, value: 'own-123' },
    validation_records: [{ txt_name: `_acme-challenge.${domain}`, txt_value: 'dcv-456' }],
  }],
})

const diagnose = async (domain: string, zone: Zone, timeoutMs?: number, resolverOverride?: Resolver) => {
  const { ctx } = makeCtx(() => json(payload(domain)))
  const t = domainReadTools(ctx, { resolver: resolverOverride ?? resolver(zone), timeoutMs }).diagnose_custom_domain
  return (t as any).execute({ domain }, opts)
}

test('detectRegistrar by NS suffix', () => {
  assert.equal(detectRegistrar(['ns1.domaincontrol.com']), 'godaddy')
  assert.equal(detectRegistrar(['dns1.registrar-servers.com.']), 'namecheap')
  assert.equal(detectRegistrar(['amy.ns.cloudflare.com']), 'cloudflare')
  assert.equal(detectRegistrar(['curitiba.porkbun.com']), 'porkbun')
  assert.equal(detectRegistrar(['ns1.dns-parking.com']), 'hostinger')
  assert.equal(detectRegistrar(['ns-cloud-a1.googledomains.com']), 'squarespace')
  assert.equal(detectRegistrar(['ns.example.org']), null)
})

test('all records ok', async () => {
  const r = await diagnose('www.example.com', {
    cname: { 'www.example.com': ['Edge.Serey.io.'] },
    txt: { '_cf-custom-hostname.www.example.com': [['own-', '123']], '_acme-challenge.www.example.com': [['dcv-456']] },
    ns: { 'example.com': ['ns1.domaincontrol.com'] },
  })
  assert.equal(r.registrar, 'godaddy')
  assert.equal(r.phase, 'verifying')
  assert.ok(r.records.every((x: any) => x.ok && x.hint === null))
  assert.equal(r.summary, 'All DNS records are in place.')
})

test('missing record says add it', async () => {
  const r = await diagnose('www.example.com', { txt: { '_acme-challenge.www.example.com': [['dcv-456']] } })
  const c = r.records.find((x: any) => x.type === 'CNAME')
  assert.deepEqual([c.ok, c.found, c.hint], [false, [], 'Add this record.'])
  assert.equal(r.summary, '1 of 2 DNS records need attention.')
})

test('points elsewhere', async () => {
  const r = await diagnose('www.example.com', { cname: { 'www.example.com': ['old.host.net'] } })
  assert.equal(r.records[0].hint, 'This record points to `old.host.net`; change it to `edge.serey.io`.')
  assert.deepEqual(r.records[0].found, ['old.host.net'])
})

test('a record still on Substack says so', async () => {
  const r = await diagnose('www.example.com', { cname: { 'www.example.com': ['target.substack-custom-domains.com.'] } })
  assert.equal(r.records[0].hint, 'This still points to Substack. Replace it with `edge.serey.io`.')
  const s = await diagnose('www.example.com', { cname: { 'www.example.com': ['writer.substack.com'] } })
  assert.match(s.records[0].hint, /still points to Substack/)
})

test('doubled host', async () => {
  const r = await diagnose('www.example.com', { cname: { 'www.example.com.example.com': ['edge.serey.io'] } })
  assert.equal(r.records[0].hint, 'Type only `www` as the name; your registrar adds the domain itself.')
})

test('apex CNAME gives the registrar workaround', async () => {
  const r = await diagnose('example.com', { ns: { 'example.com': ['ns1.domaincontrol.com'] } })
  assert.equal(r.registrar, 'godaddy')
  assert.match(r.records[0].hint, /can't sit on the root domain.*forward/i)
})

test('flattened apex matching the target is ok', async () => {
  const r = await diagnose('example.com', {
    a: { 'example.com': ['1.2.3.4'], 'edge.serey.io': ['1.2.3.4', '5.6.7.8'] },
    ns: { 'example.com': ['amy.ns.cloudflare.com'] },
  })
  assert.deepEqual([r.records[0].ok, r.records[0].found, r.records[0].hint], [true, ['1.2.3.4'], null])
})

test('apex pointing at other addresses is flagged', async () => {
  const r = await diagnose('example.com', { a: { 'example.com': ['9.9.9.9'], 'edge.serey.io': ['1.2.3.4'] } })
  assert.match(r.records[0].hint, /points to `9\.9\.9\.9`; change it to `edge\.serey\.io`/)
})

test('cloudflare apex wording never says can\'t', async () => {
  const r = await diagnose('example.com', { ns: { 'example.com': ['amy.ns.cloudflare.com'] } })
  assert.equal(r.registrar, 'cloudflare')
  assert.doesNotMatch(r.records[0].hint, /can't/)
  assert.match(r.records[0].hint, /CNAME with name `@`/)
})

test('timeout gives retry hint and empty found', async () => {
  const hang: Resolver = { resolveCname: () => new Promise(() => {}), resolveTxt: () => new Promise(() => {}), resolveNs: () => new Promise(() => {}), resolve4: () => new Promise(() => {}), resolve6: () => new Promise(() => {}) }
  const r = await diagnose('www.example.com', {}, 20, hang)
  assert.ok(r.records.every((x: any) => x.found.length === 0 && x.hint === "We couldn't look this up yet; try again in a minute."))
})

test('unknown domain and no community', async () => {
  const { ctx } = makeCtx(() => json(payload('a.com')))
  const t: any = domainReadTools(ctx, { resolver: resolver({}) }).diagnose_custom_domain
  assert.ok((await t.execute({ domain: 'b.com' }, opts)).error)
})
