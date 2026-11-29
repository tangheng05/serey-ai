import type { Db } from '../db/client.ts'

export type StoredChunk = {
  id: string
  pack: string
  lang: string
  source: string
  title: string
  heading: string
  body: string
  hash: string
  model: string
  embedding: Float32Array
}

export function toHalfvec(v: Float32Array): string {
  return `[${Array.from(v).join(',')}]`
}

export async function listChunkHashes(db: Db): Promise<{ id: string; hash: string }[]> {
  const rows = await db`select id, hash from knowledge_chunks`
  return rows.map((r) => ({ id: r.id, hash: r.hash }))
}

export async function applyChunkChanges(db: Db, upserts: StoredChunk[], removeIds: string[]): Promise<void> {
  await db.begin(async (tx) => {
    if (removeIds.length > 0) await tx`delete from knowledge_chunks where id = any(${removeIds})`
    for (const c of upserts) {
      await tx`
        insert into knowledge_chunks (id, pack, lang, source, title, heading, body, hash, model, embedding)
        values (${c.id}, ${c.pack}, ${c.lang}, ${c.source}, ${c.title}, ${c.heading}, ${c.body}, ${c.hash}, ${c.model}, ${toHalfvec(c.embedding)}::halfvec)
        on conflict (id) do update set
          pack = excluded.pack, lang = excluded.lang, source = excluded.source, title = excluded.title,
          heading = excluded.heading, body = excluded.body, hash = excluded.hash, model = excluded.model,
          embedding = excluded.embedding, updated_at = now()`
    }
  })
}
