import type { Db } from './client.ts'

export type ActionEntry = { conversationId: string; owner: string; tool: string; input: unknown; output: unknown }

export async function logAction(db: Db, e: ActionEntry): Promise<void> {
  await db`
    insert into action_log (conversation_id, owner, tool, input, output)
    values (${e.conversationId}, ${e.owner}, ${e.tool}, ${db.json(e.input as never)}, ${db.json(e.output as never)})`
}
