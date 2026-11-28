import postgres from 'postgres'

export type Db = postgres.Sql

export function createDb(url: string): Db {
  return postgres(url, { onnotice: () => {} })
}
