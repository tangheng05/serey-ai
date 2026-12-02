import { test } from 'node:test'
import assert from 'node:assert/strict'
import { discoveryTools, createCommunityCache } from '../src/packs/discovery/tools.ts'
import { support } from '../src/packs/support/pack.ts'
import { makeCtx, json } from './support/ctx.ts'

const opts = { toolCallId: 't', messages: [] } as any
const run = (t: any, input: unknown) => t.execute(input, opts)

const com = (id: number, title: string, extra = {}) => ({ id, title, dns: `c${id}`, icon_url: `i${id}`, is_publish: true, deleted: false, ...extra })
const body = {
  communities: [
    { category_name: 'Cooking', communities: [com(1, 'Pasta Club'), com(2, 'Hidden', { is_publish: false }), com(3, 'Gone', { deleted: true })] },
    { category_name: 'Travel', communities: [com(4, 'Backpackers'), com(5, 'Logo only', { icon_url: undefined, logo_url: 'logo5' })] },
  ],
}
const anon = { identity: { kind: 'anonymous' } } as any

test('filters unpublished and deleted, ranks by topic, falls back to logo', async () => {
  const { ctx, calls } = makeCtx(() => json(body), anon)
  const r: any = await run(discoveryTools(ctx, createCommunityCache()).suggest_communities, { topic: 'Travel' })
  assert.equal(r.topic, 'Travel')
  assert.equal(r.matched, true)
  assert.deepEqual(r.communities.map((c: any) => c.community_id), [4, 5])
  assert.equal(r.communities[0].category, 'Travel')
  assert.equal(r.communities[1].icon_url, 'logo5')
  assert.equal(calls[0].url.pathname, '/api/v2/community/categories/list')
  assert.equal(calls[0].init.headers && (calls[0].init.headers as any).authorization, undefined)
})

test('token overlap matches and results cap at 6', async () => {
  const many = { communities: [{ category_name: 'Misc', communities: Array.from({ length: 9 }, (_, i) => com(i + 10, `Hiking group ${i}`)) }] }
  const { ctx } = makeCtx(() => json(many), anon)
  const r: any = await run(discoveryTools(ctx, createCommunityCache()).suggest_communities, { topic: 'group hiking' })
  assert.equal(r.communities.length, 6)
})

test('caches for 10 minutes per api url', async () => {
  let t = 0
  const cache = createCommunityCache(() => t)
  const a = makeCtx(() => json(body), anon)
  const tool = discoveryTools(a.ctx, cache).suggest_communities
  await run(tool, { topic: 'x' })
  t = 9 * 60_000
  await run(tool, { topic: 'y' })
  assert.equal(a.calls.length, 1)
  t = 11 * 60_000
  await run(tool, { topic: 'y' })
  assert.equal(a.calls.length, 2)
  const b = makeCtx(() => json(body), { ...anon, config: { ...a.ctx.config, sereyApiUrl: 'https://other.test' } })
  await run(discoveryTools(b.ctx, cache).suggest_communities, { topic: 'y' })
  assert.equal(b.calls.length, 1)
})

test('api failure returns an error and support exposes the tool', async () => {
  const { ctx } = makeCtx(() => json({ message: 'down' }, 500), anon)
  const r: any = await run(discoveryTools(ctx, createCommunityCache()).suggest_communities, { topic: 'x' })
  assert.equal(r.error, 'down')
  assert.ok('suggest_communities' in support.tools!(ctx))
  assert.match(support.guide, /suggest_communities/)
})

test('no topic match is flagged as a general pick', async () => {
  const { ctx } = makeCtx(() => json(body), anon)
  const r: any = await run(discoveryTools(ctx, createCommunityCache()).suggest_communities, { topic: 'quantum' })
  assert.equal(r.matched, false)
  assert.ok(r.communities.length > 0)
})

const subsPath = '/api/v2/community-subscriber/list-by-current-user'
const equal = { communities: [{ category_name: 'Music', communities: [com(21, 'Jazz One'), com(22, 'Jazz Two'), com(23, 'Jazz Three')] }] }
const userCtx = (username: string, subs: number[] | 'fail', over = {}) =>
  makeCtx((c) => (c.url.pathname === subsPath ? (subs === 'fail' ? json({ message: 'boom' }, 500) : json({ status: true, community_subscribers: subs.map((community_id) => ({ community_id })) })) : json(equal)),
    { identity: { kind: 'user', username, ownedCommunityIds: [], jwt: `JWT-${username}` } as any, ...over })

test('description is trimmed and returned', async () => {
  const d = { communities: [{ category_name: 'Money', description: 'x'.repeat(300), communities: [com(1, 'A')] }] }
  const { ctx } = makeCtx(() => json(d), anon)
  const r: any = await run(discoveryTools(ctx, createCommunityCache()).suggest_communities, { topic: 'money' })
  assert.equal(r.communities[0].description.length, 200)
  const none = makeCtx(() => json(body), anon)
  const r2: any = await run(discoveryTools(none.ctx, createCommunityCache()).suggest_communities, { topic: 'travel' })
  assert.equal(r2.communities[0].description, null)
})

test('matches on the category description when the title does not mention the topic', async () => {
  const d = {
    communities: [
      { category_name: 'Hobbies', description: 'Games', communities: [com(1, 'Chess')] },
      { category_name: 'Finance', description: 'Bitcoin, crypto and trading', communities: [com(2, 'Coin Talk')] },
    ],
  }
  const { ctx } = makeCtx(() => json(d), anon)
  const r: any = await run(discoveryTools(ctx, createCommunityCache()).suggest_communities, { topic: 'crypto' })
  assert.equal(r.matched, true)
  assert.deepEqual(r.communities.map((c: any) => c.community_id), [2])
})

test('subscribed flag ranks after equal-score unsubscribed and keeps dns', async () => {
  const { ctx, calls } = userCtx('a', [21, 99])
  const r: any = await run(discoveryTools(ctx, createCommunityCache()).suggest_communities, { topic: 'jazz' })
  assert.deepEqual(r.communities.map((c: any) => [c.community_id, c.subscribed]), [[22, false], [23, false], [21, true]])
  assert.equal(r.communities[0].dns, 'c22')
  const sub = calls.find((c) => c.url.pathname === subsPath)!
  assert.equal((sub.init.headers as any).authorization, 'Bearer JWT-a')
})

test('another user does not see the first user subscriptions on a shared cache', async () => {
  const cache = createCommunityCache()
  const ids: Record<string, number[]> = { 'Bearer JWT-a': [21, 22], 'Bearer JWT-b': [] }
  const respond = (c: any) => (c.url.pathname === subsPath
    ? json({ status: true, community_subscribers: (ids[c.init.headers.authorization] ?? []).map((community_id) => ({ community_id })) })
    : json(equal))
  const a = makeCtx(respond, { identity: { kind: 'user', username: 'a', ownedCommunityIds: [], jwt: 'JWT-a' } as any })
  const b = makeCtx(respond, { identity: { kind: 'user', username: 'b', ownedCommunityIds: [], jwt: 'JWT-b' } as any })
  const ra: any = await run(discoveryTools(a.ctx, cache).suggest_communities, { topic: 'jazz' })
  const rb: any = await run(discoveryTools(b.ctx, cache).suggest_communities, { topic: 'jazz' })
  assert.equal(ra.communities.filter((c: any) => c.subscribed).length, 2)
  assert.ok(rb.communities.every((c: any) => c.subscribed === false))
  const reads = (x: any) => x.calls.filter((c: any) => c.url.pathname === subsPath).length
  assert.equal(reads(a) + reads(b), 2)
})

test('anonymous makes one fetch and has no subscribed key', async () => {
  const { ctx, calls } = makeCtx(() => json(equal), anon)
  const r: any = await run(discoveryTools(ctx, createCommunityCache()).suggest_communities, { topic: 'jazz' })
  assert.equal(calls.length, 1)
  assert.ok(r.communities.every((c: any) => !('subscribed' in c)))
})

test('failing subscriptions read still returns communities without subscribed', async () => {
  const { ctx } = userCtx('a', 'fail')
  const r: any = await run(discoveryTools(ctx, createCommunityCache()).suggest_communities, { topic: 'jazz' })
  assert.equal(r.communities.length, 3)
  assert.ok(r.communities.every((c: any) => !('subscribed' in c)))
})

test('odd child_communities values do not break suggestions', async () => {
  const odd = { communities: [{ category_name: 'Tech', communities: [com(1, 'Tech One', { child_communities: { x: 1 } }), com(2, 'Tech Two', { child_communities: ['3', null] })] }] }
  const { ctx } = makeCtx(() => json(odd), anon)
  const r: any = await run(discoveryTools(ctx, createCommunityCache()).suggest_communities, { topic: 'tech' })
  assert.deepEqual(r.communities.map((c: any) => c.community_id), [1, 2])
})
