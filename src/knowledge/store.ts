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

export async function checkKnowledge(db: Db, model: string): Promise<'ok' | 'empty' | 'mismatch'> {
  const rows = await db`select model, count(*)::int as n from knowledge_chunks group by model`
  if (rows.length === 0) {
    console.warn(JSON.stringify({ evt: 'knowledge_empty' }))
    return 'empty'
  }
  if (rows.some((r) => r.model !== model)) {
    console.warn(JSON.stringify({ evt: 'knowledge_model_mismatch', expected: model, found: rows.map((r) => ({ model: r.model, n: r.n })) }))
    return 'mismatch'
  }
  return 'ok'
}
