import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { exportHelpCenter } from '../src/knowledge/sources.ts'
import type { KnowledgeDoc } from '../src/knowledge/chunk.ts'
import { planSync } from '../src/knowledge/sync.ts'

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

test('export writes one file per guide and is deterministic', async () => {
  const fe = await mkdtemp(join(tmpdir(), 'fe-'))
  await mkdir(join(fe, 'src/content/help'), { recursive: true })
  const guides = [
    { slug: 'one', title: 'One', summary: 'First.', sections: [{ heading: 'H', text: 'Body' }] },
    { slug: 'two', title: 'Two', faqs: [{ q: 'Q?', a: 'A.' }] },
  ]
  await writeFile(join(fe, 'src/content/help/guides.mjs'), `export const GUIDES = ${JSON.stringify(guides)}`)
  const out = join(fe, 'knowledge')
  const read = async () => [await readFile(join(out, 'help/one.md'), 'utf8'), await readFile(join(out, 'help/two.md'), 'utf8')]
  assert.equal(await exportHelpCenter(fe, out), 2)
  const first = await read()
  assert.match(first[0]!, /^# One\n\nFirst\.\n\n## H\n\nBody\n$/)
  await exportHelpCenter(fe, out)
  assert.deepEqual(await read(), first)
})

test('export keeps the English tutorial video as a Video line', async () => {
  const fe = await mkdtemp(join(tmpdir(), 'fe-'))
  await mkdir(join(fe, 'src/content/help'), { recursive: true })
  const guides = [{ slug: 'vid', title: 'Vid', summary: 'S.', video: { en: { url: 'https://storage.serey.io/videos/x.mp4' } } }]
  await writeFile(join(fe, 'src/content/help/guides.mjs'), `export const GUIDES = ${JSON.stringify(guides)}`)
  const out = join(fe, 'knowledge')
  await exportHelpCenter(fe, out)
  assert.match(await readFile(join(out, 'help/vid.md'), 'utf8'), /\n\nVideo: https:\/\/storage\.serey\.io\/videos\/x\.mp4\n$/)
})
