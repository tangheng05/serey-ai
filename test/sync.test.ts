import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { KnowledgeDoc } from '../src/knowledge/chunk.ts'
import { planSync } from '../src/knowledge/sync.ts'
import { createCollectionsClient } from '../src/knowledge/xai-collections.ts'

const doc = (name: string, hash: string): KnowledgeDoc => ({
  name,
  markdown: `# ${name}`,
  fields: { pack: 'support', lang: 'en', source: 'help/a', title: 'A', hash },
})

test('unchanged hash does nothing', () => {
  assert.deepEqual(planSync([{ id: '1', name: 'a#0', hash: 'h' }], [doc('a#0', 'h')]), { upload: [], remove: [] })
})

test('changed hash uploads new and removes old id', () => {
  const plan = planSync([{ id: '1', name: 'a#0', hash: 'old' }], [doc('a#0', 'new')])
  assert.equal(plan.upload.length, 1)
  assert.deepEqual(plan.remove, ['1'])
})

test('missing from desired is removed, new is uploaded', () => {
  const plan = planSync([{ id: '1', name: 'gone#0', hash: 'h' }], [doc('a#0', 'h')])
  assert.deepEqual(plan.remove, ['1'])
  assert.equal(plan.upload[0]!.name, 'a#0')
})

test('duplicate remote names with stale hashes are all removed', () => {
  const plan = planSync(
    [{ id: '1', name: 'a#0', hash: 'x' }, { id: '2', name: 'a#0', hash: 'y' }],
    [doc('a#0', 'new')],
  )
  assert.deepEqual(plan.remove, ['1', '2'])
  assert.equal(plan.upload.length, 1)
})

test('duplicate remote names: only stale copies removed when one matches', () => {
  const plan = planSync(
    [{ id: '1', name: 'a#0', hash: 'x' }, { id: '2', name: 'a#0', hash: 'new' }],
    [doc('a#0', 'new')],
  )
  assert.deepEqual(plan, { upload: [], remove: ['1'] })
})

type Call = { url: string; init: RequestInit }
function fakeFetch(responses: Response[]) {
  const calls: Call[] = []
  const fn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} })
    return responses.shift()!
  }) as typeof fetch
  return { fn, calls }
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const remoteDoc = (id: string, name: string, hash?: string) => ({
  file_metadata: { file_id: id, name },
  fields: hash ? { hash } : {},
})

test('list follows pagination and maps documents', async () => {
  const { fn, calls } = fakeFetch([
    json({ documents: [remoteDoc('f1', 'a#0', 'h1')], pagination_token: 'tok' }),
    json({ documents: [remoteDoc('f2', 'b#0')], pagination_token: '' }),
  ])
  const client = createCollectionsClient({ managementKey: 'k', collectionId: 'c1', fetch: fn })
  assert.deepEqual(await client.list(), [
    { id: 'f1', name: 'a#0', hash: 'h1' },
    { id: 'f2', name: 'b#0', hash: '' },
  ])
  assert.equal(calls.length, 2)
  assert.equal(calls[0]!.url, 'https://management-api.x.ai/v1/collections/c1/documents?limit=100')
  assert.match(calls[1]!.url, /pagination_token=tok/)
  assert.deepEqual(calls[0]!.init.headers, { authorization: 'Bearer k' })
})

test('upload sends multipart with fields and remove sends DELETE', async () => {
  const { fn, calls } = fakeFetch([json({}), json({})])
  const client = createCollectionsClient({ managementKey: 'k', collectionId: 'c1', fetch: fn })
  const d = doc('a#0', 'h')
  await client.upload(d)
  await client.remove('f9')
  assert.equal(calls[0]!.init.method, 'POST')
  const form = calls[0]!.init.body as FormData
  assert.equal(form.get('name'), 'a#0')
  assert.equal(form.get('content_type'), 'text/markdown')
  assert.deepEqual(JSON.parse(form.get('fields') as string), d.fields)
  assert.equal(await (form.get('data') as Blob).text(), d.markdown)
  assert.equal(calls[1]!.init.method, 'DELETE')
  assert.equal(calls[1]!.url, 'https://management-api.x.ai/v1/collections/c1/documents/f9')
})

test('non-2xx throws with status and body excerpt', async () => {
  const { fn } = fakeFetch([new Response('nope', { status: 401 })])
  const client = createCollectionsClient({ managementKey: 'k', collectionId: 'c1', fetch: fn })
  await assert.rejects(client.list(), /401.*nope/)
})
