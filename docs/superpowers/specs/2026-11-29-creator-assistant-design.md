# Creator assistant in the dashboard — design

Date: 29 Nov 2026. Status: draft for approval. Builds on `docs/design.md` (serey-ai) and milestones M2 (domains) + M4 (migration).

## Intent

Creators manage their platform in the dashboard (`/social-media-owners/*` on fe-serey-web). Today the AI chat is a
Cambodia-only public widget on the old Python bot: it trusts the browser's username, speaks only English, never sees
the creator's account, and is switched off on every dashboard page. The owner wants the new serey-ai assistant inside
the dashboard: a small chat box that knows which page you are on, suggests the next step, and can actually do the two
flows that matter most right now: **getting a domain** (buy or connect your own) and **moving from Substack**. It must
feel smooth enough to show in a demo video to the owner's boss. Afterwards the public chat moves to serey-ai too and
the old service is retired.

## Goals

- One small chat dock on every dashboard page, for every community (not only Cambodia), for logged-in owners.
- Page-aware: on open it greets for the current page and shows 2–3 one-tap suggestions for it; a small hint dot on
  the button when the page has a useful suggestion. No pop-ups.
- Domains, end to end in chat: suggest names → availability + real prices → pick → years / auto-renew / pay method →
  Confirm creates the order → pay card (the existing KHQR / Stripe / crypto panel) → progress until live → offer
  "make primary". Connect own domain: Confirm connect → DNS checklist with copy buttons and live ✓ per record →
  "I've added them" runs a live check that says exactly what's wrong → progress until active. Look after: status,
  renew, auto-renew, primary, DNS records, nameservers.
- Substack, end to end in chat: how to export → upload card (the existing wizard: upload, AI sort, review) → import
  progress → report → readers email preview → Confirm send.
- Answers in the creator's language (en, kh, nl; other site languages fall back to en).
- Fast: first words ≈ 2 s; cards appear as soon as their tool result arrives.

## Non-goals (this round)

- Replacing the post-writing guide (`post_guide` / writing review) and retiring the old server (next round).
- YouTube / podcast sync and Hive import in chat (the bot links to their existing pages).
- Charging AI credits for the assistant (it is free; protected by rate limits and a daily budget).
- New serey-api endpoints. Everything needed exists (mapped 29 Nov 2026).

## Anti-goals (a failure even if it "works")

- Money moves, readers get emailed, DNS/nameservers change, or anything is deleted without the creator tapping Confirm.
  Paying is always the creator's own tap inside the pay card; the bot never calls a pay endpoint.
- The bot sees or changes data the creator couldn't by clicking (everything goes through serey-api with their JWT).
- The bot invents prices, statuses or steps instead of reading them from tools.
- The chat covers the dashboard's own controls or pops up uninvited.
- Two different-looking chats in the product.

## Constraints

- fe-serey-web rules (its CLAUDE.md): Next 16 Pages Router, React 18, antd 4, SCSS modules, plain JS; reuse existing
  components rather than restyling copies; API routes follow the `getHeaderParams` / `serverErrorRespond` pattern;
  `npm run lint:errors` before commits; work on a task branch merged into `testnet`; never force-push; `master` only
  with the owner's go-ahead.
- Browser never calls serey-ai directly: a Next API route adds the service key, forwards the user's JWT and the real
  client IP (`x-serey-client-ip`), and streams the response through. No CSP change.
- serey-ai rules unchanged (approvals signed with `TOOL_APPROVAL_SECRET`, approve-once, owner isolation, no user text in
  logs). The client sends only its newest message or approval responses; history is server-side.
- Testing happens against real serey-api; domain purchases and reader emails are real side effects.

## Approaches considered

| | Approach | Verdict |
|---|---|---|
| **A** | **New dashboard assistant with the same look as MiniAIChat, on AI SDK 7 `useChat` + serey-ai, tool results rendered as cards built from existing dashboard panels** | **Picked** (owner: "do what's creator-friendly"). Smoothest, safest (Confirm cards), strongest demo; keeps one look. |
| B | Bolt serey-ai into the existing `MiniAIChat` file | Mixes the old custom SSE (`chunk/links/done`) with the AI SDK stream in one component; fragile, and the public chat would break while we change it. |
| C | Answer-and-link guide only (no cards, no actions in chat) | Least work, but it's the "fixed flows" bot the new service is meant to replace. |

Shared panel UI (header, bubbles, chips, input, markdown renderer from `src/utils/chat-markdown.js`) is extracted from
`MiniAIChat` so the dashboard assistant and, next round, the public chat render identically.

## Design

### Pieces

1. **fe proxy** `src/pages/api/ai/assistant.js`: POST only; picks `{id, message?, approvals?, page, section?,
   communityId?, lang}`; forwards `Authorization` (via `getHeaderParams`), adds `x-service-key` (server env
   `SEREY_AI_SERVICE_KEY`), `x-serey-client-ip` (from `cf-connecting-ip`, else the socket); streams serey-ai's
   `/v1/chat` response body through unchanged (same headers, no buffering). A serey-ai 401 `session_expired` becomes a
   401 the client turns into the existing `serey:session-expired` event. Server env `SEREY_AI_URL`.
2. **fe `CreatorAssistant`** (dock + panel, `src/components/CreatorAssistant/`): mounted in `_app.js` when
   `loggedIn && pathname.startsWith('/social-media-owners')`, for every community; the old dock stays off there.
   Uses AI SDK 7 `useChat` with a transport whose request sends only the newest user message or the approval
   responses, plus `page` (pathname), `section` (the active `SOCIAL_MEDIA_OWNER_MENU` key when on the dashboard home),
   `communityId` (the dashboard's active community from `communityState`), and `lang`. Conversation id per community in
   `localStorage`; "New chat" button.
3. **Page context → greeting and chips**: a small table in fe keyed by page/section (domains hub, buy, custom, the
   Substack section, community settings, dashboard home, everything else) giving greeting + chips in en/kh/nl, and
   whether to show the hint dot. Chips send their query as the user's message.
4. **Cards** (one component per tool / part type, reusing dashboard components):
   - `domain_results` — suggestion list with availability and price per year; "Pick" sends the choice.
   - `confirm` — renders any tool part in approval state: plain-language summary of what will happen (from the tool
     input), the price when there is one, warning text for risky ones (nameservers), Confirm / Cancel.
   - `pay` — embeds `DomainPaymentPanel` for the created order (method fixed at order time, as today).
   - `checklist` — DNS records to add with copy buttons and live verified/pending per record (same data and helpers
     as `CustomDomainSetup`: `buildDnsRecords`, `custom-domain-phase`).
   - `progress` — step tracker that polls status (domain order / custom domain phase / Substack import status) until
     done; the same tool the bot reads.
   - `upload` — embeds `SubstackImportWizard` for the active community (upload, AI sort, review, start); its start is
     the creator's own tap with its existing consent checkbox.
   - `link` — "Open <section>" buttons that deep-link inside the dashboard.
5. **serey-ai packs** (new): `dashboard` (pages `/social-media-owners`, owner), `domains`
   (`/social-media-owners/domains`, owner), `migration` (`/social-media-owners` with section `SUBSTACK_IMPORT`, and
   community settings, owner). Pack picking extends to `page + section`. Each has `guide.md`, `knowledge/*.md`,
   and tools calling serey-api with the creator's JWT:
   - read (run immediately): domain eligibility, my domains + orders, suggestions, search (price), order status,
     custom-domain status, **live DNS diagnose** (serey-ai resolves CNAME/TXT itself and compares with what the
     domain needs: "you typed the name twice", "record still points to the old host"), DNS records, nameservers;
     Substack import status, report, readers counts, campaign preview + blockers; plan status (`/subscription/active`).
   - confirm (`user-approval`, signed): create domain order (domain, years, pay method, auto-renew), cancel order,
     renew, auto-renew on, connect custom domain, disconnect, set primary, DNS add/edit/delete, nameservers (with the
     API's warning), cancel import, readers email start (shows blockers instead when not allowed), billing-paused.
   - UI-only (bot returns a card, the creator acts in it): pay, Substack upload/start.
   - Every confirmed action writes `action_log` (who, tool, input, output).
6. **Daily budget**: per-creator daily token budget in serey-ai (carry-over R17), with a friendly "you've reached
   today's assistant limit" reply.

### Flow sketch (buy a domain)

```
[Creator on /social-media-owners/domains] taps 💬 → "Hi! Want a domain for <Platform>? [Find me a domain] [Connect my own]"
→ "Find me a domain" → bot: domain_results card (khmerfood.com $12/yr ✓, khmerfood.co …)
→ taps khmerfood.com → bot asks years / pay method (chips) → confirm card "Buy khmerfood.com for 1 year, $12, pay with KHQR" [Confirm]
→ Confirm → order created → pay card (KHQR QR, countdown) → creator scans → progress card: Paid ✓ → Registering → Connected ✓
→ bot: "khmerfood.com is live. Make it your main address? [Yes, make primary]" → confirm → done
```

### Rollout

1. serey-ai: packs + tools + page/section picking + action log + daily budget; deploy to the VPS.
2. fe-serey-web: AI SDK 5-beta → 7 upgrade (retest `src/components/AI/Chat.js`), proxy, `CreatorAssistant`, cards,
   page context; branch → `testnet` (test.serey.io).
3. Demo recording (see open questions).
4. Next round: public Cambodia chat + post guide + discovery on serey-ai with the shared panel; old server off.

## Decided by the owner

- Assistant lives in the dashboard as a small chat box that knows the page and suggests next steps; creator-friendly
  choices left to the builder (29 Nov 2026).
- Cover the domain and migration flows; demo video for the boss at the end.
- The Cambodia guide bot also moves to serey-ai this round (same look, Help Center answers, community suggestions with Subscribe), and the demo is one video: dashboard domains first, Cambodia guide bot last; recorded locally with subtitles, using the `jellyf1ns` account (29 Nov 2026).
- The demo is about domains, answering Lin's request: "what he would think is really cool is if the creators support
  bot could help adding custom domain name on Serey. Or if they can help with buying domain names." So the demo shows
  (1) connecting a domain the creator already owns, start to live, and (2) buying a domain, all from the chat on the
  domains page. Domains are built and polished first; Substack follows in the same release (29 Nov 2026).
- Community managers who can open the dashboard get the chat box too; domain and Substack actions are offered only to
  the platform owner, because serey-api only allows owners (builder check, my call).

## My calls (check these)

- Approach A; dashboard first, public chat next round.
- Free to use (no AI credits), rate limits + daily budget instead.
- Payment and Substack upload stay the creator's own taps inside reused panels; the bot never calls pay or upload.
- Every community gets it (not only Cambodia), owners only.
- kh/nl copy machine-written, flagged for native review.

## Left to the builder

Exact card props and layout, the page-context table wording, polling intervals, the AI SDK 7 client approval API
details (check `node_modules/ai/docs`), how `section` reaches the pack picker, and test strategy (Playwright smoke for
fe, `node --test` for serey-ai).
