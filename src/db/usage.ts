import type { Db } from './client.ts'

export async function addUsage(db: Db, owner: string, tokens: number): Promise<void> {
  if (tokens <= 0) return
  await db`
    insert into assistant_usage (owner, day, tokens)
    values (${owner}, (now() at time zone 'utc')::date, ${tokens})
    on conflict (owner, day) do update set tokens = assistant_usage.tokens + excluded.tokens`
}

export async function usedToday(db: Db, owner: string): Promise<number> {
  const [row] = await db`select tokens from assistant_usage where owner = ${owner} and day = (now() at time zone 'utc')::date`
  return row ? (row.tokens as number) : 0
}
