import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { linkCheck, migrationReadTools } from '../src/packs/migration/tools.ts'
import { domains } from '../src/packs/domains/pack.ts'
import { makeCtx, json } from './support/ctx.ts'

const opts = { toolCallId: 't', messages: [] } as any
const run = async (t: any) => t.execute(await t.inputSchema.parse({}), opts)

const IMPORT = { id: 1, community_id: 42, status: 'completed', sample_slugs: ['ghosts'] }
const LIVE = { domain: 'news.writer.com', is_primary: true, domain_status: 'active', ssl_status: 'active' }
const realIsPublic = linkCheck.isPublic
afterEach(() => { linkCheck.isPublic = realIsPublic })

function setup(domainsList: unknown[], site: (path: string) => Response) {
  linkCheck.isPublic = async () => true
  const { ctx, calls } = makeCtx((c) => {
    if (c.url.host === 'api.test') {
      if (c.url.pathname.endsWith('/substack-import/status')) return json({ substack_import: IMPORT })
      if (c.url.pathname.endsWith('/community/custom-domains')) return json({ domains: domainsList })
      return json({}, 404)
    }
    return site(c.url.pathname)
  })
  return { tools: migrationReadTools(ctx), calls }
}

const redirect = (to: string, status = 308) => new Response(null, { status, headers: { location: to } })

test('test_old_links reports where each old link lands', async () => {
  const { tools, calls } = setup([LIVE], (path) => {
    if (path === '/p/ghosts') return redirect('/authors/a/ghosts-substack')
    if (path === '/archive') return redirect('/blog/new', 307)
    if (path === '/feed') return new Response('<rss/>', { headers: { 'content-type': 'application/rss+xml' } })
    return new Response(null, { status: 404 })
  })
  const out = await run(tools.test_old_links)
  assert.equal(out.all_working, true)
  assert.deepEqual(out.results.map((r: any) => r.url), ['https://news.writer.com/p/ghosts', 'https://news.writer.com/archive', 'https://news.writer.com/feed'])
  assert.equal(out.results[0].lands_on, 'https://news.writer.com/authors/a/ghosts-substack')
  assert.equal(out.results[0].permanent, true)
  const site = calls.filter((c) => c.url.host === 'news.writer.com')
  assert.ok(site.every((c) => c.init.redirect === 'manual'))
})

test('test_old_links flags a link that still lands on Substack', async () => {
  const { tools } = setup([LIVE], (path) => (path === '/feed' ? new Response('<rss/>', { headers: { 'content-type': 'text/xml' } }) : redirect('https://writer.substack.com/p/ghosts', 301)))
  const out = await run(tools.test_old_links)
  assert.equal(out.all_working, false)
  assert.equal(out.results[0].works, false)
})

test('test_old_links never fetches a domain that is not live, or not public', async () => {
  const pending = setup([{ ...LIVE, ssl_status: 'pending' }], () => { throw new Error('fetched') })
  assert.match((await run(pending.tools.test_old_links)).error, /No connected domain is live/)

  const priv = setup([LIVE], () => { throw new Error('fetched') })
  linkCheck.isPublic = async () => false
  const out = await run(priv.tools.test_old_links)
  assert.equal(out.results[0].works, false)
  assert.ok(!priv.calls.some((c) => c.url.host === 'news.writer.com'))
})

test('isPublic refuses IP literals and private addresses', async () => {
  assert.equal(await linkCheck.isPublic('127.0.0.1'), false)
  assert.equal(await linkCheck.isPublic('localhost'), false)
})

test('the domains page can check a Substack import and test old links', () => {
  const { ctx } = makeCtx(() => json({}))
  const tools = domains.tools!(ctx)
  assert.ok('substack_import_status' in tools && 'test_old_links' in tools)
})
