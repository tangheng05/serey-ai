import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Db } from '../src/db/client.ts'
import { migration } from '../src/packs/migration/pack.ts'
import { packs } from '../src/packs/index.ts'
import { pickPack } from '../src/packs/pick.ts'
import { MIGRATION_ACTIONS, migrationActionApproval, migrationActionTools, migrationReadTools } from '../src/packs/migration/tools.ts'
import { domainActionApproval } from '../src/packs/domains/tools/actions.ts'
import { makeCtx, json } from './support/ctx.ts'

const opts = { toolCallId: 't', messages: [] } as any
const run = async (t: any, input: unknown = {}) => t.execute(await t.inputSchema.parse(input), opts)

const owner = { kind: 'user', username: 'a', ownedCommunityIds: [42], jwt: 'j' } as const

const IMPORT = {
  id: 1, community_id: 42, status: 'COMPLETED',
  posts: { counts: { total: 10 } }, subscribers: { counts: { total: 5 } },
  media_items: [{ id: 1, kind: 'image', title: 'a', stage: 'done', percent: 100 }], last_error: null,
  chain_status: 'DONE', campaign_status: 'DRAFT', billing_paused_at: '2026-12-08T00:00:00Z', source_domain: 'www.writer.com',
}
const CAMPAIGN = { campaign: { status: 'DRAFT', can_start: true, blockers: [] } }

function setup(over: { imp?: unknown; campaign?: unknown; write?: Response } = {}, ctxOver = {}) {
  const rows: unknown[][] = []
  const db = Object.assign((_: TemplateStringsArray, ...v: unknown[]) => { rows.push(v); return Promise.resolve([]) }, { json: (v: unknown) => v }) as unknown as Db
  const { ctx, calls } = makeCtx(
    (c) => {
      const p = c.url.pathname.replace('/api/v2/substack-import', '')
      if (c.init.method !== 'GET') return over.write ?? json({})
      if (p === '/status') return json({ substack_import: 'imp' in over ? over.imp : IMPORT })
      if (p === '/campaign') return json(over.campaign ?? CAMPAIGN)
      if (p === '/campaign/preview') return json({ free: { subject: 'We moved', html: '' }, paid: { subject: 'p', html: '' } })
      if (p === '/report') return json({ report: { posts: 10 }, problems: ['one'] })
      return json({}, 404)
    },
    { db, conversationId: 'conv-1', owner: 'user:a', ...ctxOver },
  )
  return { read: migrationReadTools(ctx), act: migrationActionTools(ctx), calls, rows, writes: () => calls.filter((c) => c.init.method !== 'GET') }
}

test('pack matches the community settings page and the section, for owners only', () => {
  const pick = (page: string, section?: string, id: any = owner, cid: number | undefined = 42) => pickPack(page, section, id, cid, packs).id
  assert.equal(pick('/social-media-owners/community-settings'), 'migration')
  assert.equal(pick('/social-media-owners', 'SUBSTACK_IMPORT'), 'migration')
  assert.equal(pick('/social-media-owners/domains/custom', 'SUBSTACK_DOMAIN'), 'migration')
  assert.equal(pick('/social-media-owners'), 'domains')
  assert.equal(pick('/social-media-owners', undefined, { ...owner, ownedCommunityIds: [] }), 'dashboard')
  assert.equal(pick('/social-media-owners/community-settings', undefined, { ...owner, ownedCommunityIds: [] }), 'dashboard')
})

test('every action needs approval', () => {
  assert.deepEqual(Object.keys(setup().act).sort(), [...MIGRATION_ACTIONS].sort())
  for (const n of MIGRATION_ACTIONS) assert.equal((migration.toolApproval as any)[n], 'user-approval')
  assert.deepEqual(migration.toolApproval, { ...migrationActionApproval, ...domainActionApproval })
})

test('status, report and email status read the import', async () => {
  const { read, writes } = setup()
  const s: any = await run(read.substack_import_status)
  assert.equal(s.status, 'COMPLETED')
  assert.deepEqual(s.posts, { total: 10 })
  assert.deepEqual([s.chain_status, s.campaign_status, s.billing_paused, s.source_domain], ['DONE', 'DRAFT', true, 'www.writer.com'])
  assert.deepEqual(await run(read.substack_import_report), { report: { posts: 10 }, problems: ['one'] })
  assert.deepEqual(await run(read.readers_email_status), { campaign_status: 'DRAFT', can_start: true, blockers: [], preview: { subject: 'We moved' } })
  assert.equal(writes().length, 0)
})

test('an import on another platform is refused with no action', async () => {
  const { read, act, writes, rows } = setup({ imp: { ...IMPORT, community_id: 99 } })
  assert.match(((await run(read.substack_import_status)) as any).error, /another platform/)
  assert.match(((await run(act.cancel_substack_import)) as any).error, /another platform/)
  assert.equal(writes().length, 0)
  assert.equal(rows.length, 1)
})

test('no import says so', async () => {
  const { read } = setup({ imp: null })
  assert.match(((await run(read.substack_import_status)) as any).error, /no Substack import/)
})

test('show_substack_upload returns the community without calling the api', async () => {
  const { read, calls } = setup()
  assert.deepEqual(await run(read.show_substack_upload), { community_id: 42 })
  assert.equal(calls.length, 0)
})

test('cancel and billing pause call the right routes and log', async () => {
  const { act, writes, rows } = setup()
  assert.deepEqual(await run(act.cancel_substack_import), { cancelled: true })
  assert.deepEqual(await run(act.set_substack_billing_paused, { paused: true }), { billing_paused: true })
  const w = writes()
  assert.deepEqual(w.map((c) => c.url.pathname), ['/api/v2/substack-import/cancel', '/api/v2/substack-import/billing-paused'])
  assert.deepEqual(JSON.parse(String(w[1].init.body)), { paused: true })
  assert.equal(rows.length, 2)
})

test('start_readers_email returns blockers without starting when it cannot start', async () => {
  const { act, writes, rows } = setup({ campaign: { campaign: { status: 'DRAFT', can_start: false, blockers: ['no_readers'] } } })
  assert.deepEqual(await run(act.start_readers_email), { started: false, blockers: ['no_readers'] })
  assert.equal(writes().length, 0)
  assert.equal(rows.length, 1)
})

test('start_readers_email starts when allowed and relays refusals plainly', async () => {
  const ok = setup()
  assert.deepEqual(await run(ok.act.start_readers_email), { started: true })
  assert.deepEqual(ok.writes().map((c) => c.url.pathname), ['/api/v2/substack-import/campaign/start'])
  const bad = setup({ write: json({ message: 'Plan required' }, 403) })
  assert.deepEqual(await run(bad.act.start_readers_email), { started: false, error: 'Plan required' })
})

test('without a community nothing is called', async () => {
  const { read, act, calls } = setup({}, { communityId: undefined })
  assert.ok(((await run(read.substack_import_status)) as any).error)
  assert.ok(((await run(act.cancel_substack_import)) as any).error)
  assert.equal(calls.length, 0)
})

test('status says when billing is not paused and there is no own domain', async () => {
  const { read } = setup({ imp: { ...IMPORT, billing_paused_at: null, source_domain: undefined } })
  const s: any = await run(read.substack_import_status)
  assert.deepEqual([s.billing_paused, s.source_domain], [false, null])
})
