import type { UIMessage } from 'ai'
import type { Db } from './client.ts'

export type ConversationState = { messages: UIMessage[]; version: number }

export async function loadConversationState(db: Db, id: string, owner: string): Promise<ConversationState | null> {
  const [row] = await db`select owner, messages, version from conversations where id = ${id}`
  if (!row || row.owner !== owner) return null
  return { messages: row.messages as UIMessage[], version: row.version as number }
}

export async function loadConversation(db: Db, id: string, owner: string): Promise<UIMessage[] | null> {
  return (await loadConversationState(db, id, owner))?.messages ?? null
}

export async function saveConversation(
  db: Db,
  id: string,
  owner: string,
  pack: string,
  messages: UIMessage[],
): Promise<void> {
  await db`
    insert into conversations (id, owner, pack, messages)
    values (${id}, ${owner}, ${pack}, ${db.json(messages as never)})
    on conflict (id) do update
      set pack = excluded.pack, messages = excluded.messages, version = conversations.version + 1, updated_at = now()
      where conversations.owner = excluded.owner`
}

// Starts a turn: writes only if the row is still at `version` (null: must not exist) and no other turn is running.
// Returns the new version, or null on conflict.
export async function claimTurn(
  db: Db,
  id: string,
  owner: string,
  pack: string,
  messages: UIMessage[],
  version: number | null,
  busyMs: number,
): Promise<number | null> {
  const json = db.json(messages as never)
  const busyUntil = db`now() + make_interval(secs => ${busyMs / 1000})`
  const rows =
    version === null
      ? await db`
          insert into conversations (id, owner, pack, messages, busy_until)
          values (${id}, ${owner}, ${pack}, ${json}, ${busyUntil})
          on conflict (id) do nothing returning version`
      : await db`
          update conversations
          set pack = ${pack}, messages = ${json}, version = version + 1, busy_until = ${busyUntil}, updated_at = now()
          where id = ${id} and owner = ${owner} and version = ${version} and (busy_until is null or busy_until < now())
          returning version`
  return rows.length ? (rows[0].version as number) : null
}

// Ends the turn started at `version`; false if the conversation moved on meanwhile.
export async function finishTurn(
  db: Db,
  id: string,
  owner: string,
  pack: string,
  messages: UIMessage[],
  version: number,
): Promise<boolean> {
  const rows = await db`
    update conversations
    set pack = ${pack}, messages = ${db.json(messages as never)}, version = version + 1, busy_until = null, updated_at = now()
    where id = ${id} and owner = ${owner} and version = ${version}
    returning version`
  return rows.length > 0
}

export async function purgeOldConversations(db: Db, days = 90): Promise<number> {
  const result = await db`delete from conversations where updated_at < now() - make_interval(days => ${days})`
  return result.count
}

export async function conversationExists(db: Db, id: string): Promise<boolean> {
  const [row] = await db`select 1 from conversations where id = ${id}`
  return Boolean(row)
}

export function schedulePurge(db: Db, days = 90): NodeJS.Timeout {
  const run = () =>
    purgeOldConversations(db, days).catch((err) => console.error(JSON.stringify({ evt: 'purge_failed', error: String(err) })))
  void run()
  return setInterval(run, 24 * 60 * 60 * 1000).unref()
}
