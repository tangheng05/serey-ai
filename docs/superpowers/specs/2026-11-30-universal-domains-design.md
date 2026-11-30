# Universal domain assistant — design

Status: approved, 30 Nov 2026.

## Why

The owner told investors that platform owners can add or buy a domain just by telling their Serey AI assistant, and it does the rest. The investors will try it themselves on live Serey. Every path they might take has to work without help.

## What works today

- The `domains` pack (serey-ai) only runs on `/social-media-owners/domains`. It searches and checks names, quotes yearly USD prices, creates orders (Confirm step), shows a pay card (KHQR, Stripe, crypto), follows the order until the domain is live, and offers "make it the main address".
- On other dashboard pages the `dashboard` pack answers. It has no domain tools; its "Get a domain" chip only points to the Domains page.
- Outside the dashboard the `support` pack answers. It knows nothing about the owner's domains.
- Connecting an existing domain: the assistant lists DNS records; the owner adds them at their registrar by hand. Registrar guides already exist (`src/packs/domains/knowledge/connect-*.md`). `diagnose_custom_domain` explains what is still wrong, only when asked.
- The prompt gets `page=<path>` and the request carries `section` (the dashboard menu), but neither is explained to the model.
- Stripe on Safari: `DomainPaymentPanel` calls `window.open(checkout_url)` after an `await`, so Safari can block the tab on the first tap.

## Goals

1. On every owner dashboard page, the owner can type "I want a domain" (or "connect my domain x.com") and finish the whole flow in that chat: search, price, Confirm, pay, live.
2. Outside the dashboard, a signed-in owner who asks for a domain gets one button that opens the dashboard Domains page with the assistant open and their request already sent.
3. Card payment works on the first tap in Safari (desktop and iOS).
4. Connecting an existing domain: the assistant gives the steps for the owner's registrar and a "Check again" action that re-runs the diagnosis until the domain is live.
5. The assistant knows what page and dashboard menu the owner is on, in plain words, and answers for that screen.

## Non-goals

- Changing DNS at another registrar on the owner's behalf (no registrar API logins, no Domain Connect).
- Buying domains on public pages or for people who don't own a platform.
- Creating a platform for someone who has none. They get a plain answer that domains are for platform owners, with the link to the plans page.

## Anti-goals

- An investor ends up in a dead end: "I can't do that here", a blocked pay tab, a domain stuck "pending" with no next step.
- The assistant quotes a price, status or date it did not get from a tool.
- Any payment or DNS change without the owner's Confirm tap.

## Approaches

- **A. Domain tools on every dashboard page (chosen by the owner).** The dashboard pack gets the domain tools, their approvals and the domains guide. Most faithful to "just tell your AI". Cost: a bigger prompt and tool list on every dashboard message.
- **B. Handoff to the Domains page.** The assistant offers a button that opens the Domains page with the request carried over. Smaller and safer, but one extra click. Kept for pages outside the dashboard only.
- **C. Domain tools everywhere, including public pages.** Rejected: heavier prompt for every visitor, and buying needs a signed-in owner anyway.

## Design

### serey-ai

- **One owner pack for the whole dashboard.** The pack serving `/social-media-owners` includes the domain read and action tools, `domainActionApproval`, and the domains guide next to the dashboard guide, so `/social-media-owners/domains` and every other dashboard page behave the same. Whether `domains` merges into `dashboard` or stays a separate pack matched on all dashboard pages is the builder's call; the result must be one pack per request, with the domain tools present for owners.
- Non-owners (managers, users) on the dashboard keep today's answer: the owner has to do it. The domain tools already refuse non-owners; the guide says so plainly.
- **Page context in words.** A table maps each dashboard path and `section` menu to one plain line (e.g. `ANALYTICS` → "Analytics: visitors and audience numbers of the platform"). The instructions' `Context:` line gains `screen=<that line>`. Unknown pages fall back to the path. en text only; the model answers in the user's language.
- **Domain handoff outside the dashboard.** The support pack gets a tool `open_domains_assistant({ request })` for signed-in users. It returns `{ url: '/social-media-owners/domains?assistant=<urlencoded request>' }`; the fe renders it as a button. No order is made from the support pack.
- **Check again.** After `connect_custom_domain` or a diagnosis that is not live, the guide tells the model to offer a "Check again" chip that calls `diagnose_custom_domain` again. When the owner names their registrar, the model uses that registrar's guide.

### fe-serey-web

- **Stripe on Safari.** On the pay tap, open a blank tab synchronously, then set its location to the checkout URL when it arrives; close it and show the error line if the request fails. If the browser still blocks it, show a plain "Open payment page" link.
- **Handoff button.** A card for `tool-open_domains_assistant` that links (same-origin only) to the URL. On `/social-media-owners/domains`, an `assistant` query param opens the dock and sends that text as the first message once, then removes the param from the URL.
- **Check again chip** reuses `ChatChips` on the DNS checklist / diagnosis card.
- The dock already sends `page` and `section`; no change.

### Knowing who they are

- The instructions' `Context:` line gains `user=<username>` for signed-in users, so the assistant can address them. Remembering preferences is a separate, later project.

## Constraints

- serey-ai and fe rules from both repos' CLAUDE.md/AGENTS.md. Domain actions stay `user-approval`.
- Live-only facts (prices, statuses, dates) come from tools.
- kh/nl copy is machine-written and marked for native review.
- Builds on branch `live-knowledge` (serey-ai) and the fe worktree branch of the same name, after the live-site-knowledge plan's Task 8.

## Success check

On live Global, a fresh owner account with a platform:
1. On the Analytics page types "I want a domain for my platform", picks a name, confirms, pays by card in Safari, and sees "live" in the same chat.
2. On the Feed asks the assistant for a domain, taps the button, and lands on the Domains page with the request already answered.
3. Connects an existing GoDaddy domain using the given steps and "Check again" until it is live.

## Settled after the builder check

- **Which platform (Claude's call).** The handoff URL carries `communityId` as well as the request. The Domains page uses it only if the signed-in user owns that platform; otherwise it keeps its normal choice. Every Confirm card for an order names the platform the domain will be attached to, so the owner sees it before agreeing.
- **Sending the handed-off request once (Claude's call).** The Domains page removes `assistant` and `communityId` from the URL before sending, and sends into a new conversation, so a reload or double mount never resends it.
- **No platform (Claude's call).** For a signed-in user who owns no platform, `open_domains_assistant` returns `{ error }` with the plain sentence that domains are for platform owners, and the reply links the plans page. No button is shown.
- **Testing payment (owner).** A real purchase on live Global has already been tested end to end by the owner. Automated tests use fakes; after the Safari fix ships, the owner repeats one real card purchase in Safari (desktop and iPhone) on live.
- **Where the dock runs.** It mounts on every `/social-media-owners` page (`_app.js`, `isLandingBuilderPage`), so goal 1 needs no new mount. The Feed is outside the dashboard and is served by the handoff.

## Left to the builder

- Merging `domains` into `dashboard` vs matching one pack on all dashboard pages.
- The exact page/menu descriptions (taken from the real fe menus in `src/pages/social-media-owners/index.js` and `constants.SOCIAL_MEDIA_OWNER_MENU`).
- Token budget: keep the combined guide within the existing guide-size tests.
