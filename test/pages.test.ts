import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fetchPageDocs, htmlToMarkdown } from '../src/knowledge/pages.ts'

const html = '<html><title>T</title><body><header>menu</header><main><h1>Founder</h1><p>Chhay Lem Lim founded Serey &amp; more, a creator platform for everyone who wants to publish, sell and grow an audience online.</p><script>x()</script></main><footer>f</footer></body></html>'

test('htmlToMarkdown keeps main content only', () => {
  const { title, markdown } = htmlToMarkdown(html)
  assert.equal(title, 'Founder')
  assert.match(markdown, /Chhay Lem Lim founded Serey & more/)
  assert.doesNotMatch(markdown, /menu|x\(\)/)
})

test('fetchPageDocs skips failing pages and reports them', async () => {
  const fetchImpl = (async (url: string) => (url.endsWith('/founders') ? new Response(html) : new Response('', { status: 500 }))) as typeof fetch
  const { docs, failed } = await fetchPageDocs('https://x.io', ['founders', 'nope'], fetchImpl)
  assert.deepEqual(failed, ['nope'])
  assert.equal(docs[0]?.fields.source, 'page/founders')
})
