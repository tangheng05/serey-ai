# Universal Domain Assistant Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A platform owner can buy or connect a domain from the assistant on any dashboard page, is handed to it from anywhere else, pays by card in Safari on the first tap, and is helped until the domain is live.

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

## Review Focus

- **A manager asks to buy.** A signed-in user who is not the owner, on the dashboard, gets the `dashboard` pack with no domain tools, and its guide's owner-only answer (Task 1 test).
- **No platform.** A signed-in user who owns nothing asks on the Feed. They get a plain sentence and the plans link, with no button (Task 3 test).
- **Popup still blocked.** `window.open` returns null. The owner sees an "Open payment page" link to the checkout URL (Task 4 test).
- **Reload after handoff.** Reloading the Domains page, or a double mount, does not send the handed-over request again (Task 5 test).
- **Foreign platform in the URL.** `communityId` in the handoff URL is not one the user owns. It is ignored, and the page keeps its normal platform (Task 5 test).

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
- `buildInstructions(pack, ctx: { lang; page; loggedIn; username?: string; section?: string })`. The context line becomes `Context: language=…; page=…; screen=<describeScreen or page>; logged_in=…; user=<username>`. `user=` is present only when signed in.

- [ ] Step 1: failing tests:
  - `describeScreen('/social-media-owners/analytics')` contains "Analytics";
  - `describeScreen('/social-media-owners', 'SUBSTACK_IMPORT')` contains "Substack";
  - an unknown page gives `undefined`, and the context line falls back to the page;
  - the instructions for a user contain `user=alice`, and for anonymous contain no `user=`;
  - a username is sanitized to `[\w.-]{1,64}` before it goes in.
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
- `HandoffCard` renders a button linking to `output.url`, same-origin only (reuse `LinkCard`'s check). `{ error }` shows the plain error line.
- On `/social-media-owners/domains`, when the URL has `assistant`, `CreatorAssistant`:
  - if `communityId` is one the user owns, makes it the active community (the same way the dashboard switcher does);
  - removes both params with `router.replace(..., { shallow: true })` before sending;
  - starts a new chat, opens the panel, and sends the text once (guarded by a ref).

- [ ] Step 1: failing specs with mock serey-ai fixtures:
  - on the Feed dock, a `tool-open_domains_assistant` output renders the button with the URL;
  - an external URL renders no link;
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

After Task 6, the owner runs the spec's success check on live: one real card purchase in Safari on a desktop and on an iPhone, the Feed handoff, and a GoDaddy connect.
