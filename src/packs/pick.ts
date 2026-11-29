import type { Identity } from '../auth/identity.ts'
import type { Pack } from './types.ts'

function canAccess(pack: Pack, identity: Identity, communityId: number | undefined): boolean {
  if (pack.access === 'anyone') return true
  if (identity.kind !== 'user') return false
  if (pack.access === 'user') return true
  return communityId !== undefined && identity.ownedCommunityIds.includes(communityId)
}

function matchLength(page: string, prefix: string): number {
  if (prefix === '*') return 0
  return page === prefix || page.startsWith(prefix + '/') ? prefix.length : -1
}

export function pickPack(
  page: string,
  section: string | undefined,
  identity: Identity,
  communityId: number | undefined,
  packs: Pack[],
): Pack {
  let best: Pack | undefined
  let bestLength = -1
  for (const pack of packs) {
    if (!canAccess(pack, identity, communityId)) continue
    if (section !== undefined && pack.sections?.includes(section)) {
      best = pack
      bestLength = Infinity
      continue
    }
    for (const prefix of pack.pages) {
      const length = matchLength(page, prefix)
      if (length > bestLength) {
        best = pack
        bestLength = length
      }
    }
  }
  if (best) return best
  const fallback = packs.find((p) => p.id === 'support')
  if (!fallback) throw new Error('No support pack registered')
  return fallback
}
