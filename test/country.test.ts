import { test } from 'node:test'
import assert from 'node:assert/strict'
import { countryTools } from '../src/packs/dashboard/country.ts'
import { makeCtx, json } from './support/ctx.ts'

const opts = { toolCallId: 't', messages: [] } as any
const CATS = { categories: [
  { community_category_id: 1, category_name: 'EDUCATION' },
  { community_category_id: 3, category_name: 'TECH & CHAIN' },
] }

test('pick_country matches the category, shows TECH & CHAIN as TECHNOLOGY', async () => {
  const { ctx, calls } = makeCtx(() => json(CATS))
  const t = countryTools(ctx).pick_country as any
  const r = await t.execute({ country: ' Cambodia ', category: 'technology' }, opts)
  assert.deepEqual(r, { country: 'Cambodia', category: { id: 3, name: 'TECHNOLOGY' }, categories: ['EDUCATION', 'TECHNOLOGY'] })
  assert.equal(calls[0].url.pathname, '/api/v2/community/categories/')
  assert.equal(new Headers(calls[0].init.headers).get('authorization'), null)
})

test('pick_country without a match or a failing API still offers the country', async () => {
  const none = await (countryTools(makeCtx(() => json(CATS)).ctx).pick_country as any).execute({ country: 'Cambodia', category: 'cooking' }, opts)
  assert.equal(none.category, null)
  const down = await (countryTools(makeCtx(() => json({}, 500)).ctx).pick_country as any).execute({ country: 'Cambodia' }, opts)
  assert.deepEqual(down, { country: 'Cambodia', category: null, categories: [] })
})
