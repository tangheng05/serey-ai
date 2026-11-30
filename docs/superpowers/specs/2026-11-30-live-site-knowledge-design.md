# Live site knowledge: Help Center, FAQ, plans and marketplace

Design approved by the owner on 30 Nov 2026. New how-to guides go into the site Help Center as drafts the owner reviews.

## Why

The bot should answer from what the site already says and shows, and stay current without anyone copying content into serey-ai. Today the Help Center reaches the bot only through a manual export (`npm run knowledge:export` with `FE_REPO_PATH`), as English-only snapshots in `knowledge/help/`. The FAQ page is not in the bot at all. The bot also knows nothing about shops, products or plan prices. The old bot (SEREY-chatbot) knew the marketplace, but through `/sereymarket/ai-training-data`, which leaks customer email, phone and address publicly.

The owner's words: content keeps being edited in code; "we pull the new info every day … so it will be up to date each day if we decide to change or add anything"; the bot should know "all the shops/products … just like what we used to have, but much faster and better"; and "live data of serey plan too".

## Goals

- Help Center guides and the FAQ page reach the bot automatically, in every language the site has for them (en, nl today; kh where present). An edit is live in the bot within a day of the fe deploy.
- One source of truth: the bot reads the same data the pages render, so they cannot drift.
- Live answers about plans (names, prices, what's included), and about shops and products (search, details, shop lists), always current.
- Faster than the old bot: no bulk training dump, small cached live calls.

## Non-goals

- No editor or CMS: content stays in fe code and is deployed as now.
- No change to how the Help Center or FAQ pages look.
- No personal data: never use `/sereymarket/ai-training-data`, and never return seller or customer contact details.
- No buying from the bot: product and plan tools only read. Buying stays the visitor's own tap on the site.

## Anti-goals (a failure even if it works)

- The bot quotes a plan price from FAQ text that differs from the live plan list.
- A failed or empty daily pull wipes the bot's knowledge.
- The pull spikes memory or blocks chat on the server.

## Approaches considered

1. **The site publishes its own content; serey-ai pulls it daily (chosen).** fe-serey-web serves one public JSON endpoint built from the same modules the pages import. serey-ai fetches it once a day and re-embeds only changed chunks with the existing sync.
2. **serey-ai reads the fe repo from GitHub daily.** Needs a GitHub token on the server and breaks when files move.
3. **serey-ai scrapes the rendered pages.** Fragile to design changes, and picks up navigation and buttons as content.

For the marketplace and plans, a daily copy was rejected in favour of live tools: prices and stock change more often than daily, and live calls carry no copy of anyone's data. If live keyword search proves too literal for fuzzy questions ("a gift for my mum"), a daily product index can be added later.

## Design

### fe-serey-web: `GET /api/help/knowledge`

- Public, read-only Pages Router API route that follows the repo's API route conventions.
- Builds its response from `src/content/help/index.mjs` (`GUIDES`, `TOPICS`) and `src/translate/faq.js` (`FAQ_GROUPS`).
- Returns `{ version, guides, faq }`:
  - `guides` keep their existing fields (slug, topic, title, summary, sections, steps, faqs, cta) plus every translation the help pages render (for example the Dutch strings from `tNl`).
  - `faq` holds groups, each with items `{ q: {lang: text}, a: {lang: string[]} }`.
  - `version` is a hash of the body.
- Cache header so a CDN can cache it for about an hour. No auth.

### serey-ai: the daily pull

- A new source type next to `knowledge/` and pack knowledge: `site`.
- On a timer (every 24 h, plus once at startup when the last pull is older than 24 h), serey-ai fetches `SITE_KNOWLEDGE_URL`. The default is the production fe origin plus `/api/help/knowledge`.
- It turns each guide and each FAQ group into markdown per language, reusing `guideToMarkdown` and chunking. Sources are tagged `help/<slug>` and `faq/<group-id>`, with the right `lang` on each.
- It merges the result with the repo knowledge and pack knowledge, then runs the existing `syncKnowledge` diff. Only changed chunks are embedded, using the embedder already loaded in the app.
- Safety:
  - **Failed fetch:** a timeout, a non-200 response, unparseable JSON, or zero guides counts as failed. The pull logs `site_knowledge_failed`, keeps the existing chunks and retries next cycle.
  - **Unchanged content:** an unchanged `version` does nothing.
  - **Concurrency:** only one pull runs at a time.
- `npm run knowledge:sync` also pulls the site source, so the "sync now" path is the same command.
- `knowledge/help/*.md` snapshots and `knowledge:export` are retired once the site source is live.
- Logs: `site_knowledge_synced { version, upload, remove, ms }`.

### serey-ai: live tools (support pack, anyone, no approval)

All tools use `callSereyApi` against public endpoints, send no token, cache for 5 minutes, and return trimmed fields only.

- **`get_plans()`**
  - Calls `GET /subscription/list-all-subscriptions`.
  - Returns plan name, price(s) and billing period, trial length if any, and a short features list.
  - The guide says this tool, not knowledge text, is the authority for prices.
- **`search_products({ query?, category_id?, shop_id? })`**
  - Calls `GET /sereymarket/product` with `txtSearch`, `category_id` and `shop_id`, scoped to the visitor's platform via `ctx.communityId` when there is one, and global otherwise.
  - Returns at most 6 products as `{ id, name, price, currency, shop_name, image_url, url }`.
- **`get_product({ id })`**
  - Calls `GET /sereymarket/product-detail/:id`.
  - Returns the description (trimmed), price, stock or availability, the shop and the URL.
- **`list_shops({ query?, category? })`**
  - Calls `/sereymarket/shop-list` (platform) or `/sereymarket/shops/global`, plus `/sereymarket/shop-categories`.
  - Returns at most 6 shops as `{ id, name, category, logo_url, url }`.
- No contact fields (email, phone, address, owner identity beyond the shop name) ever leave a tool. Tools whitelist fields rather than strip them.
- A serey-api error is relayed as a plain sentence, as the existing tools do.

### fe: product and shop cards

Product and shop results render as cards in both docks (dashboard and Cambodia):
- **Product card:** image, name, price and shop, linking to the product page.
- **Shop card:** logo and name, linking to the shop.

They use the shared card container. A small follow-on in the same plan.

### Carried over from the old bot (owner asked 30 Nov: "look into our old bot … reuse … improve it")

Source: inventory of github.com/tangheng05/SEREY-chatbot (2026-11-30).

- **Tutorial videos:** the site payload includes each guide's `video` field (per language). The bot links the tutorial video when one exists, as the old bot did for 9 guides.
- **Books:** a `search_books({ query? })` live tool on the public `/book-information/books`, with the same whitelist and card rules as products.
- **Shops:** `list_shops` adds hours and open state when serey-api returns them. Product whitelists add discount fields (old price, discount %).
- **Missing how-tos become Help Center guides** (owner reviews the copy).
  - Five new guides are written from the real fe screens and routes and added to fe `src/content/help/guides.mjs`, so the site and the bot get them together:
    - publish a video
    - publish a podcast episode
    - create a community/platform
    - publish a blog post (full steps; today's guide is a stub)
    - open a shop
  - The old bot's "open a shop" text is the starting point; its stale facts are not.
- **Writing help in the post editor:** a `writing` pack for `/blog/post/new` and `/blog/post/edit`.
  - It answers how-to questions about the editor and reviews the draft on request.
  - The fe sends the draft (title plus plain text, capped at 8000 characters) as page context on a review request only.
  - It replaces the old `post_guide` and `writing_review` flows, which still call the old service. The fe `post_guide` dock moves onto `/api/ai/assistant` like the Cambodia dock did.
- **Small rules into the support guide:** identity ("I'm Serey's assistant"), no greeting on follow-up turns, "Feed" naming, and report-a-bug pointing to `/report-bug`.
- **Evals:** port the old retrieval queries that have no counterpart, and add a Khmer answer case and the plan-price case.
- **Not ported:**
  - the `ai-training-data` endpoint and its transforms;
  - telling buyers to contact sellers by Telegram or phone;
  - Mem0 memory keyed by an unauthenticated `user_id`;
  - `##LINKS##` text markers;
  - the daily full-collection wipe;
  - weather, token-price and fundraiser chunks;
  - stale facts: 8.5%/1.2% fees, a "20–25%" referral, `/tutorials`, explorer and Cambodia travel pages, and "two languages".
- **Stays on the old service for now:** `categorize-post` (fe `src/pages/api/posts/categorize.js`, `src/pages/api/ai/substack-categories.js`), `summarize-post` (via serey-api), and the website builder. Moving those is a separate project, so the old service can't be switched off yet.

## Constraints

- serey-ai: erasable TS, `.ts` imports, `node --test`, AI SDK from `node_modules/ai/docs`, never touch Serey's DB, short commits, no trailers.
- fe: its CLAUDE.md/AGENTS.md (read `node_modules/next/dist/docs/` before Next code; API route conventions; Playwright only).
- Endpoint shapes for plans and marketplace must be checked against the real serey-api responses (read-only GET calls) before writing the whitelists.
- Memory: the pull reuses the loaded embedder and embeds in small batches.

## Settled after the builder check (marked: my call)

- **Prices in FAQ and guide text** (my call): don't filter text and don't edit fe content.
  - The support guide says to call `get_plans` for any price, trial or plan comparison question, and to answer prices only from its output, even when retrieved knowledge mentions a number.
  - An eval case checks that a price question triggers `get_plans`.
  - Removing hand-typed prices from the FAQ page is the owner's choice for later.
- **Pack and language of site chunks** (from the code):
  - Site chunks are `pack: 'support'`, like today's `knowledge/help` chunks, so every pack that searches support knowledge sees them.
  - `lang` is the item's language (en, nl, and kh where present).
  - Search already ranks by relevance with only a small boost for the visitor's language (`search.ts`), so a Khmer visitor whose question has no kh text gets the en chunks, and the model answers in Khmer.
- **Sync when the site can't be reached** (my call):
  - The last good payload is stored in Postgres: a one-row `site_knowledge` table holding version, fetched_at and the JSON.
  - Every sync (daily, startup and `knowledge:sync`) builds site chunks from a fresh fetch. If the fetch fails, it falls back to that stored payload.
  - So a failed pull never looks like a deletion.
  - With no stored payload and no fetch, the site source is skipped and its existing chunks are left untouched (they are excluded from removal).
- **Cards** (from the code): fe maps tool parts `tool-<name>` to cards in `src/components/CreatorAssistant/cards/index.js`, as `CommunityCard` does for `suggest_communities`. That mapping is shared by the dashboard dock (`CreatorAssistant.js`) and the Cambodia dock (`src/components/Feeds/GuideBotChat.js`). The new `ProductCard` and `ShopCard` follow the same pattern.
- **Marketplace routes** (from fe `src/services/sereymarket.js`):
  - Scoped products use `GET /sereymarket/product/:community_id?page=1&pageSize=20&txtSearch=&category_id=&shop_id=`, and global products use `/sereymarket/product?...`.
  - fe calls these with `serverAxiosV2`, without a user token.
  - The builder confirms with one read-only GET each that they answer anonymously, and writes field whitelists from the real responses.
- **Site URL** (from fe `HELP_ORIGIN`): `SITE_KNOWLEDGE_URL` defaults to `https://serey.io/api/help/knowledge`.
  - The pull sends a plain `User-Agent: serey-ai`.
  - If Cloudflare challenges it, the fallback is the stored payload, and the deploy note says to allow the serey-ai server IP for that path.

## Left to the builder

- Exact field names in each whitelist, once real responses are seen.
- Product and shop URL formats: copy them from the fe routes.
- Batch size for embedding, and the jitter on the daily timer.
