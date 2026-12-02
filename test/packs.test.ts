import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pickPack } from '../src/packs/pick.ts'
import { packs as realPacks } from '../src/packs/index.ts'
import type { Pack, ToolContext } from '../src/packs/types.ts'
import { domainActionApproval } from '../src/packs/domains/tools/actions.ts'
import type { Identity } from '../src/auth/identity.ts'

const text = { en: '', kh: '', nl: '' }
const make = (id: string, pages: string[], access: Pack['access'], sections?: string[]): Pack => ({
  id, pages, access, sections, greeting: text, chips: [], guide: '',
})
const support = make('support', ['*'], 'anyone')
const domains = make('domains', ['/social-media-owners/domains'], 'owner')
const packs = [support, domains]

const anon: Identity = { kind: 'anonymous', ip: '1.1.1.1' }
const user = (ids: number[]): Identity => ({ kind: 'user', username: 'a', ownedCommunityIds: ids, jwt: 'j' })
const page = '/social-media-owners/domains/buy'

test('owner of the community gets the domains pack', () => {
  assert.equal(pickPack(page, undefined, user([42]), 42, packs).id, 'domains')
})

test('anonymous falls back to support', () => {
  assert.equal(pickPack(page, undefined, anon, 42, packs).id, 'support')
})

test('user who does not own the community falls back to support', () => {
  assert.equal(pickPack(page, undefined, user([7]), 42, packs).id, 'support')
})

test('owner access needs a communityId', () => {
  assert.equal(pickPack(page, undefined, user([42]), undefined, packs).id, 'support')
})

test('unrelated page gets support', () => {
  assert.equal(pickPack('/feed', undefined, user([42]), 42, packs).id, 'support')
})

test('prefix matches whole path segments only', () => {
  assert.equal(pickPack('/social-media-owners/domainsX', undefined, user([42]), 42, packs).id, 'support')
  assert.equal(pickPack('/social-media-owners/domains', undefined, user([42]), 42, packs).id, 'domains')
})

test('longest accessible prefix wins', () => {
  const general = make('general', ['/social-media-owners'], 'user')
  assert.equal(pickPack(page, undefined, user([42]), 42, [support, general, domains]).id, 'domains')
  assert.equal(pickPack(page, undefined, user([7]), 42, [support, general, domains]).id, 'general')
})

const dashboard = make('dashboard', ['/social-media-owners'], 'user')
const substack = make('substack', [], 'owner', ['SUBSTACK_IMPORT'])
const sectioned = [support, dashboard, substack]
const dash = '/social-media-owners'

test('a section picks the pack declaring it over the page pack', () => {
  assert.equal(pickPack(dash, 'SUBSTACK_IMPORT', user([42]), 42, sectioned).id, 'substack')
})

test('the same page without a section gets the dashboard pack', () => {
  assert.equal(pickPack(dash, undefined, user([42]), 42, sectioned).id, 'dashboard')
})

test('a pack with sections and pages still matches by its pages when no section is sent', () => {
  const both = make('both', ['/social-media-owners/analytics'], 'user', ['X'])
  assert.equal(pickPack('/social-media-owners/analytics', undefined, user([42]), 42, [support, both]).id, 'both')
  assert.equal(pickPack('/feed', undefined, user([42]), 42, [support, both]).id, 'support')
})

test('a section outranks a longer page prefix', () => {
  const deep = make('deep', ['/social-media-owners/analytics/x'], 'user')
  const sec = make('sec', ['/social-media-owners'], 'user', ['S'])
  assert.equal(pickPack('/social-media-owners/analytics/x', 'S', user([1]), 1, [support, deep, sec]).id, 'sec')
})

test('a manager gets dashboard on the domains page, the owner gets domains', () => {
  const d = make('domains', ['/social-media-owners/domains'], 'owner')
  const all = [support, dashboard, d]
  assert.equal(pickPack('/social-media-owners/domains', undefined, user([7]), 42, all).id, 'dashboard')
  assert.equal(pickPack('/social-media-owners/domains', undefined, user([42]), 42, all).id, 'domains')
})

test('section access rules still apply', () => {
  assert.equal(pickPack(dash, 'SUBSTACK_IMPORT', user([7]), 42, sectioned).id, 'dashboard')
  assert.equal(pickPack(dash, 'SUBSTACK_IMPORT', anon, 42, sectioned).id, 'support')
})

test('dashboard pack is complete', () => {
  const d = realPacks.find((p) => p.id === 'dashboard')!
  assert.equal(d.access, 'user')
  assert.deepEqual(d.pages, ['/social-media-owners'])
  for (const lang of ['en', 'kh', 'nl'] as const) {
    assert.ok(d.greeting[lang])
    for (const c of d.chips) assert.ok(c.label[lang] && c.query[lang])
  }
  assert.ok(d.chips.length >= 2 && d.chips.length <= 3)
  for (const link of ['/domains/buy', '/domains/custom', 'menu=SUBSTACK_IMPORT', '/community-settings', '/analytics']) {
    assert.ok(d.guide.includes(link), link)
  }
  assert.match(d.guide, /only for the platform owner/)
})

test('throws without a support pack', () => {
  assert.throws(() => pickPack('/x', undefined, anon, undefined, [domains]))
})

test('support pack is complete', () => {
  const s = realPacks.find((p) => p.id === 'support')!
  assert.equal(s.access, 'anyone')
  assert.deepEqual(s.pages, ['*'])
  for (const lang of ['en', 'kh', 'nl'] as const) {
    assert.ok(s.greeting[lang])
    for (const c of s.chips) assert.ok(c.label[lang] && c.query[lang])
  }
  assert.ok(s.chips.length >= 2 && s.chips.length <= 3)
  assert.ok(s.guide.split(/\s+/).length < 700)
})

const ctxFor = (identity: Identity, page: string) => ({ identity, lang: 'en', page, communityId: 42, conversationId: 'c', owner: 'o' }) as unknown as ToolContext
const realPick = (pg: string, identity: Identity, section?: string) => pickPack(pg, section, identity, 42, realPacks)

test('owner gets domain tools on any dashboard page', () => {
  const owner = user([42])
  const pack = realPick('/social-media-owners/analytics', owner)
  assert.equal(pack.id, 'domains')
  const names = Object.keys(pack.tools!(ctxFor(owner, '/social-media-owners/analytics')))
  for (const n of ['create_domain_order', 'diagnose_custom_domain', 'get_plan_status']) assert.ok(names.includes(n), n)
  for (const n of Object.keys(domainActionApproval)) assert.equal((pack.toolApproval as Record<string, string>)[n], 'user-approval')
})

test('a non-owner gets dashboard without domain tools', () => {
  const manager = user([7])
  const pack = realPick('/social-media-owners/analytics', manager)
  assert.equal(pack.id, 'dashboard')
  assert.ok(!('create_domain_order' in pack.tools!(ctxFor(manager, '/social-media-owners/analytics'))))
  assert.equal(realPick('/social-media-owners/analytics', anon).id, 'support')
})

test('owner on community settings gets migration plus domain tools', () => {
  const owner = user([42])
  const pack = realPick('/social-media-owners/community-settings', owner)
  assert.equal(pack.id, 'migration')
  assert.ok('create_domain_order' in pack.tools!(ctxFor(owner, '/social-media-owners/community-settings')))
  for (const n of Object.keys(domainActionApproval)) assert.equal((pack.toolApproval as Record<string, string>)[n], 'user-approval')
  assert.ok(Object.keys(pack.toolApproval!).length > Object.keys(domainActionApproval).length)
})

test('domains and migration guides stay under the word cap', () => {
  for (const id of ['domains', 'migration']) {
    assert.ok(realPacks.find((p) => p.id === id)!.guide.split(/\s+/).length < 700, id)
  }
})

test('dashboard guide links the plans for users without a platform', () => {
  assert.ok(realPacks.find((p) => p.id === 'dashboard')!.guide.includes('/#subscription-plans'))
})

test('domains guide does not claim it cannot change the platform', () => {
  assert.ok(!realPacks.find((p) => p.id === 'domains')!.guide.includes('cannot see or change the platform'))
})

test('Substack stages go to the migration pack for the owner only', () => {
  assert.equal(pickPack('/social-media-owners', 'SUBSTACK_EMAIL', user([5]), 5, realPacks).id, 'migration')
  assert.equal(pickPack('/social-media-owners', 'SUBSTACK_EMAIL', user([7]), 5, realPacks).id, 'dashboard')
})
