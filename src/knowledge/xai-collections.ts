import type { KnowledgeDoc } from './chunk.ts'
import type { RemoteDoc } from './sync.ts'

const BASE = 'https://management-api.x.ai/v1/collections'

type Opts = { managementKey: string; collectionId: string; fetch?: typeof fetch }

type ListResponse = {
  documents?: { file_metadata: { file_id: string; name: string }; fields?: Record<string, string> }[]
  pagination_token?: string
}

export function createCollectionsClient(opts: Opts) {
  const doFetch = opts.fetch ?? fetch
  const docsUrl = `${BASE}/${opts.collectionId}/documents`
  const auth = { authorization: `Bearer ${opts.managementKey}` }

  async function call(url: string, init: RequestInit): Promise<Response> {
    const res = await doFetch(url, { ...init, headers: { ...auth, ...init.headers } })
    if (!res.ok) {
      const body = (await res.text()).slice(0, 200)
      throw new Error(`xAI Collections ${init.method ?? 'GET'} failed (${res.status}): ${body}`)
    }
    return res
  }

  return {
    async list(): Promise<RemoteDoc[]> {
      const docs: RemoteDoc[] = []
      let token = ''
      do {
        const query = new URLSearchParams({ limit: '100' })
        if (token) query.set('pagination_token', token)
        const res = await call(`${docsUrl}?${query}`, { method: 'GET' })
        const page = (await res.json()) as ListResponse
        for (const d of page.documents ?? []) {
          docs.push({ id: d.file_metadata.file_id, name: d.file_metadata.name, hash: d.fields?.hash ?? '' })
        }
        token = page.pagination_token ?? ''
      } while (token)
      return docs
    },

    async upload(doc: KnowledgeDoc): Promise<void> {
      const form = new FormData()
      form.set('name', doc.name)
      form.set('data', new Blob([doc.markdown], { type: 'text/markdown' }), doc.name)
      form.set('content_type', 'text/markdown')
      form.set('fields', JSON.stringify(doc.fields))
      await call(docsUrl, { method: 'POST', body: form })
    },

    async remove(fileId: string): Promise<void> {
      await call(`${docsUrl}/${fileId}`, { method: 'DELETE' })
    },
  }
}

export type CollectionsClient = ReturnType<typeof createCollectionsClient>

export async function createCollection(opts: { managementKey: string; fetch?: typeof fetch }): Promise<string> {
  const res = await (opts.fetch ?? fetch)(BASE, {
    method: 'POST',
    headers: { authorization: `Bearer ${opts.managementKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      collection_name: 'serey-knowledge',
      field_definitions: [
        { key: 'pack' },
        { key: 'lang' },
        { key: 'source' },
        { key: 'hash' },
        { key: 'title', inject_into_chunk: true },
      ],
    }),
  })
  if (!res.ok) throw new Error(`xAI create collection failed (${res.status}): ${(await res.text()).slice(0, 200)}`)
  return ((await res.json()) as { collection_id: string }).collection_id
}
