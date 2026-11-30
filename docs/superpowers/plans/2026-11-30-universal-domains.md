# Universal Domain Assistant Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A platform owner can buy or connect a domain from the assistant on any dashboard page, is handed to it from anywhere else (including platform subdomains), pays by card in Safari on the first tap, and is helped until the domain is live. The assistant knows the screen, the user and the platform, and suggests communities knowing which ones the user already joined.

**Architecture:**
- serey-ai: the `domains` pack becomes the owner's pack for the whole dashboard (dashboard + domain tools). The migration pack gains the domain tools too. Non-owners keep the `dashboard` pack.
- serey-ai: the instructions get a plain description of the screen and the username. The support pack gets one handoff tool.
- fe: Stripe opens its tab synchronously, a handoff card, a Domains-page auto-send, a "Check again" chip, and Confirm cards that name the platform.

**Tech Stack:** serey-ai (Node 24 TS, AI SDK 7, `node --test`); fe-serey-web (Next 16 Pages Router, React 18, antd 4, Playwright with fakes).

**Spec:** `docs/superpowers/specs/2026-11-30-universal-domains-design.md` (approved 30 Nov 2026).

## Global Constraints

- serey-ai branch `universal-domains` from `main`; fe worktree `../fe-serey-web-assistant-master`, branch `universal-domains` from `creator-assistant-master` (PR #409 still open). The live site is serey.io.
- serey-ai: erasable TS, `.ts` imports, `node --test`, `npm run typecheck`; AI SDK from `node_modules/ai/docs` only; never touch Serey's DB.
- fe: follow AGENTS.md; eslint clean on changed files and `npm run lint:errors` exits 0; Playwright with fakes only; never read `.env*`; never push.
- Domain actions stay `user-approval`. Paying is always the owner's own tap.
- Domain tools are only given to the platform's owner: `access: 'owner'` (signed in, and `communityId` in `ownedCommunityIds`).
- Prices, statuses and dates come only from tools.
- kh/nl copy is machine-written and marked for native review.
- Short commits, no trailers.
- **Subdomains.** Every platform has its own subdomain (`dns`, e.g. `cambodia.serey.io`). The site picks the platform from the hostname, but on `/social-media-owners` the platform is chosen in the page (`communityState`) and does not follow the subdomain. Domain tools and links always target the request's `communityId` (the platform the dashboard has selected), never the hostname being browsed.
- **Subscriptions are private.** A user's subscriptions are read only with that user's own JWT, only for that user, never cached across users, and only community ids leave the tool.

## Review Focus

- **A manager asks to buy.** A signed-in user who is not the owner, on the dashboard, gets the `dashboard` pack with no domain tools, and its guide's owner-only answer (Task 1 test).
- **No platform.** A signed-in user who owns nothing asks on the Feed. They get a plain sentence and the plans link, with no button (Task 3 test).
- **Popup still blocked.** `window.open` returns null. The owner sees an "Open payment page" link to the checkout URL (Task 4 test).
- **Reload after handoff.** Reloading the Domains page, or a double mount, does not send the handed-over request again (Task 5 test).
- **Foreign platform in the URL.** `communityId` in the handoff URL is not one the user owns. It is ignored, and the page keeps its normal platform (Task 5 test).
- **Asked from a platform subdomain.** The owner is on `cambodia.serey.io` and taps the handoff button. It goes to `https://serey.io/social-media-owners/domains?...`, not to the subdomain (Task 5 test).
- **Two users, one cache.** User A's subscriptions never show up in user B's community suggestions (Task 7 test).

---

### Task 1: Owner pack on every dashboard page (serey-ai)

**Files:**
- Modify `src/packs/domains/pack.ts`, `src/packs/domains/guide.md`, `src/packs/migration/pack.ts`, `src/packs/dashboard/guide.md`, `src/packs/index.ts`.
- Test `test/packs.test.ts`.

**Interfaces:**
- Produces:
  - `domains` pack: `pages: ['/social-media-owners']`, `access: 'owner'`, `tools = { ...dashboardTools(ctx), ...domainReadTools(ctx), ...domainActionTools(ctx) }`, `toolApproval: domainActionApproval`, `guide = dashboard guide + domains guide`.
  - Chips: "Get a domain", "Connect my own domain", "My domains and orders" (keep the existing en/kh/nl).
  - In `packs`, `domains` comes before `dashboard`, so an owner wins on equal prefix length and a non-owner falls through to `dashboard`.
  - The migration pack's tools and `toolApproval` add the domain read/action tools and `domainActionApproval`; its guide appends the domains guide.

- [ ] Step 1: failing tests in `test/packs.test.ts`:
  - `pickPack('/social-media-owners/analytics', undefined, user([42]), 42, realPacks).id === 'domains'`, and its tool names include `create_domain_order`, `diagnose_custom_domain` and `get_plan_status`;
  - the same page for `user([7])` with `communityId` 42 gives `'dashboard'`, whose tools have no `create_domain_order`;
  - anonymous gives `'support'`;
  - `/social-media-owners/community-settings` for owner 42 gives `'migration'`, with `create_domain_order` in its tools and `domainActionApproval` keys in its `toolApproval`;
  - the `domains` guide is under 700 words;
  - the dashboard guide mentions `/#subscription-plans` for users who own no platform.
  - Update the existing `'domains'` expectations to the new pages.
- [ ] Step 2: run `node --test test/packs.test.ts`; it fails.
- [ ] Step 3: implement.
  - `domains/guide.md` gains these lines:
    - When the owner says "check again" or a domain is not live, call `diagnose_custom_domain` again.
    - When the owner names their registrar, follow that registrar's connect guide via `search_knowledge`.
    - Before an order or a connect, say which platform it is for.
  - `dashboard/guide.md` keeps its owner-only rule and adds: a user with no platform is told domains are for platform owners, with the plans link `/#subscription-plans` (the site has no standalone plans page).
- [ ] Step 4: `npm test` and `npm run typecheck` pass.
- [ ] Step 5: commit `Give owners domain tools on every dashboard page`.

### Task 2: Screen and user in the instructions (serey-ai)

**Files:**
- Create `src/agent/screens.ts`.
- Modify `src/agent/instructions.ts`, `src/agent/build-agent.ts`.
- Test `test/agent.test.ts`.

**Interfaces:**
- Produces `describeScreen(page: string, section?: string): string | undefined`. This is an en table:
  - every `/social-media-owners` page;
  - the dashboard menus (`constants.SOCIAL_MEDIA_OWNER_MENU` keys in the fe, e.g. `BLOG`, `SHOP`, `SUBSTACK_IMPORT`);
  - `/`, `/blog/post/new`, `/blog/post/edit`, `/help`.
  - Each entry is one plain line saying what the user sees. A section wins over the page.
- `buildInstructions(pack, ctx: { lang; page; loggedIn; username?: string; section?: string; platform?: { title: string; dns: string | null } })`. The context line becomes `Context: language=…; page=…; screen=<describeScreen or page>; logged_in=…; user=<username>; platform=<title> (<dns>)`. `user=` is present only when signed in; `platform=` only when known.
- `platformFor(ctx: ToolContext): Promise<{ title: string; dns: string | null } | undefined>` in `src/agent/screens.ts`, looking up `ctx.communityId` in the same cached `/community/categories/list` data `suggest_communities` uses (export a loader from `src/packs/discovery/tools.ts` rather than fetching twice). An unknown id gives `undefined`; a fetch error gives `undefined` and never fails the chat.

- [ ] Step 1: failing tests:
  - `describeScreen('/social-media-owners/analytics')` contains "Analytics";
  - `describeScreen('/social-media-owners', 'SUBSTACK_IMPORT')` contains "Substack";
  - an unknown page gives `undefined`, and the context line falls back to the page;
  - the instructions for a user contain `user=alice`, and for anonymous contain no `user=`;
  - a username is sanitized to `[\w.-]{1,64}` before it goes in;
  - `platformFor` with a cached list containing id 42 (`Cambodia`, `cambodia.serey.io`) gives that; id 999 gives `undefined`; and the context line then has `platform=Cambodia (cambodia.serey.io)`;
  - a title with `;` or a newline is flattened so it can't add context fields.
- [ ] Step 2: run it; it fails.
- [ ] Step 3: implement. Take the menu keys and their meaning from `../fe-serey-web-assistant-master/src/pages/social-media-owners/index.js` and the fe constants.
- [ ] Step 4: `npm test` and `npm run typecheck` pass.
- [ ] Step 5: commit `Tell the assistant the screen and the user`.

### Task 3: Domain handoff from outside the dashboard (serey-ai)

**Files:**
- Create `src/packs/support/handoff.ts`.
- Modify `src/packs/support/pack.ts`, `src/packs/support/guide.md`.
- Test `test/handoff.test.ts`.

**Interfaces:**
- Produces `handoffTools(ctx: ToolContext)`:
  - It returns `{}` unless `ctx.identity.kind === 'user'`; otherwise it returns `{ open_domains_assistant }`.
  - Input: `{ request: string }`, capped at 500 characters.
  - Output when the user owns a platform: `{ url: '/social-media-owners/domains?assistant=<encodeURIComponent(request)>&communityId=<id>' }`. The id is `ctx.communityId` when owned, else `ownedCommunityIds[0]`.
  - Output when the user owns none: `{ error: 'Domains are for platform owners. You can start a platform from the plans page.' }`.
- Tool part type `tool-open_domains_assistant`; Task 5 renders it.

- [ ] Step 1: failing tests:
  - anonymous gets no `open_domains_assistant`;
  - an owner of 42 with `communityId` 42 gets a URL with `communityId=42`;
  - an owner of 7 on community 42 gets `communityId=7`;
  - a Khmer and `&#` request is encoded;
  - a 2000-character request is cut to 500;
  - a user with no platforms gets the error sentence and no `url`.
- [ ] Step 2: run it; it fails.
- [ ] Step 3: implement. Support `tools` spreads `handoffTools(ctx)`. The guide gains one line: when a signed-in user asks to buy or connect a domain, call `open_domains_assistant` with their words and tell them to tap the button.
- [ ] Step 4: `npm test` and `npm run typecheck` pass; the support guide stays under 700 words.
- [ ] Step 5: commit `Hand domain requests to the dashboard`.

### Task 4: Stripe tab on the first tap (fe)

**Files:**
- Modify `src/components/SocialMediaOwner/DomainPaymentPanel.js` (`handleStripe`) and its translations for the link label.
- Test `e2e/creator-assistant.spec.js`.

**Interfaces:**
- `handleStripe` with `stripeNewTab` runs `const tab = window.open('', '_blank')` before any `await`. Pass no `noopener`: with it, `window.open` returns null.
- It then sets `tab.opener = null`, and after the session arrives sets `tab.location.href = checkout_url`.
- On error it calls `tab.close()` and shows the existing error.
- If `tab` is null, it keeps `checkout_url` and renders an `Open payment page` link (`target="_blank" rel="noopener noreferrer"`).

- [ ] Step 1: failing specs, where the mocked session request resolves after 500 ms:
  - `window.open` is called before the session request resolves (spy via `page.addInitScript`);
  - when `window.open` returns null, the link with the fake checkout URL appears;
  - on a 500 from the session request, the opened tab is closed and the error shows.
- [ ] Step 2: run them; they fail.
- [ ] Step 3: implement.
- [ ] Step 4: assistant suite green, eslint clean, `npm run lint:errors` exits 0.
- [ ] Step 5: commit `Open the Stripe tab on the first tap`.

### Task 5: Handoff card and Domains-page auto-send (fe)

**Files:**
- Create `src/components/CreatorAssistant/cards/HandoffCard.js`.
- Modify `cards/index.js`, `src/components/CreatorAssistant/CreatorAssistant.js`, `src/translate/creator_assistant.js`.
- Test `e2e/creator-assistant.spec.js`.

**Interfaces:**
- Consumes `tool-open_domains_assistant` from Task 3.
- `HandoffCard` renders a button linking to `output.url`, which must be a site-relative path (reuse `LinkCard`'s check). On the main site host it links the path as is; on any other host (a platform subdomain) it links `https://<main site host><path>`. Take the main host from the fe's existing config/constant for the main site, not a hard-coded string. `{ error }` shows the plain error line.
- On `/social-media-owners/domains`, when the URL has `assistant`, `CreatorAssistant`:
  - if `communityId` is one the user owns, makes it the active community (the same way the dashboard switcher does);
  - removes both params with `router.replace(..., { shallow: true })` before sending;
  - starts a new chat, opens the panel, and sends the text once (guarded by a ref).

- [ ] Step 1: failing specs with mock serey-ai fixtures:
  - on the Feed dock, a `tool-open_domains_assistant` output renders the button with the URL;
  - an external URL renders no link;
  - on a platform subdomain host (set via the Playwright base URL or a host override the e2e config supports), the button's href is the absolute main-site URL;
  - opening `/social-media-owners/domains?assistant=I%20want%20a%20domain&communityId=<owned>` sends exactly one `/api/ai/assistant` request with that text, and the URL no longer has `assistant`;
  - a reload sends nothing more;
  - an un-owned `communityId` keeps the default platform.
- [ ] Step 2: run them; they fail.
- [ ] Step 3: implement.
- [ ] Step 4: assistant suite green, eslint clean, `lint:errors` exits 0.
- [ ] Step 5: commit `Hand domain requests to the Domains page`.

### Task 6: Check again and the platform on Confirm (fe)

**Files:**
- Modify `src/components/CreatorAssistant/cards/DnsChecklistCard.js`, `cards/ConfirmCard.js`, `src/translate/creator_assistant.js`.
- Test `e2e/creator-assistant.spec.js`.

**Interfaces:**
- `DnsChecklistCard` shows a `ChatChips` chip "Check again" (en/kh/nl) when not every record is verified. Its query is "Check my domain again.", sent via `ctx.send`.
- `describeAction` for `create_domain_order` and `connect_custom_domain` appends "for <platform name>" from the active community's title, which the card gets through `ctx`.

- [ ] Step 1: failing specs:
  - a `diagnose_custom_domain` output with one unverified record shows "Check again", and tapping it sends one request with that query;
  - all records verified shows no chip;
  - the Confirm card for `create_domain_order` contains the fixture platform's name.
- [ ] Step 2: run them; they fail.
- [ ] Step 3: implement.
- [ ] Step 4: assistant suite green, eslint clean, `lint:errors` exits 0.
- [ ] Step 5: commit `Add check again and name the platform on confirm`.

### Task 7: Smarter community suggestions (serey-ai)

**Files:**
- Modify `src/packs/discovery/tools.ts` and `src/packs/discovery/guide.md`.
- Test `test/discovery.test.ts`.

**Interfaces:**
- `Suggestion` gains `description: string | null`, the category's `description` from `/community/categories/list`, trimmed to 200 characters.
- For a signed-in user, `suggest_communities` also reads the user's subscriptions with their JWT. Find the endpoint the fe's `getSubscribeCM` uses (`/community-subscriber/list-by-current-user`) and which serey-api base it is on.
  - Each suggestion gets `subscribed: boolean`.
  - Ranking puts not-yet-subscribed communities first, at equal score.
  - The subscription list is never put in the shared community cache. Cache it at most 60 s, keyed by username, or don't cache it.
  - Anonymous users get no `subscribed` field and no extra request.
  - If the subscription read fails, suggestions still return without `subscribed`.
- The output keeps the 6-item cap and the existing fields (`community_id, title, category, dns, icon_url`).
- Guide lines:
  - Match on the category and its description as well as the title.
  - Say "you're already in X" for subscribed ones and suggest new ones first.
  - Never call a community by a name that isn't in the tool output.

- [ ] Step 1: failing tests with fake fetch:
  - `description` comes through;
  - for user A subscribed to 3, suggestion 3 has `subscribed: true` and ranks after an equal-score unsubscribed one;
  - user B's call right after shows no `subscribed: true` from A (no cross-user cache);
  - anonymous makes exactly one fetch and has no `subscribed` key;
  - a 500 on the subscriptions read still returns communities.
- [ ] Step 2: run it; it fails.
- [ ] Step 3: implement.
- [ ] Step 4: `npm test` and `npm run typecheck` pass; the support guide stays under 700 words.
- [ ] Step 5: commit `Know joined communities when suggesting`.

### Task 8: Community card uses the tool's subscribed flag (fe)

**Files:**
- Modify `src/components/CreatorAssistant/cards/CommunityCard.js`.
- Test `e2e/creator-assistant.spec.js`.

**Interfaces:**
- Consumes Task 7's `subscribed`.
- `CommunityCard` seeds its `subscribed` set from `output.communities[].subscribed`, then merges the `getSubscribeCM` result as today, so the button shows **Subscribed** at once without waiting.
- A community link keeps opening `https://<dns>` (its own subdomain).

- [ ] Step 1: failing specs:
  - a `suggest_communities` output with `subscribed: true` shows a disabled **Subscribed** button before any subscriptions request resolves (delay the fake);
  - an unsubscribed one still subscribes with one request;
  - a community name opens `https://<dns>`.
- [ ] Step 2: run them; they fail.
- [ ] Step 3: implement.
- [ ] Step 4: assistant suite green, eslint clean, `lint:errors` exits 0.
- [ ] Step 5: commit `Show joined communities at once`.

After Task 8, the owner runs the spec's success check on live: one real card purchase in Safari on a desktop and on an iPhone, the Feed handoff, and a GoDaddy connect.
