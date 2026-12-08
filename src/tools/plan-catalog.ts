import type { ToolContext } from '../packs/types.ts'
import { loadCommunities } from '../packs/discovery/tools.ts'

// Mirrors the plans section of the site (fe SubscriptionPlanLayout). Superhub is hidden there, so it is here too.
const CAMBODIA_ID = '3'

const F = {
  home: 'Homepage, incl. AI website builder',
  blog: 'Blog',
  media: 'Media & Video',
  podcast: 'Podcast',
  gallery: 'Gallery',
  shop: 'Online Shop',
  booking: 'Booking',
  link: 'Sereylink',
  paid: 'Paid Subscriptions (earn from members)',
}
const STORAGE = '100 GB media storage, 25 MB permanent posts'

const FEATURES = {
  Homepage: [F.home, F.link],
  Publishing: [F.home, F.blog, F.media, F.podcast, F.gallery, F.link, F.paid],
  Commerce: [F.home, F.shop, F.booking, F.gallery, F.link],
  Premium: [F.home, F.blog, F.media, F.gallery, F.podcast, F.shop, F.booking, F.link, F.paid],
}

type Price = { price: string; per: string; equals?: string }
type Name = keyof typeof FEATURES

const PRICES: Record<'international' | 'cambodia', [Name, Price[]][]> = {
  international: [
    ['Homepage', [{ price: '$12.99', per: 'month' }, { price: '$108', per: 'year', equals: '$9 / month' }]],
    ['Publishing', [{ price: '$17.99', per: 'month' }, { price: '$150', per: 'year', equals: '$12.50 / month' }]],
    ['Commerce', [{ price: '$24.99', per: 'month' }, { price: '$210', per: 'year', equals: '$17.50 / month' }]],
    ['Premium', [{ price: '$36', per: 'month' }, { price: '$300', per: 'year', equals: '$25 / month' }]],
  ],
  cambodia: [
    ['Homepage', [{ price: '$5.99', per: 'month' }, { price: '$14.99', per: '3 months' }, { price: '$49.99', per: 'year' }]],
    ['Publishing', [{ price: '$19.99', per: 'month' }, { price: '$49.99', per: '3 months' }, { price: '$160', per: 'year' }]],
    ['Commerce', [{ price: '$9.99', per: 'month' }, { price: '$24.99', per: '3 months' }, { price: '$79.99', per: 'year' }]],
    ['Premium', [{ price: '$23.99', per: 'month' }, { price: '$59.99', per: '3 months' }, { price: '$219', per: 'year' }]],
  ],
}

export async function underCambodia(ctx: ToolContext): Promise<boolean> {
  if (/^\/cambodia(\/|$)/.test(ctx.page)) return true
  if (ctx.communityId === undefined) return false
  const r = await loadCommunities(ctx).catch(() => undefined)
  if (!r?.ok) return false
  let id: string | null | undefined = String(ctx.communityId)
  for (let hops = 0; id && hops < 10; hops++) {
    if (id === CAMBODIA_ID) return true
    id = r.parents.get(id)
  }
  return false
}

// Matches serey-api's payment checks: a lower plan is refused, also after a higher one ended.
export const PLAN_CHANGES =
  "Plans can be upgraded, never downgraded. From lowest to highest: Homepage, Commerce, Publishing, Premium. Someone who has ever had a higher plan can't buy a lower one. To stop paying, turn off auto-renew under Manage on the plan page; the plan runs until its end date."

export async function plansFor(ctx: ToolContext) {
  const region = (await underCambodia(ctx)) ? 'cambodia' : 'international'
  return {
    plans: PRICES[region].map(([name, prices]) => ({
      name,
      prices,
      features: FEATURES[name],
      ...(name === 'Publishing' || name === 'Premium' ? { storage: STORAGE } : {}),
    })),
    note: 'Try any plan free for 30 days. Cancel anytime.',
    changing_plans: PLAN_CHANGES,
  }
}
