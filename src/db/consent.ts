import type { Db } from './client.ts'

export type ConsentScope = 'platform_stats'

export async function hasConsent(db: Db, username: string, communityId: number, scope: ConsentScope): Promise<boolean> {
  const rows = await db`select 1 from data_consent where username = ${username} and community_id = ${communityId} and scope = ${scope}`
  return rows.length > 0
}

export async function grantConsent(db: Db, username: string, communityId: number, scope: ConsentScope): Promise<void> {
  await db`insert into data_consent (username, community_id, scope) values (${username}, ${communityId}, ${scope}) on conflict (username, community_id, scope) do nothing`
}

export async function revokeConsent(db: Db, username: string, communityId: number, scope: ConsentScope): Promise<boolean> {
  const res = await db`delete from data_consent where username = ${username} and community_id = ${communityId} and scope = ${scope}`
  return res.count > 0
}
