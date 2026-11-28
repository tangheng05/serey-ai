import type { KnowledgeDoc } from './chunk.ts'

export type RemoteDoc = { id: string; name: string; hash: string }

export function planSync(existing: RemoteDoc[], desired: KnowledgeDoc[]): { upload: KnowledgeDoc[]; remove: string[] } {
  const wanted = new Map(desired.map((d) => [d.name, d]))
  const upload: KnowledgeDoc[] = []
  const remove: string[] = []
  const current = new Set<string>()

  for (const doc of existing) {
    const want = wanted.get(doc.name)
    if (!want || want.fields.hash !== doc.hash) remove.push(doc.id)
    else current.add(doc.name)
  }
  for (const doc of desired) if (!current.has(doc.name)) upload.push(doc)
  return { upload, remove }
}
