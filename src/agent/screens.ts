import type { ToolContext } from '../packs/types.ts'
import { loadCommunities, type CommunityCache } from '../packs/discovery/tools.ts'

const PAGES: Record<string, string> = {
  '/': 'The Serey home page, the feed of posts and communities.',
  '/blog/post/new': 'The blog post editor, writing a new post.',
  '/blog/post/edit': 'The blog post editor, changing an existing post.',
  '/help': 'The Serey help center.',
  '/social-media-owners': 'The owner dashboard home, with a card for each tool to manage the platform.',
  '/social-media-owners/analytics': 'The Analytics page, with visits and growth numbers for the platform.',
  '/social-media-owners/community-settings': 'The platform settings page (name, icon, domain and other basics).',
  '/social-media-owners/domains': 'The Domains page, listing the owner\'s domains with options to buy or connect one.',
  '/social-media-owners/domains/buy': 'The page to search for and buy a new domain.',
  '/social-media-owners/domains/custom': 'The page to connect a domain the owner already has.',
  '/social-media-owners/buy-serey-coins': 'The page to buy Serey coins, used to pay for platform plans.',
  '/social-media-owners/buy-serey-coins/approval': 'The page showing the approval status of a Serey coins purchase.',
}

// Dashboard menu keys (fe constants.SOCIAL_MEDIA_OWNER_MENU) that social-media-owners/index.js renders; wording from each screen's own title.
const SECTIONS: Record<string, string> = {
  CREATE_NAME:
    'The Create Your Platform wizard, step 1 of 4 (Name): Platform Name (letters, numbers and spaces only) and Subdomain (lowercase letters, numbers and hyphens, 1 to 54 characters, cannot start or end with a hyphen, no dots, cannot be only digits).',
  CREATE_COUNTRY:
    'The Create Your Platform wizard, step 2 of 4 (Country): choose the Country (optional; the country where most of the audience is) and then a Category.',
  CREATE_LOGO:
    'The Create Your Platform wizard, step 3 of 4 (Logo): upload the Brand logo and the Platform icon, with previews of where each is placed; both can be skipped.',
  CREATE_LANDING:
    'The Create Your Platform wizard, step 4 of 4 (Landing): the homepage builder. The platform is already created at this point and Skip is available; phones skip this step.',
  CUSTOMIZE_LOGO: 'The Update Logo screen, to upload and customize the platform logo.',
  CUSTOMIZE_LANDING_PAGE: 'The Edit Homepage (or Create Homepage) screen, to design and publish the landing page.',
  CUSTOMIZE_NAVBAR: 'The Navbar Customization screen, to personalize the navigation bar for desktop and mobile.',
  BLOG: 'The Blog screen, to manage categories and pin or delete blog posts.',
  PIN_POST: 'The Pin Post screen, to pin posts that are important.',
  DELETE_POST: 'The Delete Post screen, to remove posts by members.',
  CATEGORY_MANAGEMENT: 'The Category Management screen, to manage categories and sub categories.',
  MANAGE_USER: 'The Manage Users screen, to ban or block users.',
  BAN_USER: 'The Ban Users screen; banned users cannot view, post, comment or vote.',
  BLOCK_USER: 'The Block Users screen, to block users who do not follow the policy.',
  MANAGE_VIDEO: 'The Video screen, to organize videos from members.',
  VIDEO_RECOMMENDED: 'The Recommended Videos screen.',
  SPECIAL_VIDEO: 'The Special Video screen.',
  DELETE_POST_VIDEO: 'The Delete Video screen, to permanently delete videos shared by members.',
  MANAGE_GALLERY: 'The Gallery screen, to manage photo galleries shared by members.',
  DELETE_POST_GALLERY: 'The Delete Photo screen, to permanently delete gallery photos shared by members.',
  MANAGE_CUSTOM_MEMBER: 'The Manage Member screen, to choose which members can post.',
  ENABLE_PREMIUM_CM: 'The Premium Content Setup screen.',
  PAID_MEMBERSHIP_SETTING: 'The Paid Membership Settings screen, to manage subscription tiers, audience and payout settings.',
  PRICE_SETTING: 'The Pricing Settings screen, to set monthly subscription rates.',
  LIST_SUBSCRIBER: 'The Subscribers List screen, to manage the reader list and tier access.',
  SUBSCRIPTION_CONTROLS: 'The Your Platform Subscription Plan screen.',
  SHOP: 'The Manage shop screen, to view and manage the platform shop.',
  SUBSTACK_UPLOAD:
    'The Substack import wizard, step 1 (Upload): the owner uploads the Substack export zip (max 50 MB) and optionally the subscribers .csv (max 20 MB; zip and csv together max 50 MB). The .csv carries paid, comp, gift and founding status. Only the platform owner can import, and it is part of the Premium plan.',
  SUBSTACK_SORT:
    'The Substack import wizard, step 2 (Sort): the owner sorts what moves: posts, Notes (optional), media, and free and paid readers. Only the platform owner can import, and it is part of the Premium plan.',
  SUBSTACK_REVIEW:
    'The Substack import wizard, step 3 (Review and import): the owner checks what will move and starts the import. Serey never changes the Substack account. Only the platform owner can import, and it is part of the Premium plan.',
  SUBSTACK_IMPORTING:
    'The Substack import is running. It keeps running if the page is closed, and the owner gets an email when it is done. The blockchain step copies one post at a time. Only the platform owner can import, and it is part of the Premium plan.',
  SUBSTACK_BILLING:
    'The Substack import is finished and there are paid readers. The owner pauses billing on Substack (Settings > Payments > Pause subscription billing) so nobody pays twice. Paid readers keep access until their Substack paid date. Only the platform owner can import, and it is part of the Premium plan.',
  SUBSTACK_EMAIL:
    'The Substack import is finished and the readers email (we have moved) can be sent to the imported readers. Only the platform owner can import, and it is part of the Premium plan.',
  SUBSTACK_DONE:
    'The Substack import is finished and the readers email is done, or there is nothing left to do. Only the platform owner can import, and it is part of the Premium plan.',
  SUBSTACK_DOMAIN:
    "The Keep your old Substack links step: the owner connects their own Substack domain to this platform, swaps Substack's DNS records for Serey's where they bought the domain, then removes it in Substack under Settings > Domain. A substack.com address can't move. Only the platform owner can import, and it is part of the Premium plan.",
  SUBSTACK_IMPORT: 'The Import from Substack screen.',
  EMAIL_TEMPLATES: 'The Email design screen.',
  POC_SUBSCRIBERS: 'The Email Subscription screen, to view email subscribers.',
  COMMUNITY_CHAT: 'The Platform Chat Controls screen.',
  APP_FACTORY: 'The App Factory screen, to request a custom app built for the platform.',
  SUPERHUB_JOIN_REQUESTS: 'The Superhub Network screen, to review join requests and manage communities under the superhub.',
  ANONYMOUS_INVITES: 'The Anonymous Invites screen.',
  EXPORT_DATA: 'The Export Data screen, to download subscribers and content as readable pages or a CSV spreadsheet.',
  STORAGE: 'The Platform Storage screen.',
  MANAGE_COPYRIGHT_REPORTS: 'The Copyright Reports screen, to review reports and remove infringing posts.',
}

export function describeScreen(page: string, section?: string): string | undefined {
  if (section && Object.hasOwn(SECTIONS, section)) return SECTIONS[section]
  const path = page.length > 1 ? page.replace(/\/+$/, '') : page
  return Object.hasOwn(PAGES, path) ? PAGES[path] : undefined
}

export type Platform = { title: string; dns: string | null }

const FAIL_TTL_MS = 30_000
const sharedFailures = new Map<string, number>()

type PlatformOpts = { timeoutMs?: number; failures?: Map<string, number>; now?: () => number; cache?: CommunityCache }

// Never waits long: a slow or failing serey-api just means no platform= in the context.
export async function platformFor(ctx: ToolContext, opts: PlatformOpts = {}): Promise<Platform | undefined> {
  if (ctx.communityId === undefined) return undefined
  const { timeoutMs = 2000, failures = sharedFailures, now = Date.now } = opts
  const key = ctx.config.sereyApiUrl
  const failedAt = failures.get(key)
  if (failedAt !== undefined && now() - failedAt < FAIL_TTL_MS) return undefined
  let timer: number | NodeJS.Timeout | undefined
  try {
    const r = await Promise.race([
      loadCommunities(ctx, opts.cache),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(resolve, timeoutMs)
      }),
    ])
    if (!r?.ok) {
      failures.set(key, now())
      return undefined
    }
    const owner = ctx.identity.kind === 'user' && ctx.identity.ownedCommunityIds.some((id) => String(id) === String(ctx.communityId))
    const hit = (owner ? r.all : r.list).find((c) => String(c.community_id) === String(ctx.communityId))
    return hit && { title: hit.title, dns: hit.dns }
  } catch {
    failures.set(key, now())
    return undefined
  } finally {
    clearTimeout(timer)
  }
}
