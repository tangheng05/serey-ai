import { test } from 'node:test'
import assert from 'node:assert/strict'
import { trendingTools } from '../src/tools/trending.ts'
import { createMarketCache } from '../src/packs/market/tools.ts'
import { support } from '../src/packs/support/pack.ts'
import { dashboard } from '../src/packs/dashboard/pack.ts'
import { writing } from '../src/packs/writing/pack.ts'
import { migration } from '../src/packs/migration/pack.ts'
import { makeCtx, json } from './support/ctx.ts'

const opts = { toolCallId: 't', messages: [] } as any
const run = (t: any, input: unknown = {}) => t.execute(input, opts)
const anon = { identity: { kind: 'anonymous' }, communityId: undefined } as any

const post = (n: number, over: any = {}) => ({
  id: n, author: `writer${n}`, permlink: `post-${n}`, title: `Post ${n}`, description: 'BODY SECRET', short_desc: 'BODY SECRET',
  community_title: 'Cambodia', publish_date: '2026-11-30T10:00:00Z', image_url: ['https://img.test/a.jpg'], voters: ['x'], author_image_url: 'x', ...over,
})
const episode = (n: number, over: any = {}) => ({
  id: n, author: `host${n}`, title: `Episode ${n}`, description: 'BODY SECRET', content_url: 'https://media.test/secret.mp3',
  thumbnail_url: 'https://img.test/t.jpg', published_at: '2026-11-29T00:00:00Z', ...over,
})

const router = (c: { url: URL }) => {
  const p = c.url.pathname.replace('/api/v2', '')
  if (p === '/serey-web/list-by-trending') return json({ posts: [post(1), post(2, { image_url: [] }), { ...post(3), permlink: '../x' }, ...[4, 5, 6, 7, 8].map((n) => post(n))] })
  if (p === '/serey-web/list-by-hot') return json({ posts: [post(9)] })
  if (p === '/podcast/list') return json({ podcasts: [episode(1), episode(2, { thumbnail_url: 'javascript:x' })] })
  return json({ message: 'nope' }, 500)
}
const setup = (over: any = anon, now = () => 0) => {
  const m = makeCtx(router, over)
  return { ...m, tools: trendingTools(m.ctx, createMarketCache(now)) as any }
}

test('trending_posts whitelists fields, builds links and calls anonymously for the whole site', async () => {
  const { tools, calls } = setup({})
  const r: any = await run(tools.trending_posts)
  assert.ok(!JSON.stringify(calls[0].init.headers).includes('JWT'))
  assert.equal(calls[0].url.searchParams.get('community_id'), null)
  assert.equal(r.posts.length, 6)
  assert.deepEqual(r.posts[0], {
    title: 'Post 1', author: 'writer1', platform: 'Cambodia', date: '2026-11-30', image_url: 'https://img.test/a.jpg', url: '/authors/writer1/post-1', premium: false,
  })
  assert.equal(r.posts[1].image_url, null)
  assert.doesNotMatch(JSON.stringify(r), /BODY SECRET|voters|\.\./)
})

test('trending_posts marks members-only posts (type 2 or 3)', async () => {
  const m = makeCtx(() => json({ posts: [post(1, { type: 1 }), post(2, { type: 2 }), post(3, { type: '3' }), post(4, { is_premium_locked: true })] }), anon)
  const tools = trendingTools(m.ctx, createMarketCache(() => 0)) as any
  const r: any = await run(tools.trending_posts)
  assert.deepEqual(r.posts.map((p: any) => p.premium), [false, true, true, true])
})

test('trending_posts hot kind, limit and platform scope', async () => {
  const { tools, calls } = setup({ communityId: 42 })
  assert.equal((await run(tools.trending_posts, { kind: 'hot' }) as any).posts[0].title, 'Post 9')
  assert.equal((await run(tools.trending_posts, { limit: 2 }) as any).posts.length, 2)
  await run(tools.trending_posts, { scope: 'platform', limit: 1 })
  assert.equal(calls.at(-1)!.url.searchParams.get('community_id'), '42')
})

test('list_podcasts is global by default, hides media urls and bad images', async () => {
  const { tools, calls } = setup({})
  const r: any = await run(tools.list_podcasts)
  assert.equal(calls[0].url.searchParams.get('visible_in'), 'global')
  assert.deepEqual(r.podcasts[0], { title: 'Episode 1', author: 'host1', date: '2026-11-29', image_url: 'https://img.test/t.jpg', url: '/podcast?episode=1' })
  assert.equal(r.podcasts[1].image_url, null)
  assert.doesNotMatch(JSON.stringify(r), /BODY SECRET|secret\.mp3/)
})

test('results are cached for five minutes', async () => {
  let t = 0
  const { tools, calls } = setup({}, () => t)
  await run(tools.trending_posts)
  t = 4 * 60 * 1000
  await run(tools.trending_posts)
  assert.equal(calls.length, 1)
  t = 6 * 60 * 1000
  await run(tools.trending_posts)
  assert.equal(calls.length, 2)
})

test('an API failure becomes a tool error', async () => {
  const m = makeCtx(() => json({ message: 'down' }, 500), anon)
  const tools = trendingTools(m.ctx, createMarketCache()) as any
  assert.deepEqual(await run(tools.trending_posts), { error: 'down' })
  assert.deepEqual(await run(tools.list_podcasts), { error: 'down' })
})

test('every pack has both tools', () => {
  const ctx = makeCtx(() => json({})).ctx
  for (const p of [support, dashboard, migration, writing]) {
    const n = Object.keys(p.tools!(ctx))
    assert.ok(n.includes('trending_posts') && n.includes('list_podcasts'), p.id)
  }
})
