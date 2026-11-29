import type { ToolContext } from '../../src/packs/types.ts'

type Call = { url: URL; init: RequestInit }
export function makeCtx(respond: (c: Call) => Response | Promise<Response>, over: Partial<ToolContext> = {}) {
  const calls: Call[] = []
  const ctx = {
    identity: { kind: 'user', username: 'a', ownedCommunityIds: [42], jwt: 'JWT' },
    lang: 'en',
    page: '/social-media-owners/domains',
    communityId: 42,
    config: { sereyApiUrl: 'https://api.test', sereyApiTokenHeader: 'authorization', sereyInternalProxySecret: 'sec' },
    fetch: (async (url: URL, init: RequestInit) => {
      const c = { url: new URL(String(url)), init }
      calls.push(c)
      return respond(c)
    }) as unknown as typeof fetch,
    ...over,
  } as ToolContext
  return { ctx, calls }
}
export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
