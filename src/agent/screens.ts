import type { ToolContext } from '../packs/types.ts'
import { loadCommunities } from '../packs/discovery/tools.ts'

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

// Keys are the fe constants.SOCIAL_MEDIA_OWNER_MENU values on the owner dashboard.
const SECTIONS: Record<string, string> = {
  CUSTOMIZE_LOGO: 'The dashboard Logo screen, to change the platform logo and icon.',
  CUSTOMIZE_LANDING_PAGE: 'The dashboard Landing Page screen, to edit the public homepage.',
  AI_LANDING_PAGE_BUILDER: 'The AI Website Builder screen, to build the homepage with AI.',
  CUSTOMIZE_NAVBAR: 'The dashboard Navbar screen, to choose and rename the menu items.',
  CUSTOMIZE_NAVBAR_MOBILE: 'The dashboard Mobile Navbar screen, to set up the phone menu.',
  BLOG: 'The dashboard Blog screen, to manage blog posts and posting rules.',
  QUIZ_MANAGEMENT: 'The dashboard Quiz screen, to manage quizzes.',
  MANAGE_USER: 'The dashboard Members screen, to manage the people in the platform.',
  PIN_POST: 'The dashboard Pin Posts screen, to pin posts to the top.',
  DELETE_POST: 'The dashboard Delete Posts screen, to remove posts.',
  DELETE_POST_GALLERY: 'The dashboard Delete Photos screen, to remove gallery posts.',
  DELETE_POST_VIDEO: 'The dashboard Delete Videos screen, to remove video posts.',
  CATEGORY_MANAGEMENT: 'The dashboard Categories screen, to manage post categories.',
  BAN_USER: 'The dashboard Ban Users screen, to ban and unban members.',
  BLOCK_USER: 'The dashboard Block Users screen, to block members.',
  MANAGE_VIDEO: 'The dashboard Videos screen, to manage videos.',
  VIDEO_RECOMMENDED: 'The dashboard Recommended Videos screen, to choose featured videos.',
  SPECIAL_VIDEO: 'The dashboard Special Videos screen, to manage special videos.',
  MANAGE_GALLERY: 'The dashboard Gallery screen, to manage photos.',
  MANAGE_ADS: 'The dashboard Advertising screen, to set up ads on the platform.',
  MANAGE_PAYOUT: 'The dashboard Payout screen, to see earnings and request payouts.',
  ENABLE_PREMIUM_CM: 'The dashboard screen to turn on paid membership.',
  PAID_MEMBERSHIP_SETTING: 'The dashboard Paid Membership Settings screen, with plans and earnings.',
  PRICE_SETTING: 'The dashboard Price Settings screen, to set membership prices.',
  COMMUNITY_PAYOUT: 'The dashboard Earnings screen, shown inside Paid Membership Settings.',
  REMOVE_PAID_MEMBERSHIP_FEATURE: 'The dashboard screen to turn off paid membership.',
  LIST_SUBSCRIBER: 'The dashboard Subscribers screen, listing paid members.',
  SUBSCRIBER_STATS: 'The dashboard Subscriber Stats screen, with paid member numbers.',
  MANAGE_CUSTOM_MEMBER: 'The dashboard Custom Members screen, to manage hand-picked members.',
  CREATE_SUPERHUB: 'The dashboard screen to create a Superhub, a platform that groups other platforms.',
  SUPERHUB_JOIN_REQUESTS: 'The dashboard Join Requests screen, to approve platforms joining a Superhub.',
  COMMUNITY_SETTING: 'The dashboard Platform Settings screen (name, domain and other basics).',
  SHOP: 'The dashboard Online Shop screen, to manage products and orders.',
  FEATURED_PRODUCTS: 'The dashboard Featured Products screen, to choose shop products to highlight.',
  MANAGE_REFERRAL_PAYOUT: 'The dashboard Referral Payout screen.',
  MANAGE_DONATION_PAYOUT: 'The dashboard Donation Payout screen.',
  FUEL_PRICES: 'The dashboard Fuel Prices screen.',
  MANAGE_AD_PURCHASES: 'The dashboard Ad Purchases screen, to review ads bought on the platform.',
  AD_PURCHASE_SETTINGS: 'The dashboard Ad Purchase Settings screen.',
  SUBSCRIPTION_CONTROLS: 'The dashboard Subscription Controls screen, to manage member subscriptions.',
  SUBSTACK_IMPORT: 'The dashboard Substack Import screen, to move a Substack newsletter and its readers into the platform.',
  EMAIL_TEMPLATES: 'The dashboard Email Templates screen, to edit the emails sent to members.',
  POC_SUBSCRIBERS: 'The dashboard Email Subscribers screen, listing newsletter subscribers.',
  COMMUNITY_CHAT: 'The dashboard Chat screen, to manage chat rooms and rules.',
  APP_FACTORY: 'The dashboard App screen, to request a mobile app for the platform.',
  STRIPE_CONNECT: 'The dashboard Stripe screen, to connect Stripe for card payments.',
  CREATOR_OWNERSHIP: 'The dashboard Ownership screen, to transfer or share platform ownership.',
  MANAGE_SUBSCRIPTION_DISCOUNTS: 'The dashboard Discounts screen, to manage subscription discounts.',
  MARKETING_OPT_IN_USERS: 'The dashboard Marketing Contacts screen, listing members who opted in to emails.',
  ANONYMOUS_INVITES: 'The dashboard Anonymous Invites screen, to create private invite links.',
  CREATOR_ANNOUNCEMENTS: 'The dashboard Announcements screen, to post a banner for members.',
  ACCOUNT_RECOVERY: 'The dashboard Account Recovery screen, to help members regain access.',
  MANAGE_COPYRIGHT_REPORTS: 'The dashboard Copyright Reports screen, to review copyright complaints.',
  ANALYTICS: 'The dashboard Analytics screen, with visits and growth numbers.',
  PLATFORM_ANALYTICS: 'The dashboard Platform Analytics screen, with overall platform numbers.',
  EXPORT_DATA: 'The dashboard Export Data screen, to download the platform\'s data.',
  STORAGE: 'The dashboard Storage screen, showing space used by uploads.',
}

export function describeScreen(page: string, section?: string): string | undefined {
  if (section && Object.hasOwn(SECTIONS, section)) return SECTIONS[section]
  const path = page.length > 1 ? page.replace(/\/+$/, '') : page
  return Object.hasOwn(PAGES, path) ? PAGES[path] : undefined
}

export type Platform = { title: string; dns: string | null }

export async function platformFor(ctx: ToolContext): Promise<Platform | undefined> {
  if (ctx.communityId === undefined) return undefined
  try {
    const r = await loadCommunities(ctx)
    if (!r.ok) return undefined
    const hit = r.all.find((c) => String(c.community_id) === String(ctx.communityId))
    return hit && { title: hit.title, dns: hit.dns }
  } catch {
    return undefined
  }
}
