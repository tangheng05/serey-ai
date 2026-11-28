import { readdir, readFile } from 'node:fs/promises'
import type { Db } from './client.ts'

const DIR = new URL('../../migrations/', import.meta.url)
const LOCK_ID = 7_310_001

export async function migrate(db: Db): Promise<void> {
  const files = (await readdir(DIR)).filter((f) => f.endsWith('.sql')).sort()
  // The advisory lock serialises concurrent migrators (parallel test files, several instances).
  await db.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(${LOCK_ID})`
    await tx`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`
  })
  for (const name of files) {
    const text = await readFile(new URL(name, DIR), 'utf8')
    await db.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(${LOCK_ID})`
      const [applied] = await tx`select 1 from schema_migrations where name = ${name}`
      if (applied) return
      await tx.unsafe(text)
      await tx`insert into schema_migrations (name) values (${name})`
    })
  }
}
