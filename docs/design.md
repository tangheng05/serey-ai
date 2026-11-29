# Serey AI service (new AI server) — design

Date: 28 Nov 2026. Status: approved 28 Nov 2026. Milestones in `docs/milestones.md`.

## Why

Serey's AI runs on an older, separate server (`AI_CHATBOT_BASE_URL`, code not in our repos). It answers
from fixed flows, can't see a creator's account, and trusts whatever username the browser sends. The
owner wants one new, fast AI service that:

1. is the **guide bot** (post writing help, community discovery: what the old bot does today),
2. is the **support chat** for anyone on the site,
3. is a **dashboard helper** that can actually do things for creators: first buying or connecting a
   domain, then migration (Substack, YouTube, podcast) and the other dashboard sections,
4. is easy to extend: a new section is a new folder, not a rewrite.

## Goals

- Answers grounded in Serey's own knowledge (RAG), in the user's language (en, kh, nl).
- Creator actions done in the chat with rich cards (domain results, pay, DNS checklist, progress).
- Fast: first words on screen in about 2 s, search under 150 ms.
- Updating the bot never needs a website or serey-api deploy.

## Non-goals (v1)

- Moving `/api/builder/chat`, `/api/summarize-post` and `/api/categorize-post` off the old server.
  They stay there until a later phase. The old server stays up until everything has moved.
- Voice, images in chat, general chit-chat unrelated to Serey.

## Anti-goals (a failure even if it "works")

- The bot pays, deletes, sends email or changes DNS/nameservers without the user tapping Confirm.
- The bot invents an answer instead of saying it doesn't know and handing over.
- The bot reads data the logged-in user couldn't see by clicking.
- The chat feels slower than the old one.

## Constraints

- **New repo `serey-ai`**, in the company GitHub account (not a personal one), sibling of `serey-api`.
  Own server, PM2, Node 24, like the API server.
- **No database access to Serey.** Every account read or action goes through existing serey-api
  endpoints with the **user's own JWT**, so serey-api's permission checks (owner-only domains, etc.)
  stay the single source of truth.
- **Payments stay in serey-api.** The bot creates an order through the existing endpoint and shows
  the existing pay methods (Stripe link, KHQR, crypto). Webhooks don't move.
- Browser never calls the AI server directly: it goes through a Next API route in fe-serey-web (same
  pattern as `src/pages/api/ai/chatbot-stream.js`), which adds the service key and forwards the user's
  token. No CSP change needed.
- Chat UI: extend the existing `MiniAIChat` (render cards in it) rather than building a second chat
  panel (repo rule: reuse existing UI).
- Testing happens on live Global (no testnet). The AI server keeps its own Postgres, never the live DB.

## Approaches considered

| | Approach | Verdict |
|---|---|---|
| A | Extend the old AI server | Code not available; trusts browser-sent usernames; can't safely act. Rejected. |
| B | Build the bot inside serey-api | Safe, but every bot change needs an API deploy and AI load shares the API's server. Was the first pick for domains only. |
| C | Anthropic Managed Agents | Hosted loop + a sandbox per chat that we don't need; slower to start, extra runtime cost, beta. All tools still have to call back to serey-api. Rejected. |
| **D** | **New `serey-ai` microservice on the xAI Grok API, our own tool loop, own server** | **Picked.** Owner asked for a separate server and repo, and for Grok; the bot now covers many sections and needs its own release cycle; a failure there can't take serey-api down. |

Knowledge storage, two options:

| | Option | Verdict |
|---|---|---|
| K1 | xAI Collections (hosted index, hybrid search) | Rejected after the build started: search is a network hop on every question, and Khmer quality can't be measured or tuned. |
| **K2** | **Own Postgres 18 + pgvector, local embeddings** | **Picked.** One database we already run, hybrid search in one SQL query, embeddings computed in-process so Grok stays the only external API. The knowledge base is small, so the model's RAM is the only real cost. |

## Design

### Stack (my calls)

Picked after web research (28 Nov 2026, sources in the conversation):

| Layer | Pick | Why (and what lost) |
|---|---|---|
| Runtime | Node 24, TypeScript run directly by Node's built-in type stripping (no build step) | Tool schemas and card payloads are where bugs hide; types catch them. Team writes JS today, so only erasable TS syntax (no enums). |
| HTTP | Hono on `@hono/node-server` | Web-standard `Response`, so AI SDK streams return as-is; `streamSSE` helper. Fastify is equally fast but needs adapters for this. |
| Agent loop | Vercel AI SDK 7 (`ai`, `@ai-sdk/xai`), `ToolLoopAgent` | Lightest mature option; v7 has call-level `toolApproval` with HMAC-signed approvals, which is our Confirm design built in. Mastra adds memory/workflows/evals but is a heavier framework we'd mostly not use; LangGraph.js is verbose; OpenAI Agents SDK is OpenAI-first. |
| Model | `grok-4.7` ($2 / $6 per 1M, cached input $0.50), `grok-4.3` ($1.25 / $2.50) tested against it | Owner's choice of xAI. Model per pack is config. |
| xAI calls | Responses API, `prompt_cache_key` = conversation id | xAI recommends both; cached prompts are cheaper and start faster. |
| Knowledge | Postgres 18 + pgvector (`halfvec` HNSW) + Postgres full-text, local `Xenova/bge-m3` via Transformers.js (see Knowledge) | No second vendor or index to run; embeddings stay on our server. |
| Data | Postgres 18 (pgvector image) on the AI server: conversations, feedback, action log, knowledge chunks | Same database we know; one engine for chats and vectors. |
| Tracing | Langfuse, self-hosted (Docker) via AI SDK telemetry | Open source, self-hostable by default; Braintrust gates self-hosting behind enterprise. |
| Evals | promptfoo in CI (offline regression set per pack) + Langfuse scores on live traffic | promptfoo is the light CI choice; Langfuse covers live. |
| Deploy | Docker Compose on the new server (app, Postgres, Langfuse) | One file brings the whole stack up; Langfuse needs Docker anyway. |
| Human handoff | Proposed: Chatwoot (open source, self-hostable) via its Agent Bot API | Gives support chat a real team inbox: bot answers first, hands the conversation to a person with the history attached. Owner to decide. |

- Keep the prompt prefix stable (system + pack guide + tool list first, user-specific bits last) so
  xAI's cache hits.

### Knowledge (the RAG part)

- **Sources**: Help Center guides, exported once from fe-serey-web into the committed `knowledge/help/*.md`
  (`npm run knowledge:export`), plus each pack's `src/packs/<pack>/knowledge/*.md` (`.kh.md` and `.nl.md`
  suffixes mark other languages). The server needs no fe repo.
- **Storage**: our own Postgres 18 with pgvector, table `knowledge_chunks` with a `halfvec(1024)` column
  (HNSW, cosine) and a full-text column. Chunks are split on headings (about 300-800 tokens each) and
  carry a contextual header (`Title > Heading`) that is embedded with the text, the cheap form of
  contextual retrieval.
- **Sync**: `npm run knowledge:sync` embeds changed chunks (content hash) and deletes removed ones. On the
  server it runs in the app container on deploy, before the new app starts.
- **Embeddings**: `Xenova/bge-m3` (q8, 1024 dims) run locally with Transformers.js on ONNX Runtime, CPU
  only. The model is downloaded at image build and loaded from disk at runtime (`HF_HUB_OFFLINE=1`);
  startup warms it and fails fast if it can't load.
- **Search**: our own `search_knowledge` tool runs one query: vector top-N and Postgres FTS top-N, fused
  with Reciprocal Rank Fusion (k = 60), top 6, filtered by pack. One cross-lingual query, no per-language
  retry (the content is English, bge-m3 matches kh and nl questions against it); chunks in the user's
  language get a small boost. Hard deadline 2 s, then `[]`. Never logs query text.
- Follow-up questions ("and how much is it?") are rewritten into a standalone query by the model when it
  writes the tool call.
- No reranker: it lifts recall@3 by only 0.03 at about 4.6 s per query (see the bake-off below).
- The current pack's short guide is always in the (cached) prompt, so common questions in that section
  need no search at all. This is the main speed trick.
- Live data (communities, a creator's domains) is never in the index; it comes from tools.
- **RAM**: bge-m3 q8 peaks near 1.6 GB RSS, so the server needs at least 4 GB.

#### Embedding model (bake-off 2026-11-29)

`npm run bench:embeddings` over `evals/retrieval.json` (40 questions: 25 en, 8 kh, 7 nl; all Help
Center content is English, so every kh/nl question is cross-lingual), 28 chunks with a
`Title › Heading` header, cosine in memory, CPU only on the dev Mac. Query p50/p95 after 5 warm-up
queries; peak RSS per model in its own process.

| Model | dtype | dims | recall@3 all | en | kh | nl | MRR | query p50 ms | query p95 ms | peak RSS MB | doc embed ms |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Xenova/multilingual-e5-small | q8 | 384 | 0.85 | 0.96 | 0.50 | 0.86 | 0.82 | 3 | 4 | 866 | 652 |
| **Xenova/bge-m3** | **q8** | **1024** | **0.97** | **1.00** | **1.00** | **0.86** | **0.95** | **11** | **17** | **1635** | **3424** |
| onnx-community/embeddinggemma-300m-ONNX | q8 | 768 | 0.95 | 1.00 | 0.75 | 1.00 | 0.92 | 51 | 68 | 1828 | 1890 |
| ibm-granite/granite-embedding-97m-multilingual-r2 | fp32 | 384 | 0.90 | 1.00 | 0.63 | 0.86 | 0.84 | 4 | 8 | 1275 | 686 |

Reranking the top 20 with `onnx-community/bge-reranker-v2-m3-ONNX` (q8):

| Embedder | recall@3 all | en | kh | nl | MRR | rerank p95 ms | peak RSS MB (both) |
|---|---|---|---|---|---|---|---|
| Xenova/bge-m3 | 1.00 | 1.00 | 1.00 | 1.00 | 0.96 | 4594 | 2471 |
| onnx-community/embeddinggemma-300m-ONNX | 1.00 | 1.00 | 1.00 | 1.00 | 0.97 | 4611 | 3311 |

- **Pick: `Xenova/bge-m3`, q8 (`onnx/model_quantized.onnx`), 1024 dims.** Highest kh + overall
  recall@3 (1.97) and query p95 17 ms, well inside the 100 ms budget.
- **Reranker: off.** On bge-m3 it lifts recall@3 by only 0.03 (rule: ≥ 0.05) and its p95 is about
  4.6 s against a 250 ms budget.

### Packs (how sections plug in)

```
packs/
  support/      knowledge only, works logged-out
  post-guide/   replaces old post_guide + writing_review flows
  discovery/    replaces old community_discovery flow
  domains/      v1 dashboard pack
  migration/    phase 2
  ...
```

Each pack folder holds:
- `pack.js`: id, which pages it applies to (path patterns), who can use it (anyone / logged-in / owner),
  greeting + quick-action chips, model/effort overrides.
- `guide.md`: short instructions and facts for this section (goes in the cached prompt).
- `knowledge/*.md`: longer docs, indexed for search.
- `tools.js`: the serey-api actions this pack may use. Each tool has a level:
  - `read`: runs immediately (search domains, list my domains, check status).
  - `confirm`: never runs from the model. Uses AI SDK 7 `toolApproval: 'user-approval'` with the
    HMAC approval secret set, so the arguments the user approved are exactly what runs and a crafted
    message can't approve on their behalf. The frontend shows the request as a Confirm card.

The frontend sends `{ page, communityId }`; the service picks the pack by page (the user can also ask
about anything, and `support` + search are always available). Adding a section = add a folder + deploy
`serey-ai` only.

### Cards (one shared set)

Cards are tool results rendered by the frontend: the chat uses the AI SDK UI message stream, and
`MiniAIChat` moves onto `useChat` (as `src/components/AI/Chat.js` already does) and renders each tool
part with a card component. fe-serey-web's `ai` / `@ai-sdk/react` go from v5 beta to v7 for this; the
landing-page builder chat uses them too and must be retested. The fixed set, reused by every pack:
`choices`, `domain_results`, `confirm`, `pay` (Stripe link / KHQR / crypto, using existing
`DomainPaymentPanel` pieces), `checklist` (copy buttons, verified/pending), `progress` (step tracker,
polls a status tool), `upload` (posts straight to the existing serey-api endpoint, never through the
AI server), `link`.

### API (serey-ai)

- `POST /v1/chat`: AI SDK UI message stream (SSE). Body: messages, conversation id, page, community
  id, language. Headers: service key (from the Next proxy) + user JWT (optional). Approvals come back
  in the next request as signed approval responses.
- `POST /v1/feedback`: thumbs up/down on a reply.
- `GET /health`: returns `{ status: "ok" }` (shape the serey-api health monitor already expects).
- Compatibility: `POST /api/chat` and `/api/chat/stream` mapped onto the new chat so `MiniAIChat` and
  `AIChatBox` keep working during the switch.

### Identity and safety

- With a JWT: the service checks it once per conversation against serey-api (who is this, which
  communities they own) and caches that for the conversation. Every tool call forwards the same JWT.
- Without a JWT: `support` and `discovery` only, no account tools, tighter rate limit.
- `userId` from the browser is ignored.
- Tool results that contain user-written text (post titles etc.) are treated as data; signed
  approvals make prompt injection unable to trigger actions.
- Rate limits per user and per IP; daily token budget per user; action log of every confirmed action.

### Domains pack (v1 flows)

Agreed with the owner earlier in this conversation:
- **Buy**: suggest names from platform name/topic → availability + real prices (existing
  `/domain/suggestions`, `/domain/search`) → pick → years / auto-renew / pay method card →
  Confirm creates the order (`/domain/order`) → pay card → progress card until live → offer
  "make primary" (confirm).
- **Connect own**: user names a domain → service looks up its nameservers to detect the registrar →
  Confirm connects it (`/custom-domain`) → checklist card with registrar-specific steps and copy
  buttons → "I've added them" runs a live DNS check (new: the service resolves the records itself to
  say exactly what's wrong, e.g. name typed twice) → progress until live. Root domains get the right
  workaround for their registrar.
- **Look after**: status, expiry, renew (confirm), auto-renew (confirm), primary (confirm),
  DNS records (add = confirm, delete/nameservers = confirm with a warning).
- Owner-only, enforced by serey-api.

### Migration pack (phase 2)

Substack: how to export → upload card → preview counts → AI category suggestions (existing
endpoint) → Confirm import → progress → readers campaign preview → Confirm send. Then YouTube import and
podcast sync.

### Quality and speed

- Eval set in the repo: ~50 real questions per pack with the expected pack, tool calls and key facts;
  run before each deploy. Thumbs feedback feeds new eval cases.
- Measured: time to first text, search time, tokens per reply, cache hit rate.

### Rollout

1. `serey-ai` skeleton: chat stream, packs loader, knowledge sync + hybrid search, `support` pack,
   evals, health. Deploy to the new server.
2. Domains pack + cards in `MiniAIChat` + Domain helper button on the Domains pages (the chat dock is
   hidden on dashboard pages today).
3. Port `post-guide` and `discovery`; switch the fe proxies to the new service; old chat retired.
4. Migration pack. 5. Other dashboard sections. 6. Move builder / summarize / categorize, then shut
   the old server.

## Calls I made (check these)

- The stack table above (TypeScript via Node type stripping, Hono, AI SDK 7, Langfuse, promptfoo,
  Docker Compose).
- K2: own Postgres 18 + pgvector with local bge-m3 embeddings for knowledge, instead of xAI Collections; same Postgres holds chats, feedback and the action log.
- `grok-4.7` by default, `grok-4.3` tested against it; model per pack is config.
- Use the company xAI account (the one Grok Bot already uses), with a separate API key for this service
  so its spend and limits are easy to see and revoke.
- Conversations kept 90 days, then deleted.
- Chat goes through the Next proxy, not straight from the browser.
- Calls to serey-api send `x-internal-proxy-secret` (config) so they aren't rate-limited as one IP;
  serey-api's per-user checks still apply through the user's JWT.
- Follow-up rewriting is done by the model when it writes the `search_knowledge` query (no extra call).
- Until Chatwoot handoff ships (M5), "I can't help" points to `/contact`.
- Builder/summarize/categorize stay on the old server until phase 6.

## Left to the builder

Confirm on build that `@ai-sdk/xai` streams tool calls with `grok-4.7` (fall back to xAI's
OpenAI-compatible endpoint if not). Eval wording, exact card props, Hono route layout, migration-runner choice for the AI
database, retry/backoff details.
