import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { MockLanguageModelV4 } from 'ai/test'
import { createApp } from '../src/app.ts'
import { loadConfig } from '../src/config.ts'
import { createDb, type Db } from '../src/db/client.ts'
import { migrate } from '../src/db/migrate.ts'
import { loadConversation } from '../src/db/conversations.ts'
import { grantConsent, hasConsent, revokeConsent } from '../src/db/consent.ts'
import { platformOverviewTools, withConsentApproval } from '../src/tools/platform-overview.ts'
import { dashboard } from '../src/packs/dashboard/pack.ts'
import { domains } from '../src/packs/domains/pack.ts'
import { support } from '../src/packs/support/pack.ts'
import { makeCtx, json } from './support/ctx.ts'

const url = process.env.TEST_DATABASE_URL
const skip = url ? false : 'TEST_DATABASE_URL not set (docker compose up -d db)'
const db: Db = url ? createDb(url) : ({} as Db)

before(async () => {
  if (url) await migrate(db)
})
after(() => (url ? db.end() : undefined))

const opts = { toolCallId: 't', messages: [] } as any
const run = async (t: any, input: unknown) => t.execute(await t.inputSchema.parse(input), opts)

const DASH = {
  subscribers: {
    totals: { total: 120, free_subscribers: 100, paid_subscribers: 20, has_paid_tier: true },
    change: { gained: 15, lost: 3 },
    emails: ['leak@example.com'],
    list: [{ email: 'leak2@example.com', username: 'bob' }],
  },
  revenue: { totals: { this_month: 55, mrr: 60, all_time: 900 }, payouts: { available: 1 }, unmapped_currencies: [] },
  top_posts: { posts: [{ title: 'Fallback', views: null, author: 'leak3@example.com' }] },
  email: { totals: { sent: 5 } },
}
const POSTS = { posts: [1, 2, 3, 4, 5, 6].map((n) => ({ title: `Post\n${n}`, views: n * 10, subscribers_gained: n, author: 'x@y.co', permlink: `p${n}` })) }
const OVERVIEW = { enabled: true, totals: { visits: 900, unique_visitors: 400, pageviews: 2000, bounce_rate: '40%' }, community: { id: 42, dns: 'a.b' } }

function api(over: Record<string, () => Response> = {}) {
  return (c: { url: URL }) => {
    const p = c.url.pathname
    const hit = Object.entries(over).find(([k]) => p.endsWith(k))
    if (hit) return hit[1]()
    if (p.endsWith('/creator-stats/dashboard')) return json(DASH)
    if (p.endsWith('/creator-stats/top-posts')) return json(POSTS)
    if (p.endsWith('/analytics/creator/overview')) return json(OVERVIEW)
    return json({})
  }
}

function setup(over: Record<string, () => Response> = {}, ctxOver: Record<string, unknown> = {}) {
  const username = `u-${randomUUID()}`
  const made = makeCtx(api(over), {
    db,
    conversationId: randomUUID(),
    owner: `user:${username}`,
    platformTitle: 'Dara Blog',
    identity: { kind: 'user', username, ownedCommunityIds: [42], jwt: 'JWT' },
    ...ctxOver,
  } as any)
  return { username, ...made, tools: platformOverviewTools(made.ctx) as any }
}

test('consent rows are per username, community and scope; revoke only touches own', { skip }, async () => {
  const a = `u-${randomUUID()}`
  const b = `u-${randomUUID()}`
  await grantConsent(db, a, 42, 'platform_stats')
  await grantConsent(db, a, 42, 'platform_stats')
  assert.equal(await hasConsent(db, a, 42, 'platform_stats'), true)
  assert.equal(await hasConsent(db, a, 43, 'platform_stats'), false)
  assert.equal(await hasConsent(db, b, 42, 'platform_stats'), false)
  assert.equal(await revokeConsent(db, b, 42, 'platform_stats'), false)
  assert.equal(await hasConsent(db, a, 42, 'platform_stats'), true)
  const rows = await db`select 1 from data_consent where username = ${a}`
  assert.equal(rows.length, 1)
  assert.equal(await revokeConsent(db, a, 42, 'platform_stats'), true)
  assert.equal(await hasConsent(db, a, 42, 'platform_stats'), false)
})

test('non-owner gets a plain error and no stats call is made', { skip }, async () => {
  const { tools, calls } = setup({}, { identity: { kind: 'user', username: 'x', ownedCommunityIds: [7], jwt: 'J' } })
  const out = await run(tools.platform_overview, {})
  assert.deepEqual(out, { error: 'Only the owner of this platform can see its stats.' })
  assert.equal(calls.length, 0)
  assert.equal(await hasConsent(db, 'x', 42, 'platform_stats'), false)
})

test('tools exist only for signed-in users and in the owner packs', () => {
  const anon = makeCtx(() => json({}), { identity: { kind: 'anonymous', ip: 'x' } }).ctx
  const user = makeCtx(() => json({})).ctx
  assert.deepEqual(Object.keys(platformOverviewTools(anon)), [])
  for (const p of [dashboard, domains, support]) {
    assert.ok(!('platform_overview' in p.tools!(anon)), p.id)
    assert.ok('platform_overview' in p.tools!(user) && 'revoke_platform_access' in p.tools!(user), p.id)
  }
})

test('output is whitelisted: counts, titles and views only, max 5 posts, no emails', { skip }, async () => {
  const { tools } = setup()
  const out = await run(tools.platform_overview, {})
  assert.deepEqual(out, {
    period_days: 30,
    platform: 'Dara Blog',
    subscribers: { total: 120, free: 100, paid: 20, new: 15, lost: 3 },
    visits: { visits: 900, unique_visitors: 400, pageviews: 2000 },
    top_posts: [1, 2, 3, 4, 5].map((n) => ({ title: `Post ${n}`, views: n * 10, subscribers_gained: n })),
    earnings: { currency: 'USD', this_month: 55, recurring_monthly: 60, all_time: 900 },
    analytics_url: '/social-media-owners/analytics',
  })
  assert.ok(!/@|leak|bob/.test(JSON.stringify(out)))
})

test('no earnings without paid memberships; period goes to serey-api', { skip }, async () => {
  const noPaid = { ...DASH, subscribers: { ...DASH.subscribers, totals: { ...DASH.subscribers.totals, has_paid_tier: false } } }
  const { tools, calls } = setup({ '/creator-stats/dashboard': () => json(noPaid) })
  const out = await run(tools.platform_overview, { days: 7 })
  assert.ok(!('earnings' in out))
  assert.equal(out.period_days, 7)
  const q = (p: string) => calls.find((c) => c.url.pathname.endsWith(p))!.url.searchParams
  assert.equal(q('/creator-stats/dashboard').get('days'), '7')
  assert.equal(q('/creator-stats/dashboard').get('community_id'), '42')
  assert.equal(q('/analytics/creator/overview').get('date'), 'last7')
})

test('partial data names what is missing', { skip }, async () => {
  const { tools } = setup({
    '/analytics/creator/overview': () => json({ enabled: false, message: 'off' }),
    '/creator-stats/top-posts': () => json({ message: 'slow' }, 500),
  })
  const out = await run(tools.platform_overview, {})
  assert.deepEqual(out.missing, ['visits', 'post_views'])
  assert.equal(out.visits, null)
  assert.deepEqual(out.top_posts, [{ title: 'Fallback', views: null, subscribers_gained: null }])
})

test('serey-api failure gives a plain error', { skip }, async () => {
  const fail = () => json({ message: 'boom secret' }, 500)
  const { tools } = setup({ '/creator-stats/dashboard': fail, '/analytics/creator/overview': fail, '/creator-stats/top-posts': fail })
  const out = await run(tools.platform_overview, {})
  assert.match(out.error, /could not load/i)
  assert.ok(!JSON.stringify(out).includes('secret'))
})

test('approval gate: owner needs approval until consent exists; others and non-owners never', { skip }, async () => {
  const { ctx, username } = setup()
  const gate = async (c = ctx) => ((withConsentApproval(undefined, c) as any).platform_overview as () => Promise<unknown>)()
  assert.equal(await gate(), 'user-approval')
  await grantConsent(db, username, 42, 'platform_stats')
  assert.equal(await gate(), undefined)
  await revokeConsent(db, username, 42, 'platform_stats')
  assert.equal(await gate(), 'user-approval')
  const other = setup({}, { communityId: 43, identity: { kind: 'user', username, ownedCommunityIds: [42], jwt: 'J' } }).ctx
  assert.equal(await gate(other), undefined)
  const anon = makeCtx(() => json({}), { identity: { kind: 'anonymous', ip: 'x' } }).ctx
  assert.equal(withConsentApproval({ a: 'user-approval' } as any, anon) !== undefined, true)
  assert.equal((withConsentApproval({ a: 'user-approval' } as any, anon) as any).platform_overview, undefined)
})

// End to end through the chat route: approval request, then consent stored, then no approval.
const usage = {
  inputTokens: { total: 3, noCache: 1, cacheRead: 2, cacheWrite: undefined },
  outputTokens: { total: 10, text: 10, reasoning: undefined },
}
const finish = (reason: 'stop' | 'tool-calls') => ({ type: 'finish', finishReason: { unified: reason, raw: undefined }, logprobs: undefined, usage })
const toolTurn = (name: string, input: unknown) => [{ type: 'tool-call', toolCallId: `c-${randomUUID()}`, toolName: name, input: JSON.stringify(input) }, finish('tool-calls')]
const textTurn = (t: string) => [{ type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: t }, { type: 'text-end', id: 't' }, finish('stop')]

function scripted(...turns: unknown[][]) {
  let n = 0
  return new MockLanguageModelV4({
    doStream: async () => {
      const chunks = turns[Math.min(n++, turns.length - 1)]
      return { stream: new ReadableStream({ start(c) { for (const x of chunks) c.enqueue(x as never); c.close() } }) }
    },
  })
}

const config = loadConfig({
  SERVICE_KEY: 'svc',
  XAI_API_KEY: 'xai',
  SEREY_API_URL: 'http://serey.test',
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  TOOL_APPROVAL_SECRET: 'x'.repeat(32),
  STREAM_SMOOTH_DELAY_MS: '0',
})

test('chat flow: first call asks, approval stores consent, second call runs, revoke asks again', { skip }, async () => {
  const name = `o${randomUUID().slice(0, 8)}`
  const fetchApi = (async (input: string, init: RequestInit) => {
    const u = new URL(String(input))
    if (u.pathname.endsWith('/permission-by-current-user')) return Response.json({ community_owner: { owned_ids: [42] } })
    if (u.pathname.endsWith('/auth/authenticated')) return Response.json({ account: { name } })
    return api()({ url: u })
  }) as unknown as typeof fetch
  const model = scripted(toolTurn('platform_overview', {}), textTurn('Here you go.'), toolTurn('platform_overview', { days: 7 }), textTurn('Again.'), toolTurn('revoke_platform_access', {}), textTurn('Revoked.'), toolTurn('platform_overview', {}), textTurn('Asked.'))
  const app = createApp({ config, db, fetch: fetchApi, model: () => model })
  const headers = { 'content-type': 'application/json', 'x-service-key': 'svc', authorization: `Bearer jwt-${name}` }
  const post = (b: unknown) => app.request('/v1/chat', { method: 'POST', headers, body: JSON.stringify(b) })
  const id = randomUUID()
  const msg = (t: string) => ({ id: randomUUID(), role: 'user', parts: [{ type: 'text', text: t }] })
  const base = { id, page: '/social-media-owners', lang: 'en', communityId: 42 }
  const pending = async () => (await loadConversation(db, id, `user:${name}`))!.at(-1)!.parts.find((p: any) => p.state === 'approval-requested') as any

  await (await post({ ...base, message: msg('how is my community doing?') })).text()
  const part = await pending()
  assert.equal(part.type, 'tool-platform_overview')
  assert.equal(part.input.community_id, 42)
  assert.equal(typeof part.input.platform_title, 'string')
  assert.equal(await hasConsent(db, name, 42, 'platform_stats'), false)

  const res = await post({ ...base, approvals: [{ id: part.approval.id, approved: true }] })
  assert.match(await res.text(), /Here you go/)
  assert.equal(await hasConsent(db, name, 42, 'platform_stats'), true)

  await (await post({ ...base, message: msg('and last week?') })).text()
  assert.equal(await pending(), undefined)

  await (await post({ ...base, message: msg('stop reading my stats') })).text()
  assert.equal(await hasConsent(db, name, 42, 'platform_stats'), false)

  await (await post({ ...base, message: msg('how is it now?') })).text()
  assert.equal((await pending()).type, 'tool-platform_overview')
})

test('declining stores no consent', { skip }, async () => {
  const name = `o${randomUUID().slice(0, 8)}`
  const fetchApi = (async (input: string) => {
    const u = new URL(String(input))
    if (u.pathname.endsWith('/permission-by-current-user')) return Response.json({ community_owner: { owned_ids: [42] } })
    if (u.pathname.endsWith('/auth/authenticated')) return Response.json({ account: { name } })
    return api()({ url: u })
  }) as unknown as typeof fetch
  const model = scripted(toolTurn('platform_overview', {}), textTurn('Ok, see Analytics.'))
  const app = createApp({ config, db, fetch: fetchApi, model: () => model })
  const headers = { 'content-type': 'application/json', 'x-service-key': 'svc', authorization: `Bearer jwt-${name}` }
  const post = (b: unknown) => app.request('/v1/chat', { method: 'POST', headers, body: JSON.stringify(b) })
  const id = randomUUID()
  const base = { id, page: '/social-media-owners', lang: 'en', communityId: 42 }
  await (await post({ ...base, message: { id: randomUUID(), role: 'user', parts: [{ type: 'text', text: 'stats?' }] } })).text()
  const part = (await loadConversation(db, id, `user:${name}`))!.at(-1)!.parts.find((p: any) => p.state === 'approval-requested') as any
  await (await post({ ...base, approvals: [{ id: part.approval.id, approved: false }] })).text()
  assert.equal(await hasConsent(db, name, 42, 'platform_stats'), false)
})

function chatApp(name: string, owned: number[], titles: (string | undefined)[], model: MockLanguageModelV4) {
  let n = 0
  const fetchApi = (async (input: string) => {
    const u = new URL(String(input))
    if (u.pathname.endsWith('/permission-by-current-user')) return Response.json({ community_owner: { owned_ids: owned } })
    if (u.pathname.endsWith('/auth/authenticated')) return Response.json({ account: { name } })
    if (u.pathname.endsWith('/community/categories/list')) {
      const title = titles[Math.min(n++, titles.length - 1)]
      if (title === undefined) return new Response('{}', { status: 500 })
      return Response.json({ communities: [{ category_name: 'c', communities: owned.map((id) => ({ id, title: `${title} ${id}`, is_publish: true })) }] })
    }
    return api()({ url: u })
  }) as unknown as typeof fetch
  const app = createApp({ config: { ...config, sereyApiUrl: `http://${name}.test` }, db, fetch: fetchApi, model: () => model })
  const headers = { 'content-type': 'application/json', 'x-service-key': 'svc', authorization: `Bearer jwt-${name}` }
  return (b: unknown) => app.request('/v1/chat', { method: 'POST', headers, body: JSON.stringify(b) })
}

const ask = (id: string, communityId: number) => ({
  id, page: '/social-media-owners', lang: 'en', communityId,
  message: { id: randomUUID(), role: 'user', parts: [{ type: 'text', text: 'stats?' }] },
})
const pendingOf = async (id: string, name: string) =>
  (await loadConversation(db, id, `user:${name}`))!.at(-1)!.parts.find((p: any) => p.state === 'approval-requested') as any

test('approval still works when the platform title differs on resume', { skip }, async () => {
  const name = `o${randomUUID().slice(0, 8)}`
  const model = scripted(toolTurn('platform_overview', {}), textTurn('Done.'))
  const post = chatApp(name, [42], ['Old', undefined], model)
  const id = randomUUID()
  await (await post(ask(id, 42))).text()
  const part = await pendingOf(id, name)
  assert.match(part.input.platform_title, /^Old/)
  const res = await post({ id, page: '/social-media-owners', lang: 'en', communityId: 42, approvals: [{ id: part.approval.id, approved: true }] })
  assert.equal(res.status, 200)
  assert.match(await res.text(), /Done/)
  assert.equal(await hasConsent(db, name, 42, 'platform_stats'), true)
})

test('approval for one platform cannot be resumed on another', { skip }, async () => {
  const name = `o${randomUUID().slice(0, 8)}`
  const model = scripted(toolTurn('platform_overview', {}), textTurn('Done.'))
  const post = chatApp(name, [42, 43], ['T'], model)
  const id = randomUUID()
  await (await post(ask(id, 42))).text()
  const part = await pendingOf(id, name)
  const res = await post({ id, page: '/social-media-owners', lang: 'en', communityId: 43, approvals: [{ id: part.approval.id, approved: true }] })
  assert.ok(res.status >= 400 || !/Done/.test(await res.text()))
  assert.equal(await hasConsent(db, name, 42, 'platform_stats'), false)
  assert.equal(await hasConsent(db, name, 43, 'platform_stats'), false)
})

test('a function approval policy is still gated for platform_overview', { skip }, async () => {
  const { ctx } = setup()
  const wrapped = withConsentApproval((() => 'not-applicable') as any, ctx) as any
  assert.equal(typeof wrapped, 'function')
  assert.equal(await wrapped({ toolCall: { toolName: 'platform_overview' } }), 'user-approval')
  assert.equal(await wrapped({ toolCall: { toolName: 'other' } }), 'not-applicable')
})

test('a stored approval input validates when the title lookup changed, but not for another community', () => {
  const a = platformOverviewTools(makeCtx(() => json({}), { platformTitle: 'A' } as any).ctx) as any
  const stored = a.platform_overview.inputSchema.parse({})
  assert.equal(stored.platform_title, 'A')
  const b = platformOverviewTools(makeCtx(() => json({}), { platformTitle: undefined } as any).ctx) as any
  assert.deepEqual(b.platform_overview.inputSchema.parse(stored), stored)
  const other = platformOverviewTools(makeCtx(() => json({}), { communityId: 43, identity: { kind: 'user', username: 'a', ownedCommunityIds: [42, 43], jwt: 'J' } } as any).ctx) as any
  assert.throws(() => other.platform_overview.inputSchema.parse(stored))
})
