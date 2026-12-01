import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createEmbedder, createFakeEmbedder, applyPrefix } from '../src/knowledge/embedder.ts'

const dot = (a: Float32Array, b: Float32Array) => a.reduce((s, v, i) => s + v * b[i]!, 0)

test('fake embedder is deterministic and normalized', async () => {
  const e = createFakeEmbedder(8)
  const [a, b] = await Promise.all([e.embedQuery('delete my account'), e.embedQuery('delete my account')])
  assert.equal(a.length, 8)
  assert.equal(e.dims, 8)
  assert.deepEqual(a, b)
  assert.ok(Math.abs(dot(a, a) - 1) < 1e-5)
  const [d] = await e.embedDocs(['something else'])
  assert.notDeepEqual(a, d)
})

test('fake embedder embeds many docs', async () => {
  const docs = await createFakeEmbedder().embedDocs(Array.from({ length: 40 }, (_, i) => `doc ${i}`))
  assert.equal(docs.length, 40)
})

test('applyPrefix uses the model profile', () => {
  assert.equal(applyPrefix('Xenova/multilingual-e5-small', 'query', 'hi'), 'query: hi')
  assert.equal(applyPrefix('Xenova/multilingual-e5-small', 'doc', 'hi'), 'passage: hi')
  assert.equal(applyPrefix('onnx-community/embeddinggemma-300m-ONNX', 'query', 'hi'), 'task: search result | query: hi')
  assert.equal(applyPrefix('onnx-community/embeddinggemma-300m-ONNX', 'doc', 'hi'), 'title: none | text: hi')
  assert.equal(applyPrefix('Xenova/bge-m3', 'query', 'hi'), 'hi')
  assert.equal(applyPrefix('ibm-granite/granite-embedding-97m-multilingual-r2', 'doc', 'hi'), 'hi')
})

test('unknown model is rejected', () => {
  assert.throws(() => createEmbedder({ model: 'nope/unknown' }), /unknown embedding model/)
})

function stubbed(now: () => number) {
  let calls = 0
  const e = createEmbedder({
    model: 'Xenova/bge-m3',
    now,
    load: async () => async (texts: string[]) => {
      calls += texts.length
      return texts.map(() => Float32Array.of(1, 0))
    },
  })
  return { e, calls: () => calls }
}

test('query cache avoids recomputing and expires after 1 h', async () => {
  let t = 0
  const { e, calls } = stubbed(() => t)
  await e.embedQuery('q')
  await e.embedQuery('q')
  assert.equal(calls(), 1)
  t = 59 * 60_000
  await e.embedQuery('q')
  assert.equal(calls(), 1)
  t = 61 * 60_000
  await e.embedQuery('q')
  assert.equal(calls(), 2)
})

test('docs are embedded in batches of 16', async () => {
  const sizes: number[] = []
  const e = createEmbedder({
    model: 'Xenova/bge-m3',
    load: async () => async (texts: string[]) => {
      sizes.push(texts.length)
      return texts.map(() => Float32Array.of(1, 0))
    },
  })
  const out = await e.embedDocs(Array.from({ length: 40 }, (_, i) => `d${i}`))
  assert.equal(out.length, 40)
  assert.deepEqual(sizes, [16, 16, 8])
})

test('real model', { skip: process.env.EMBED_TEST !== '1', timeout: 600_000 }, async () => {
  const e = createEmbedder({
    model: 'Xenova/multilingual-e5-small',
    dtype: 'q8',
    cacheDir: process.env.MODEL_CACHE_DIR ?? '.cache/models',
  })
  await e.warm()
  assert.equal(e.dims, 384)
  const q = await e.embedQuery('delete my account')
  const [near, far] = await e.embedDocs(['How to delete your account', 'Connect a custom domain'])
  assert.ok(dot(q, near!) > dot(q, far!))
})

test('embedDocs([]) does not load the model; identity pins revision and dtype', async () => {
  let loads = 0
  const e = createEmbedder({ model: 'Xenova/bge-m3', dtype: 'q8', revision: 'abc', load: async () => (loads++, async () => []) })
  assert.deepEqual(await e.embedDocs([]), [])
  assert.equal(loads, 0)
  assert.equal(e.model, 'Xenova/bge-m3@abc:q8')
})

test('mirrorTokenizer copies tokenizer files beside the revision so offline loads find them', async () => {
  const { mkdtemp, mkdir, writeFile, readFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { mirrorTokenizer } = await import('../src/knowledge/embedder.ts')
  const dir = await mkdtemp(join(tmpdir(), 'mc-'))
  const rev = join(dir, 'Xenova/bge-m3/abc')
  await mkdir(rev, { recursive: true })
  await writeFile(join(rev, 'tokenizer.json'), 'T')
  await writeFile(join(rev, 'tokenizer_config.json'), 'C')
  await mirrorTokenizer(dir, 'Xenova/bge-m3', 'abc')
  assert.equal(await readFile(join(dir, 'Xenova/bge-m3/tokenizer.json'), 'utf8'), 'T')
  assert.equal(await readFile(join(dir, 'Xenova/bge-m3/tokenizer_config.json'), 'utf8'), 'C')
})
