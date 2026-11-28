import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pickPack } from '../src/packs/pick.ts'
import { packs as realPacks } from '../src/packs/index.ts'
import type { Pack } from '../src/packs/types.ts'
import type { Identity } from '../src/auth/identity.ts'

const text = { en: '', kh: '', nl: '' }
const make = (id: string, pages: string[], access: Pack['access']): Pack => ({
  id, pages, access, greeting: text, chips: [], guide: '',
})
const support = make('support', ['*'], 'anyone')
const domains = make('domains', ['/social-media-owners/domains'], 'owner')
const packs = [support, domains]

const anon: Identity = { kind: 'anonymous', ip: '1.1.1.1' }
const user = (ids: number[]): Identity => ({ kind: 'user', username: 'a', ownedCommunityIds: ids, jwt: 'j' })
const page = '/social-media-owners/domains/buy'

test('owner of the community gets the domains pack', () => {
  assert.equal(pickPack(page, user([42]), 42, packs).id, 'domains')
})

test('anonymous falls back to support', () => {
  assert.equal(pickPack(page, anon, 42, packs).id, 'support')
})

test('user who does not own the community falls back to support', () => {
  assert.equal(pickPack(page, user([7]), 42, packs).id, 'support')
})

test('owner access needs a communityId', () => {
  assert.equal(pickPack(page, user([42]), undefined, packs).id, 'support')
})

test('unrelated page gets support', () => {
  assert.equal(pickPack('/feed', user([42]), 42, packs).id, 'support')
})

test('prefix matches whole path segments only', () => {
  assert.equal(pickPack('/social-media-owners/domainsX', user([42]), 42, packs).id, 'support')
  assert.equal(pickPack('/social-media-owners/domains', user([42]), 42, packs).id, 'domains')
})

test('longest accessible prefix wins', () => {
  const general = make('general', ['/social-media-owners'], 'user')
  assert.equal(pickPack(page, user([42]), 42, [support, general, domains]).id, 'domains')
  assert.equal(pickPack(page, user([7]), 42, [support, general, domains]).id, 'general')
})

test('throws without a support pack', () => {
  assert.throws(() => pickPack('/x', anon, undefined, [domains]))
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
  assert.ok(s.guide.split(/\s+/).length < 600)
})
