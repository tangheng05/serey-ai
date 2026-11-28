import type { UIMessage } from 'ai'
import type { Db } from './client.ts'

export async function loadConversation(db: Db, id: string, owner: string): Promise<UIMessage[] | null> {
  const [row] = await db`select owner, messages from conversations where id = ${id}`
  if (!row || row.owner !== owner) return null
  return row.messages as UIMessage[]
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
      set pack = excluded.pack, messages = excluded.messages, updated_at = now()
      where conversations.owner = excluded.owner`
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
