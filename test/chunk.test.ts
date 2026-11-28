import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chunkMarkdown } from '../src/knowledge/chunk.ts'

const meta = { pack: 'support', lang: 'en', source: 'help/a', title: 'A' } as const

test('short sections merge into one doc', () => {
  const docs = chunkMarkdown('# A\n\nintro\n\n## One\n\nfirst\n\n## Two\n\nsecond', meta)
  assert.equal(docs.length, 1)
  assert.equal(docs[0]!.name, 'help/a#0')
  assert.match(docs[0]!.markdown, /## Two/)
})

test('large sections split at blank lines and stay under 3200', () => {
  const para = 'word '.repeat(100).trim()
  const md = `# A\n\n${Array.from({ length: 10 }, () => para).join('\n\n')}`
  assert.ok(md.length > 4000)
  const docs = chunkMarkdown(md, meta)
  assert.ok(docs.length >= 2)
  for (const d of docs) assert.ok(d.markdown.length <= 3200)
})

test('a single huge paragraph is hard-split', () => {
  const docs = chunkMarkdown(`# A\n\n${'word '.repeat(2000)}`, meta)
  assert.ok(docs.length >= 3)
  for (const d of docs) assert.ok(d.markdown.length <= 3200)
})

test('big neighbouring sections stay separate', () => {
  const big = (h: string) => `## ${h}\n\n${'x'.repeat(2000)}`
  const docs = chunkMarkdown(`${big('One')}\n\n${big('Two')}`, meta)
  assert.deepEqual(docs.map((d) => d.name), ['help/a#0', 'help/a#1'])
})

test('is deterministic', () => {
  const md = `# A\n\n${'text '.repeat(1500)}\n\n## B\n\nmore`
  const a = chunkMarkdown(md, meta)
  const b = chunkMarkdown(md, meta)
  assert.deepEqual(a.map((d) => [d.name, d.fields.hash]), b.map((d) => [d.name, d.fields.hash]))
})
