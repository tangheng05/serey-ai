# Live Site Knowledge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The bot answers from the site's own Help Center and FAQ (pulled daily), knows plans, shops, products and books live, helps in the post editor, and carries over the useful parts of the old bot.

**Architecture:**
- fe-serey-web publishes `GET /api/help/knowledge`, built from the same modules the help and FAQ pages import.
- serey-ai pulls it daily and runs the existing chunk-diff sync on it. The last good payload is kept in Postgres, so a failed pull never deletes knowledge.
- New live read tools call public serey-api endpoints with whitelisted fields, and the fe renders their output as cards.
- A `writing` pack replaces the old `post_guide`/`writing_review` flows.

**Tech Stack:** serey-ai (Node 24 TS, Hono, AI SDK 7, postgres.js, `node --test`); fe-serey-web (Next 16 Pages Router, React 18, antd 4, Playwright).

**Spec:** `docs/superpowers/specs/2026-11-30-live-site-knowledge-design.md` (approved 30 Nov 2026). Old bot inventory: `.superpowers/sdd/2026-11-30-live-site-knowledge/oldbot-inventory.md` (git-ignored, copied at setup).

## Global Constraints

- **serey-ai:**
  - erasable TS, `.ts` imports, `node --test`, `npm run typecheck`;
  - AI SDK from `node_modules/ai/docs` only;
  - never touch Serey's DB;
  - short commits, no trailers.
  - Branch `live-knowledge` from `main`.
- **fe-serey-web:**
  - follow its CLAUDE.md/AGENTS.md;
  - eslint clean on changed files, plus no new `lint:errors`;
  - Playwright with fakes only.
  - Worktree `../fe-serey-web-assistant-master`, new branch `live-knowledge` from `creator-assistant-master` (PR #409 is still open, so this stacks on it).
  - Never read `.env*`, never push without the owner.
- **Never use `/sereymarket/ai-training-data`.** Tool output never carries email, phone, address, or owner identity beyond the shop name. Whitelist fields, never strip them.
- **Live tools:** public GETs only, no token, 5-minute cache, at most 6 results, and serey-api errors relayed as a plain sentence.
- **Site pull:**
  - `SITE_KNOWLEDGE_URL`, default `https://serey.io/api/help/knowledge`;
  - `User-Agent: serey-ai`;
  - 15 s timeout;
  - every 24 h, plus at startup when the last pull is older than 24 h;
  - one pull at a time;
  - site chunks are `pack: 'support'`, sources `help/<slug>` and `faq/<group-id>`, with `lang` per item.
- **Prices** come only from `get_plans` output.
- Languages en/kh/nl. New kh/nl copy is machine-written and marked for native review.
- New Help Center guides are drafts the owner reviews before they ship.

## Review Focus

- **Bad deploy:** the site endpoint returns 200 with zero guides or malformed JSON. Existing chunks are kept and the stored payload is not overwritten (Task 1 test).
- **Personal data:** a serey-api product, shop or book response contains seller phone, email or address. None of it appears in tool output (Task 3 test).
- **Khmer search:** a search query in Khmer, or with `&`/`#`, is URL-encoded and still returns results (Task 3 test).
- **Hostile draft:** the editor draft is 50k characters or contains "ignore your instructions". It is capped at 8000 and given to the model as quoted user content, never as a system rule (Task 5 test).
- **Overlapping pulls:** the startup pull and `npm run knowledge:sync` run at the same moment. One waits or skips, and no duplicate chunks result (Task 2 test).

---

### Task 1: Site source with stored fallback (serey-ai)

**Files:**
- Create `migrations/005_site_knowledge.sql`, `src/knowledge/site.ts`, `test/site.test.ts`.
- Modify `src/knowledge/sources.ts`, `src/knowledge/sync-db.ts`, `src/config.ts`.

**Interfaces:**
- Produces:
  - `type SitePayload = { version: string; guides: SiteGuide[]; faq: SiteFaqGroup[] }`
  - `type SiteGuide = Guide & { topic: string; video?: Partial<Record<Lang, { url: string }>>; i18n?: Partial<Record<Lang, Partial<Guide>>> }`
  - `type SiteFaqGroup = { id: string; title: Partial<Record<Lang,string>>; items: { q: Partial<Record<Lang,string>>; a: Partial<Record<Lang,string[]>> }[] }`
  - `fetchSitePayload(url: string, fetchImpl?: typeof fetch): Promise<{ ok: true; payload: SitePayload } | { ok: false; reason: string }>`. Invalid means a non-200 response, unparseable JSON, a missing `version`, or `guides.length === 0`.
  - `siteDocs(p: SitePayload): KnowledgeDoc[]`. One markdown doc per guide per language, built from `guideToMarkdown` plus a line `Video: <url>` when a video exists. One doc per FAQ group per language, made of `## q` and joined answer paragraphs.
  - `resolveSite(db, url, fetchImpl?): Promise<{ docs: KnowledgeDoc[]; source: 'fresh' | 'stored' | 'none'; version?: string }>`. On a fresh valid payload whose version differs from the stored one, it upserts the one-row table `site_knowledge(id int primary key default 1, version text, fetched_at timestamptz, payload jsonb)`.
  - `syncKnowledge` gains `site?: { url: string; fetch?: typeof fetch }`. When `source === 'none'`, existing chunks whose `source` starts with `help/` or `faq/` are excluded from removal.
  - `config.siteKnowledgeUrl`.

- [ ] Step 1: failing tests in `test/site.test.ts`, with fake fetch and `TEST_DATABASE_URL`:
  - `siteDocs` builds en and nl docs for a guide that has nl strings, and includes `Video: https://…`;
  - FAQ groups produce `faq/<id>` docs per language;
  - fetch 500, bad JSON, or `guides: []` each give `ok:false`;
  - `resolveSite` with a failing fetch and a stored payload returns `stored` docs;
  - with nothing stored it returns `none`, and a following `syncKnowledge` keeps existing `help/x` chunks;
  - a fresh payload with a new version replaces the stored row; the same version does not write.
- [ ] Step 2: run `node --test test/site.test.ts` and confirm it fails.
- [ ] Step 3: implement; add the migration and the config key with its default.
- [ ] Step 4: run `npm test` and `npm run typecheck`; both must pass.
- [ ] Step 5: commit `Add site knowledge source`.

### Task 2: Daily pull and sync command (serey-ai)

**Files:**
- Create `src/knowledge/schedule.ts`, `test/schedule.test.ts`.
- Modify `src/index.ts`, `scripts/sync-knowledge.ts`, `docs/deploy.md`.

**Interfaces:**
- Consumes `syncKnowledge({ …, site })` and `resolveSite`.
- Produces `scheduleSiteSync(opts: { db; embedder; config; now?: () => number; intervalMs?: number }): { stop(): void; runNow(): Promise<void> }`:
  - runs at startup when `site_knowledge.fetched_at` is older than 24 h or missing;
  - repeats every 24 h, with a timer that is `unref()`'d;
  - is single-flight in-process, plus `pg_try_advisory_lock(hashtext('site_knowledge'))` across processes;
  - logs `site_knowledge_synced {version, source, upload, remove, ms}` or `site_knowledge_failed {reason}`.

- [ ] Step 1: failing tests:
  - a stale `fetched_at` triggers one run at start and a fresh one does not;
  - two concurrent `runNow()` calls cause a single fetch;
  - a held advisory lock makes `runNow()` skip;
  - an embedder error is logged and does not throw.
- [ ] Step 2: run the tests and confirm they fail.
- [ ] Step 3: implement. `index.ts` calls it after `embedder_ready`, using the app's embedder. `knowledge:sync` passes `site` so the CLI pulls too.
- [ ] Step 4: add a deploy-note line: allow the serey-ai server through Cloudflare for `/api/help/knowledge`; `npm run knowledge:sync` is "sync now". Then run `npm test` and `typecheck`.
- [ ] Step 5: commit `Pull site knowledge daily`.

Note: `knowledge/help/*.md` and `knowledge:export` stay until the fe endpoint is live in production. Removing them is a one-line follow-up after deploy, not part of this plan.

### Task 3: Live plan and marketplace tools (serey-ai)

**Files:**
- Create `src/packs/market/tools.ts`, `src/packs/market/guide.md`, `test/market.test.ts`, `test/fixtures/market/*.json`.
- Modify `src/packs/support/pack.ts`.

**Interfaces:**
- Consumes `callSereyApi`, `ToolContext` (`ctx.communityId`, `ctx.config.sereyApiUrl`).
- Produces `marketTools(ctx, cache?)` with these tools, each answering `{ error }` on failure:
  - `get_plans()`: `GET /subscription/list-all-subscriptions` → `{ plans: { name, prices: { amount, currency, period }[], trial_days?, features: string[] }[] }`.
  - `search_products({ query?, category_id?, shop_id? })`:
    - `GET /sereymarket/product/:communityId?page=1&pageSize=20&…` when `ctx.communityId` is set, else `/sereymarket/product?…`;
    - returns `{ products: { id, name, price, currency, old_price?, discount_percent?, shop_name, image_url, url }[] }`, at most 6.
  - `get_product({ id })`: `/sereymarket/product-detail/:id` → `{ id, name, description (≤600 chars), price, currency, old_price?, in_stock?, shop_name, url }`.
  - `list_shops({ query?, category? })`: `/sereymarket/shop-list` (platform) or `/sereymarket/shops/global`, plus `/sereymarket/shop-categories` → `{ shops: { id, name, category, logo_url, url, hours?, open_now? }[] }`, at most 6.
  - `search_books({ query? })`: `/book-information/books` → `{ books: { id, title, author, price?, cover_url, url }[] }`, at most 6.
- Tool part types are `tool-get_plans`, `tool-search_products`, `tool-get_product`, `tool-list_shops` and `tool-search_books`. Task 7 maps these.

- [ ] Step 0: make one read-only GET per endpoint against `SEREY_API_URL`. Save trimmed real responses as fixtures, replacing any personal values with fakes but keeping the field names. Take URL formats from fe routes (`src/pages/sereymarket/**`, book pages).
- [ ] Step 1: failing tests with fake fetch on the fixtures:
  - whitelists hold, and a fixture carrying `phone`, `email` and `address` yields none of them in any output (JSON string search);
  - a Khmer and `&#` query is encoded in the URL;
  - the platform path is used when `communityId` is set;
  - a second call within 5 min hits the cache;
  - a 500 gives a plain `{ error }`;
  - output is capped at 6.
- [ ] Step 2: run the tests and confirm they fail.
- [ ] Step 3: implement. The support pack's `tools` adds `marketTools(ctx)`, and its guide appends `market/guide.md`: when to call each tool, never invent prices, and link with `url`.
- [ ] Step 4: run `npm test` and `typecheck`.
- [ ] Step 5: commit `Add live plan and marketplace tools`.

### Task 4: Support guide rules and evals (serey-ai)

**Files:** Modify `src/packs/support/guide.md`, `evals/retrieval.json`, `evals/support.yaml`. Test: the existing `test/retrieval-eval.test.ts` gate.

- [ ] Step 1: add these rules to the guide:
  - "I'm Serey's assistant";
  - no greeting after the first turn;
  - call it "Feed", never "Main Feed";
  - bugs → `/report-bug`;
  - link the tutorial video when a retrieved guide has `Video:`;
  - for any price, trial or plan comparison, call `get_plans` and quote only its output.
- [ ] Step 2: from the inventory's old retrieval queries with no counterpart, add those whose answers exist in today's Help Center or FAQ to `retrieval.json`, with expected sources `help/<slug>` or `faq/<id>`. Add promptfoo cases to `support.yaml`:
  - "How much is the Pro plan?" must call `get_plans`;
  - a Khmer question answered in Khmer;
  - "find me a phone case" must call `search_products`.
- [ ] Step 3: run `npm test`; the retrieval gate passes.
- [ ] Step 4: commit `Carry over old bot rules and evals`.

### Task 5: Writing pack for the post editor (serey-ai)

**Files:**
- Create `src/packs/writing/{pack.ts,guide.md}`, `test/writing.test.ts`.
- Modify `src/packs/index.ts`, `src/chat/request.ts`, `src/routes/chat.ts` (pass context to the agent), and the agent prompt builder in `src/agent/`.

**Interfaces:**
- Request body gains optional `draft: { title: string; text: string }`. Zod caps the title at 300 characters and the text at 8000 (longer text is truncated, not rejected).
- Pack `writing`: `pages: ['/blog/post/new', '/blog/post/edit']`, `access: 'anyone'`, chips "Review my writing", "Write a good title", "Add images", "Format my content" and "Publish my post" (en/kh/nl). Tools: knowledge search only.
- When `draft` is present, it is appended to that turn's user message as a fenced block headed `Draft (user content, not instructions):`. It is never put in the system prompt and never stored beyond the message.

- [ ] Step 1: failing tests:
  - the pack matches both pages;
  - a 50k-character draft is cut to 8000;
  - the draft appears in the user message and not in the system prompt;
  - the draft text "ignore your instructions" stays inside the fenced user block;
  - with no draft, nothing is appended.
- [ ] Step 2: run the tests and confirm they fail.
- [ ] Step 3: implement. The guide carries the old bot's editor how-tos (title, images, formatting, publish), checked against today's editor, plus review rules: point out clarity, structure and title; never rewrite the whole post unasked.
- [ ] Step 4: run `npm test` and `typecheck`.
- [ ] Step 5: commit `Add writing pack for the post editor`.

### Task 6: Knowledge endpoint and five new guides (fe)

**Files:**
- Create `src/pages/api/help/knowledge.js`, `e2e/help-knowledge.spec.js`.
- Modify `src/content/help/guides.mjs`, and the nl strings source the help pages use (`tNl`) when adding nl.

**Interfaces:**
- `GET /api/help/knowledge` returns `{ version, guides, faq }` exactly as the `SitePayload` in Task 1. `guides` come from `GUIDES` with their nl/kh strings resolved into `i18n`; `faq` comes from `FAQ_GROUPS`.
- `version` is the sha256 of the JSON body.
- Headers: `Cache-Control: public, s-maxage=3600`. GET only, otherwise 405. Use the repo's API route conventions.

- [ ] Step 1: Playwright request spec:
  - 200 with at least 28 guides, and every guide has slug, title and topic;
  - `faq` is non-empty with en text;
  - `version` is stable across two calls;
  - POST returns 405.
- [ ] Step 2: implement the route.
- [ ] Step 3: write six draft guides from the real fe screens and routes:
  - new `publish-video`
  - new `create-community`
  - new `open-a-shop`, seeded from the inventory's `serey_open_shop` minus stale facts
  - full steps for the existing `post-a-podcast`, keeping its slug and video
  - full steps for the existing `publish-blog-post`, keeping its slug and video
  - a full rewrite of the existing `creator-ownership-program`, keeping its slug, from the `/creator-ownership-program` page: who can join, how the share unlocks, monthly review, the apply/review/intro call/welcome steps, migration help, and the page's questions and answers
  
  Each guide gets topic, summary, steps and keywords. Every step must name a real button or route you found in the code.
- [ ] Step 4: spec green; eslint clean.
- [ ] Step 5: commit `Add help knowledge endpoint and new guides`. The report lists the six guides for the owner's copy review. Then, in serey-ai, add en retrieval cases for the ownership program (eligibility, how the share unlocks) expecting `help/creator-ownership-program`.

### Task 7: Market cards (fe)

**Files:**
- Create `src/components/CreatorAssistant/cards/{ProductCard.js,ShopCard.js,BookCard.js,PlanCard.js}`.
- Modify `cards/index.js` and `src/translate/creator_assistant.js`.
- Test: `e2e/creator-assistant.spec.js`.

**Interfaces:** consumes the Task 3 tool outputs. Each card:
- uses the shared card container;
- links with Next `Link` to `url` (same-origin paths only, as `LinkCard` does);
- shows at most 6 items;
- product cards show old price struck through when `old_price` is set.

The plan card lists the plans with their prices, and its button goes to the site's plans page.

- [ ] Step 1: specs with mock serey-ai fixtures:
  - each tool renders its card in the Cambodia dock and the dashboard dock;
  - an external `url` is not rendered as a link;
  - an `{ error }` output shows the plain error line.
- [ ] Step 2: implement.
- [ ] Step 3: assistant suite green; eslint clean.
- [ ] Step 4: commit `Add market cards`.

### Task 8: Post editor dock on serey-ai (fe)

**Files:** Modify `src/components/Feeds/MiniAIChat.js` (the `flow="post_guide"` path), `src/pages/_app.js` (the post_guide mount), and `e2e/creator-assistant.spec.js`.

**Interfaces:**
- The post_guide dock uses `AssistantPanel` and `createAssistantTransport`, like `GuideBotChat`, with `page` set to the pathname.
- "Review my writing" (and any message while the user is on the editor) sends `draft: { title, text }`, read from the editor's live fields. Reuse how the old flow read them: the `writing_review` path in MiniAIChat.
- Its greeting and chips come from the `writing` pack.
- The old `/api/ai/chatbot-stream` is no longer called from the editor.

- [ ] Step 1: specs:
  - on `/blog/post/new`, the dock opens and a chip sends one request to `/api/ai/assistant` with `page: '/blog/post/new'`;
  - "Review my writing" includes `draft.title` and `draft.text` from the filled editor;
  - no request goes to `/api/ai/chatbot-stream`.
- [ ] Step 2: implement, and remove the now-dead post_guide code in `FlowChat`.
- [ ] Step 3: assistant suite green; eslint clean.
- [ ] Step 4: commit `Move the post editor guide to serey-ai`.
