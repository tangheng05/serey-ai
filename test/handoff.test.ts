import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handoffTools } from '../src/packs/support/handoff.ts'
import { support } from '../src/packs/support/pack.ts'
import { makeCtx } from './support/ctx.ts'

const opts = { toolCallId: 't', messages: [] } as any
const call = async (over: any, request: string) => {
  const { ctx } = makeCtx(() => new Response('{}'), over)
  return (handoffTools(ctx) as any).open_domains_assistant.execute({ request }, opts)
}
const user = (owned: number[], communityId?: number) => ({ identity: { kind: 'user', username: 'a', ownedCommunityIds: owned, jwt: 'J' }, communityId })

test('anonymous gets no handoff tool', () => {
  const { ctx } = makeCtx(() => new Response('{}'), { identity: { kind: 'anonymous' } } as any)
  assert.deepEqual(handoffTools(ctx), {})
})

test('owner of the current community gets its id', async () => {
  const r = await call(user([42], 42), 'buy a domain')
  assert.equal(r.url, '/social-media-owners/domains?assistant=buy%20a%20domain&communityId=42')
})

test('falls back to the first owned community when on one not owned', async () => {
  const r = await call(user([7], 42), 'x')
  assert.match(r.url, /communityId=7$/)
})

test('request is url-encoded', async () => {
  const r = await call(user([1], 1), 'ដែន &# x')
  const q = new URL(r.url, 'https://x').searchParams
  assert.equal(q.get('assistant'), 'ដែន &# x')
  assert.equal(q.get('communityId'), '1')
})

test('request is cut to 500 characters', async () => {
  const { ctx } = makeCtx(() => new Response('{}'), user([1], 1) as any)
  const t = (handoffTools(ctx) as any).open_domains_assistant
  const r = await t.execute({ request: 'a'.repeat(2000) }, opts)
  assert.equal(new URL(r.url, 'https://x').searchParams.get('assistant')!.length, 500)
})

test('user with no platforms gets the error and no url', async () => {
  const r = await call(user([], undefined), 'x')
  assert.deepEqual(r, { error: 'Domains are for platform owners. You can start a platform from the plans page.' })
})

test('support pack exposes the tool to signed-in users', () => {
  const { ctx } = makeCtx(() => new Response('{}'))
  assert.ok('open_domains_assistant' in support.tools!(ctx))
})

const withList = (url: string, over: any, respond: () => Response) => makeCtx(respond, { ...over, config: { sereyApiUrl: url, sereyApiTokenHeader: 'authorization' } as any })
const cats = { communities: [{ category_name: 'x', communities: [{ id: 7, title: 'My Blog', dns: null, is_publish: false }] }] }

test('success names the platform that gets the handoff', async () => {
  const { ctx } = withList('https://h1.test', user([7], 42), () => new Response(JSON.stringify(cats)))
  const r = await (handoffTools(ctx) as any).open_domains_assistant.execute({ request: 'x' }, opts)
  assert.equal(r.platform, 'My Blog')
  assert.match(r.url, /communityId=7$/)
})

test('platform lookup failure still returns the url', async () => {
  const { ctx } = withList('https://h2.test', user([7], 42), () => new Response('{}', { status: 500 }))
  const r = await (handoffTools(ctx) as any).open_domains_assistant.execute({ request: 'x' }, opts)
  assert.deepEqual(Object.keys(r), ['url'])
})
