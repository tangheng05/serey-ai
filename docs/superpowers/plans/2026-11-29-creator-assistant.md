# Creator Assistant Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A page-aware chat box in the fe-serey-web creator dashboard, backed by serey-ai, that helps creators connect their own domain or buy one (demo for Lin), then move from Substack; the Cambodia guide bot moved onto serey-ai; and one locally hosted recording of both (domains first, Cambodia last) with subtitles.

**Architecture:** serey-ai gets three owner/manager packs (`domains`, `migration`, `dashboard`) whose tools call serey-api with the creator's JWT; risky tools use signed `user-approval`. fe-serey-web gets a Next proxy (`/api/ai/assistant`) and a `CreatorAssistant` dock on `/social-media-owners/*` using AI SDK 7 `useChat`; tool parts render as cards built from the existing dashboard panels. A Playwright script records the demo against the local stack; ffmpeg burns in subtitles.

**Tech Stack:** serey-ai (Node 24 TS, Hono, AI SDK `ai@7.0.184`, postgres.js), fe-serey-web (Next 16 Pages Router, React 18, antd 4, SCSS modules, `ai@^7.0.184` + `@ai-sdk/react@^4.0.189`), Playwright 1.64, ffmpeg 9.

**Spec:** `docs/superpowers/specs/2026-11-29-creator-assistant-design.md` (approved 29 Nov 2026), plus `docs/design.md`.

## Global Constraints

- serey-ai: all M1/M1b constraints (erasable TS, `.ts` imports, `node --test`, `tsc --noEmit`, short commits, no trailers, AI SDK from `node_modules/ai/docs` only, never touch Serey's DB). Branch `m2-creator-assistant` (based on `m1b-local-knowledge`).
- fe-serey-web: its `CLAUDE.md`/`AGENTS.md` (read `node_modules/next/dist/docs/` before Next code; reuse existing components; API routes use `constants.HTTP_METHOD`, `pick`, `getHeaderParams`, `serverErrorRespond`; SCSS modules with `:global(.x)` only; `npm run lint:errors` must pass; no unit runner, Playwright for e2e). Branch `creator-assistant` from `origin/testnet`. Never push without the owner; never run `npm run build` or switch branches in the main checkout while a dev server on :3030 is up (use a worktree).
- Never read `.env*` files in fe-serey-web or serey-api. fe gets serey-ai settings only from server env `SEREY_AI_URL` and `SEREY_AI_SERVICE_KEY` (passed on the command line for local runs).
- The local fe talks to the **live global serey-api**. Implementation and tests use fakes only; no task calls a serey-api write endpoint for real. Live calls happen only in Task 12, in the owner's logged-in session (`jellyf1ns`).
- The bot never calls a pay or upload endpoint: paying (`/domain/order/khqr|crypto|stripe-session`) and Substack upload/start stay the creator's own taps inside reused panels.
- Confirm (`user-approval`) for: create order, cancel order, renew, auto-renew on, connect custom domain, disconnect, set primary, DNS add/edit/delete, nameservers, cancel import, billing-paused, readers email start. Every approved action writes `action_log`.
- Tools act on `ctx.communityId` (the dashboard's active community), never on a community id from the model.
- Languages en/kh/nl; other site languages fall back to `en`. kh/nl copy is machine-written and marked for native review.
- Free to use: no AI credits; per-owner daily token budget `DAILY_TOKEN_BUDGET` (default 200000).

## Review Focus

- Creator double-taps Confirm or the pay card re-renders: one order, one QR (approve-once already server-side; card must not re-create sessions on re-render) — Task 10 test.
- A manager (not owner) opens the domains page: chat works but offers no domain actions; it explains only the owner can (Task 1 test).
- serey-api returns 403/400 with a message (not eligible, domain taken, restricted TLD): the bot relays the plain reason, no stack or raw JSON (Task 2 test).
- Custom domain records typed wrong (`www.example.com.example.com`, CNAME at apex, old host): diagnose names the exact fix (Task 3 tests).
- Session expires mid-chat: proxy 401 → fe fires `serey:session-expired` once, panel shows a sign-in line (Task 8 + Task 9).

---

### Task 1: Sections and pack access (serey-ai)

**Files:** Modify `src/chat/request.ts`, `src/packs/types.ts`, `src/packs/pick.ts`, `src/routes/chat.ts`, `src/agent/build-agent.ts`, `src/packs/index.ts`. Create `src/packs/dashboard/pack.ts`, `src/packs/dashboard/guide.md`. Test: `test/packs.test.ts`, `test/chat.test.ts`.

**Interfaces:**
- Produces: request body gains `section?: string` (`/^[A-Z_]{1,64}$/`); `Pack.sections?: string[]` (a pack with `sections` matches only when the request's `section` is in it); `pickPack(page, section, identity, communityId, packs)`; `ToolContext.section?: string`.
- Produces: `dashboard` pack: `pages: ['/social-media-owners']`, `access: 'user'`, guide = what each dashboard area does and its deep link (domains `/social-media-owners/domains`, buy `/social-media-owners/domains/buy`, custom `/social-media-owners/domains/custom`, Substack `/social-media-owners?menu=SUBSTACK_IMPORT`, settings `/social-media-owners/community-settings`, analytics `/social-media-owners/analytics`), and the rule "domain and Substack actions are only for the platform owner".

- [ ] Step 1: failing tests: section `SUBSTACK_IMPORT` picks a pack declaring it over `dashboard`; same page without section → `dashboard`; a pack with `sections` never matches when section is absent; manager (user, not owner) on `/social-media-owners/domains` with communityId 42 → `dashboard`; owner of 42 → `domains` (use fixture packs); request with section `bad-value` → 400.
- [ ] Step 2: run → fail. Step 3: implement (section scores above any page prefix match). Step 4: `npm test && npm run typecheck`.
- [ ] Step 5: commit `Add dashboard sections and pack`.

### Task 2: serey-api client and domain read tools (serey-ai)

**Files:** Create `src/serey-api/client.ts`, `src/packs/domains/pack.ts`, `src/packs/domains/guide.md`, `src/packs/domains/tools/read.ts`. Modify `src/packs/index.ts`. Test: `test/serey-api.test.ts`, `test/domains-read.test.ts`.

**Interfaces:**
- Produces `callSereyApi<T>(ctx: ToolContext, method: 'GET'|'POST'|'PUT'|'DELETE', path: string, opts?: { query?: Record<string, string|number>; body?: unknown }): Promise<{ ok: true; data: T } | { ok: false; status: number; message: string }>`: base `config.sereyApiUrl + '/api/v2'`, `Bearer` JWT in `config.sereyApiTokenHeader`, `x-internal-proxy-secret` when set, 10 s timeout; `message` = serey-api's `message`/`error` text or "Serey could not do that right now."; never throws.
- Produces `domains` pack: `pages: ['/social-media-owners/domains']`, `access: 'owner'`, greeting/chips per spec (en/kh/nl), guide (buy vs connect, prices are per year in USD, pay methods KHQR/Stripe/crypto, ~5–30 min to go live, primary domain meaning).
- Read tools (no approval), all scoped to `ctx.communityId`, outputs exactly:
  - `suggest_domains({ keyword })` → `{ keyword, suggestions: { domain, available, price_per_year_usd }[] }`
  - `check_domain({ domain, years })` → `{ domain, available, years, price_usd, price_per_year_usd, prices_by_year }`
  - `list_my_domains({})` → `{ domains: { domain, is_primary, phase, source }[], orders: { order_id, domain, status, auto_renew, payment_method }[] }`
  - `get_domain_order({ order_id })` → `{ order_id, domain, status, last_error }`
  - Any failure → `{ error: message }` (the model relays it).

- [ ] Step 1: failing tests with a fake fetch: client sends Bearer + proxy secret to the right URL/query; 403 `{ message: 'Only the owner…' }` → `{ ok:false, status:403, message:'Only the owner…' }`; timeout → ok:false; each tool maps the serey-api fields above and passes `community_id = ctx.communityId`; a tool never reads a community id from its input.
- [ ] Step 2–4: fail, implement, pass + typecheck. Step 5: commit `Add serey-api client and domain read tools`.

### Task 3: Live DNS diagnose (serey-ai)

**Files:** Create `src/packs/domains/diagnose.ts`, `src/packs/domains/registrars.ts`, `src/packs/domains/knowledge/connect-<registrar>.md` (cloudflare, godaddy, namecheap, squarespace, porkbun, hostinger, other). Modify `src/packs/domains/tools/read.ts`. Test: `test/diagnose.test.ts`.

**Interfaces:**
- Produces `diagnose_custom_domain({ domain })` → `{ domain, phase, registrar: string|null, records: { type: 'CNAME'|'TXT', host, expected, found: string[], ok: boolean, hint: string|null }[], summary: string }`. Expected records come from `GET /community/custom-domains` (`cname_target`, `ownership_verification`, `validation_records`); found values from `node:dns/promises` (`resolveCname`, `resolveTxt`, `resolveNs`) through an injectable resolver, 3 s per lookup.
- `detectRegistrar(nameservers: string[]): string|null` by NS suffix (cloudflare.com, domaincontrol.com → godaddy, registrar-servers.com → namecheap, squarespacedns/googledomains, porkbun.com, dns-parking/hostinger).
- Hints (exact cases): host doubled (`found` contains `<host>.<domain>.<domain>` pattern or user created `www.example.com` as host) → "Type only `www` as the name; your registrar adds the domain itself."; apex CNAME required → registrar-specific workaround (ALIAS/ANAME/CNAME flattening, from the knowledge file); points elsewhere → "This record points to `<found>`; change it to `<expected>`."; missing → "Add this record."

- [ ] Step 1: failing tests for each hint, registrar detection, all-ok summary, resolver timeout → `found: []` with hint "We couldn't look this up yet; try again in a minute."
- [ ] Step 2–4. Step 5: commit `Add live DNS diagnose`.

### Task 4: Domain action tools with Confirm (serey-ai)

**Files:** Create `src/packs/domains/tools/actions.ts`, `src/db/action-log.ts`. Modify `src/packs/domains/pack.ts`. Test: `test/domains-actions.test.ts`, `test/chat.test.ts`.

**Interfaces:**
- Produces `logAction(db, { conversationId, owner, tool, input, output })`.
- Tools (all in `toolApproval` as `'user-approval'`), outputs:
  - `create_domain_order({ domain, years, payment_method: 'KHQR'|'STRIPE'|'CRYPTO', auto_renew })` → `{ order_id, domain, price_usd, years, payment_method, auto_renew }` (auto_renew only with STRIPE; tool input schema enforces)
  - `cancel_domain_order({ order_id })`, `renew_domain({ order_id, years, payment_method })` → `{ order_id, domain, price_usd, years, payment_method }`, `set_domain_auto_renew({ order_id, enabled: true })`
  - `connect_custom_domain({ domain })` → `{ domain, phase, records: { type, host, value, verified }[] }`, `disconnect_custom_domain({ domain })`, `set_primary_domain({ domain })`
  - `add_dns_record`, `update_dns_record`, `delete_dns_record` (fields as serey-api), `set_nameservers({ order_id, nameservers })` → includes serey-api `warning`
- `ToolContext` gains `conversationId` and `owner` (set in build-agent) so actions can log.

- [ ] Step 1: failing tests: each action calls the right method/path/body; on the chat route an action tool call ends the turn with an approval request and does NOT call serey-api; after a signed approval it calls serey-api once and writes one `action_log` row; a denied approval writes nothing and calls nothing.
- [ ] Step 2–4. Step 5: commit `Add domain actions behind Confirm`.

### Task 5: Migration pack (serey-ai)

**Files:** Create `src/packs/migration/{pack.ts,guide.md,tools.ts}`, `src/packs/migration/knowledge/substack-export.md`. Modify `src/packs/index.ts`. Test: `test/migration.test.ts`.

**Interfaces:**
- `migration` pack: `pages: ['/social-media-owners', '/social-media-owners/community-settings']`, `sections: ['SUBSTACK_IMPORT']` (community-settings page matches without a section), `access: 'owner'`.
- Read: `substack_import_status({})` → `{ status, posts: counts, subscribers: counts, media_items, last_error }`; `substack_import_report({})`; `readers_email_status({})` → `{ campaign_status, can_start, blockers: string[], preview: { subject } }`.
- UI: `show_substack_upload({})` → `{ community_id }` (no side effect; fe renders the wizard).
- Confirm: `cancel_substack_import({})`, `set_substack_billing_paused({ paused })`, `start_readers_email({})` (if `can_start` is false the tool returns the blockers without calling start).

- [ ] Steps as above; commit `Add Substack migration pack`.

### Task 6: Plan status, section links and daily budget (serey-ai)

**Files:** Modify `src/packs/dashboard/pack.ts`, `src/routes/chat.ts`. Create `migrations/004_assistant_usage.sql`, `src/db/usage.ts`. Test: `test/dashboard.test.ts`, `test/budget.test.ts`.

**Interfaces:**
- Dashboard tools: `get_plan_status({})` (`GET /subscription/active` → `{ status, plan_name, days_until_expiry, is_trial }`), `open_section({ section: 'domains'|'buy_domain'|'custom_domain'|'substack'|'settings'|'analytics' })` → `{ label, href }` (hrefs from Task 1).
- `assistant_usage(owner text, day date, tokens int, primary key (owner, day))`; `addUsage(db, owner, tokens)`, `usedToday(db, owner)`; over `DAILY_TOKEN_BUDGET` → the route streams one assistant text "You've reached today's assistant limit. It resets tomorrow." without calling the model.

- [ ] Steps; commit `Add plan status, section links and daily budget`.

### Task 7: AI SDK 7 in fe-serey-web

**Files:** Modify `package.json`, `package-lock.json`, `src/components/AI/Chat.js`, `src/components/AI/Message.js` (only what v7 requires).

- [ ] Step 1: create branch `creator-assistant` from `origin/testnet` in a worktree (`git worktree add ../fe-serey-web-assistant origin/testnet -b creator-assistant`).
- [ ] Step 2: `npm i ai@^7.0.184 @ai-sdk/react@^4.0.189`; read `node_modules/ai/docs` for `useChat`/`DefaultChatTransport` v7 changes; update `Chat.js`/`Message.js`.
- [ ] Step 3: `npm run lint:errors` passes; `npx next build` in the worktree compiles (or `next dev` on another port renders `/social-media-owners` without console errors via Playwright).
- [ ] Step 4: commit `Upgrade AI SDK to v7`.

### Task 8: Assistant proxy route (fe)

**Files:** Create `src/pages/api/ai/assistant.js`. Test: `e2e/assistant-proxy.spec.js` (Playwright `request` against a dev server started with `SEREY_AI_URL` pointing at a mock server the spec starts).

**Interfaces:**
- POST only; body picked `{ id, message, approvals, page, section, communityId, lang }`; headers to serey-ai: `getHeaderParams(req)` (Authorization), `x-service-key: SEREY_AI_SERVICE_KEY`, `x-serey-client-ip: cf-connecting-ip || req.socket.remoteAddress`, `content-type`; streams the response body through with serey-ai's status and `content-type`, `x-accel-buffering: no`; serey-ai 401 passes through as 401 `{ error }`; unreachable → 502 `{ error: 'assistant_unavailable' }`.

- [ ] Step 1: failing spec: forwards headers/body (mock records them), streams chunks in order, 401 passthrough, 502 when mock is down, GET → 405.
- [ ] Step 2–4: implement, `npm run lint:errors`, spec passes. Step 5: commit `Add assistant proxy route`.

### Task 9: CreatorAssistant dock (fe)

**Files:** Create `src/components/CreatorAssistant/{CreatorAssistant.js,AssistantPanel.js,pageContext.js,transport.js,CreatorAssistant.module.scss}`. Extract shared presentational pieces from `src/components/Feeds/MiniAIChat.js` (header, bubble, chips, input) into `src/components/AssistantChat/` and have `MiniAIChat` use them with no visible change. Modify `src/pages/_app.js` (mount). Translations: `src/translate/creator_assistant.js` (en/kh/nl).

**Interfaces:**
- Mount when `loggedIn && pathname.startsWith('/social-media-owners')` (all communities); old dock stays off there.
- `pageContext(pathname, menu) → { key, greeting, chips: { label, query }[], hint: boolean }` for keys `domains`, `domains_buy`, `domains_custom`, `substack`, `settings`, `home`, `other`.
- `useChat` with `transport.js`: `prepareSendMessagesRequest` sends `{ id, page: pathname, section: socialMediaOwnerActiveMenu || undefined, communityId: communityState.id, lang: ['en','kh','nl'].includes(language) ? language : 'en' }` plus either `message` (newest user message) or `approvals` (approval-responded parts of the last assistant message: `{ id: approval.id, approved, reason }`); `sendAutomaticallyWhen` = last assistant message complete with approval responses (check exact helper name in `node_modules/ai/docs`). Conversation id per community in `localStorage['creator_assistant_conv_<communityId>']`; "New chat" resets it.
- 401 → dispatch `serey:session-expired` once and show "Please sign in again."

- [ ] Step 1: Playwright spec `e2e/creator-assistant.spec.js` with the mock serey-ai: dock visible on `/social-media-owners/domains`, greeting + chips for that page, chip sends its query and the streamed text renders, Cambodia MiniAIChat unchanged on a Cambodia page (snapshot of its trigger).
- [ ] Step 2–4. Step 5: commit `Add creator assistant dock`.

### Task 10: Domain cards (fe)

**Files:** Create `src/components/CreatorAssistant/cards/{index.js,DomainResultsCard.js,ConfirmCard.js,PayCard.js,DnsChecklistCard.js,DomainProgressCard.js,LinkCard.js}`.

**Interfaces:** tool name → card: `suggest_domains`/`check_domain` → DomainResultsCard ("Pick" sends "I'll take <domain>"); any tool part in approval state → ConfirmCard (summary from input; price for orders; nameserver warning); `create_domain_order`/`renew_domain` output → PayCard rendering `DomainPaymentPanel` with `{ token, orderId, domain, priceUsd, method, autoRenew, onConnected, t }` (mounted once per order id); `connect_custom_domain`/`diagnose_custom_domain` → DnsChecklistCard (copy buttons, ✓/pending, hint text, "I've added them" sends "I've added the records for <domain>"); DomainProgressCard polls `getDomainOrders`/`getCustomDomains` every 5 s until `connected`/`active`, then offers "Make it my main address"; `open_section` → LinkCard.

- [ ] Step 1: Playwright spec with mock tool parts: each card renders from its fixture; Confirm sends an approval; PayCard mounts the panel once across re-renders (count `createDomainStripeSession`/`generateDomainKhqr` calls via route mocks = 1).
- [ ] Step 2–4. Step 5: commit `Add domain cards`.

### Task 11: Migration cards (fe)

**Files:** Create `cards/SubstackUploadCard.js` (renders `SubstackImportWizard` for `communityId`), `cards/ImportProgressCard.js` (polls `getSubstackImportStatus` every 10 s), `cards/ReadersEmailCard.js` (blockers or preview + Confirm via ConfirmCard). Map `show_substack_upload`, `substack_import_status`, `readers_email_status`.

- [ ] Playwright spec with fixtures; commit `Add migration cards`.

### Task 12: Discovery pack for the public guide bot (serey-ai)

**Files:** Create `src/packs/discovery/{pack.ts,guide.md,tools.ts}`. Modify `src/packs/index.ts`, `src/packs/support/pack.ts` (support also gets the discovery tool). Test: `test/discovery.test.ts`.

**Interfaces:**
- `suggest_communities({ topic })` (no approval; works logged out): `GET /api/v2/community/categories/list` (public), keeps published, non-deleted communities, ranks by topic match on category name + title (case-insensitive substring and token overlap), returns `{ topic, communities: { community_id, title, category, dns, icon_url }[] }` (max 6). Cache the list in memory for 10 min.
- `discovery` pack: `pages: ['*']` is taken by support, so discovery is not a separate page pack; instead `support` includes `suggest_communities` and its guide gains "when someone wants to find communities, call suggest_communities". (`discovery` folder holds the tool + guide snippet only.)
- Subscribing stays the visitor's own tap in the fe card (existing `subscribeCommunity` service), never a bot tool.

- [ ] Step 1: failing tests with a fake fetch: unpublished/deleted filtered; topic "travel" ranks a Travel-category community first; max 6; works with anonymous identity; second call within 10 min uses the cache.
- [ ] Steps 2–4. Step 5: commit `Add community suggestions`.

### Task 13: Cambodia guide bot on serey-ai (fe)

**Files:** Modify `src/components/Feeds/MiniAIChat.js` (the dock variant used on Cambodia: `_app.js` `<MiniAIChat showTrigger />` for Cambodia), `src/pages/cambodia/serey-ai.js`. Create `src/components/CreatorAssistant/cards/CommunityCard.js` (or reuse MiniAIChat's existing community card markup via the shared `AssistantChat` pieces from Task 9).

**Interfaces:**
- The Cambodia dock (no `flow` prop) switches to `/api/ai/assistant` with the Task 9 transport: `page` = current pathname, `communityId` = `selectedCountryID`, `lang` per Task 9; anonymous visitors allowed (no JWT → serey-ai anonymous identity, support pack). Its look, greeting, chips and sessionStorage history key stay; history is now server-side keyed by a per-tab conversation id.
- `suggest_communities` output → community cards with logo, title, Subscribe button (existing `subscribeCommunity` + `getSubscribeCM`; logged-out tap opens the existing login prompt).
- The `post_guide` flow (`/blog/post/new|edit`) keeps calling the old service unchanged in this round.
- `src/pages/cambodia/serey-ai.js` renders the panel open (fix the blank page: pass `isOpen`).

- [ ] Step 1: Playwright spec with the mock serey-ai on the Cambodia community (find how dev resolves the Cambodia community locally, e.g. host `cambodia.localhost:3031`, and document it in the spec): dock visible; Khmer chip sends text and streamed reply renders; a `suggest_communities` fixture renders cards with Subscribe; `post_guide` page still posts to `/api/ai/chatbot-stream`.
- [ ] Steps 2–4: implement, `npm run lint:errors`, spec passes. Step 5: commit `Move the Cambodia guide bot to serey-ai`.

### Task 14: Local stack and the demo video

One video, two parts: the dashboard domain assistant first, the Cambodia guide bot last.

**Files:** Create in fe worktree `scripts/demo/save-session.mjs`, `scripts/demo/record-demo.mjs`, `scripts/demo/subtitles.mjs`; `.gitignore` entries `demo-output/`, `scripts/demo/.session.json`.

**Interfaces:**
- Local stack: `docker compose up -d db` + `npm run db:migrate` + `npm run knowledge:sync` + `npm start` in serey-ai (port 8080, real `XAI_API_KEY`, `SEREY_API_URL` = live global API); fe worktree `SEREY_AI_URL=http://localhost:8080 SEREY_AI_SERVICE_KEY=<serey-ai SERVICE_KEY> npx next dev -p 3031`.
- `save-session.mjs`: headed Chromium on `http://localhost:3031`; the owner signs in as `jellyf1ns`; saves `storageState` to `scripts/demo/.session.json` (gitignored; never printed).
- `record-demo.mjs`: 1280×720, `recordVideo`, slowMo ~80 ms, scripted beats with cue timestamps, in this order:
  1. Dashboard (signed in as `jellyf1ns`): open `/social-media-owners/domains` → open chat → "Connect my own domain" → type domain → Confirm → checklist → "I've added them" → diagnose; then "Find me a domain" → results → pick → years/KHQR → Confirm → pay card shown. Stops before scanning/paying unless `--pay` is passed (owner decides at recording time).
  2. Last part, Cambodia site: open the Cambodia community home → open the guide bot → ask a Help Center question in Khmer → answer → "Find me travel communities" → community cards → tap Subscribe on one.
  Writes `demo-output/cues.json`.
- `subtitles.mjs`: cues → `demo-output/serey-ai-demo.srt` (English subtitles; Khmer on-screen replies get an English subtitle line saying what was answered), then `ffmpeg -i video.webm -vf subtitles=serey-ai-demo.srt -c:v libx264 -crf 20 demo-output/serey-ai-demo.mp4`.

- [ ] Step 1: bring up the stack; `curl localhost:8080/health` ok; the dock appears at `http://localhost:3031/social-media-owners/domains` when signed in, and the guide bot on the local Cambodia community.
- [ ] Step 2: owner runs `save-session.mjs` and signs in. Step 3: dry run without recording; fix flakiness. Step 4: record; produce mp4 + srt; watch the result and check every subtitle matches what's on screen.
- [ ] Step 5: commit the scripts (not the outputs) `Add assistant demo recording scripts`.
