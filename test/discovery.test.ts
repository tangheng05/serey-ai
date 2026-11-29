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
