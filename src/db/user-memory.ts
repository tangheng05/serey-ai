import type { Db } from './client.ts'

export type Note = { id: number; note: string }

export const MAX_NOTES = 20
export const MAX_NOTE_CHARS = 200

const toNote = (r: { id: string | number; note: string }): Note => ({ id: Number(r.id), note: r.note })

export async function listNotes(db: Db, username: string): Promise<Note[]> {
  const rows = await db`select id, note from user_memory where username = ${username} order by id`
  return rows.map((r) => toNote(r as never))
}

export async function addNote(db: Db, username: string, note: string): Promise<Note | 'full'> {
  return db.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${'user_memory:' + username}))`
    const [{ n }] = await tx`select count(*)::int as n from user_memory where username = ${username}`
    if (n >= MAX_NOTES) return 'full' as const
    const [row] = await tx`insert into user_memory (username, note) values (${username}, ${note}) returning id, note`
    return toNote(row as never)
  }) as Promise<Note | 'full'>
}

export async function replaceNote(db: Db, username: string, id: number, note: string): Promise<Note | null> {
  const [row] = await db`update user_memory set note = ${note} where id = ${id} and username = ${username} returning id, note`
  return row ? toNote(row as never) : null
}

export async function forgetNotes(db: Db, username: string, target: { ids: number[] } | { all: true }): Promise<number> {
  const res =
    'all' in target
      ? await db`delete from user_memory where username = ${username}`
      : await db`delete from user_memory where username = ${username} and id = any(${target.ids}::bigint[])`
  return res.count
}
