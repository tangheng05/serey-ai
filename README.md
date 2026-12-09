# serey-ai

The service behind **Serey Assistant**: the support chat for anyone on serey.io, the writing helper in the post editor, and a **dashboard helper that does things for creators**, such as buying or connecting a domain, moving a Substack, or renewing a plan. It runs on the **xAI Grok API** with our own tool loop (AI SDK 7), answers from **Serey's own knowledge** in English, Khmer and Dutch, and reaches account data only **through serey-api with the user's own JWT**.

A chatbot that only answers questions is easy. One that can pay for, change or delete things on a creator's account needs guarantees: nothing that costs money or can't be undone runs without the user tapping Confirm, the exact approved arguments are what run, an approval works once, a crash never repeats an action, and the bot never sees more than the user could see by clicking. That's what this service does.

- Design: [docs/design.md](docs/design.md)
- Milestones: [docs/milestones.md](docs/milestones.md)
- Deploy: [docs/deploy.md](docs/deploy.md)

## Architecture

```mermaid
flowchart LR
    U[Serey Assistant chat in the browser] --> FE[fe-serey-web proxy: /api/ai/assistant]
    FE -->|POST /v1/chat: x-service-key, user JWT, x-serey-client-ip| R[chat route]
    R -->|who is this, which platforms they own| API[serey-api]
    R --> PK[pack picker: page, section, access]
    R --> PF[help prefetch]
    PF --> KS[hybrid search: pgvector + full text, RRF]
    KS --> E[bge-m3 embeddings, local CPU]
    PK --> AG[ToolLoopAgent]
    AG <-->|Responses API, prompt cache per pack| X[xAI Grok]
    AG --> T[pack tools: read and confirm]
    T -->|the user's JWT| API
    T -->|live DNS, old Substack links| NET[public DNS and web]
    T --> KS
    R --> DB[(Postgres 18 + pgvector)]
    KS --> DB
    T -->|action log, consent, notes| DB
    SY[site sync: startup + every 24h] -->|/api/help/knowledge + site pages| SITE[serey.io]
    SY --> E
    SY --> DB
```

One chat turn, with a read tool and a confirm tool:

```mermaid
sequenceDiagram
    participant B as Browser
    participant F as fe proxy
    participant A as serey-ai
    participant DB as Postgres
    participant G as xAI Grok
    participant S as serey-api

    B->>F: message, page, section, platform, language, draft
    F->>A: POST /v1/chat with service key, JWT, client IP
    A->>S: check JWT, owned platforms (cached 10 min)
    A->>A: rate limit, pick pack
    A->>DB: usage, help search, user notes
    A->>DB: claim the turn (version check + busy lock)
    A->>G: rules, pack guide, notes, history, help results
    G-->>A: read tool call
    A->>S: GET with the user's JWT
    S-->>A: data
    A->>G: tool result
    G-->>A: confirm tool call
    A-->>B: streamed reply + Confirm card (signed approval request)
    A->>DB: save conversation, add token usage
    Note over B,A: the user taps Confirm
    B->>F: approval response
    F->>A: POST /v1/chat with approvals
    A->>A: approvals must match the pending ones exactly, signature checked
    A->>DB: claim the turn
    A->>S: run the approved action with the user's JWT
    A->>DB: action log
    A-->>B: result card + reply
```

**Confirm tools never run from the model.** They use AI SDK 7 `user-approval` with an HMAC secret, so the arguments the user approved are exactly what runs. Each turn is **claimed in the database before streaming**, so a message or approval runs at most once, and a run that stops mid-tool is **settled as "Result unknown"** instead of being retried. Every action is written to `action_log`. The bot never takes payment: it creates an order and the user pays on the pay card.

Packs decide what the assistant knows and can do on each page. The longest page prefix wins, a listed `section` beats any page, and a pack the user can't access is skipped (owner packs need the active platform to be one the user owns). Everyone falls back to `support`.

| Pack | Pages | Who | Tools |
|---|---|---|---|
| `support` | everywhere | anyone | communities, Serey Market (products, books, shops), plans, trending posts and podcasts, platform stats, hand a domain request to the Domains page |
| `domains` | `/social-media-owners` | platform owner | dashboard links, domain search and orders, custom domain checks with live DNS diagnosis, Substack import status and old-link test; **confirm:** order, cancel, renew, auto-renew, connect, disconnect, primary domain, DNS add, change and delete, nameservers |
| `dashboard` | `/social-media-owners` | other logged-in users | dashboard links, plans, platform name and subdomain checks, country pick, trending, platform stats |
| `migration` | `/social-media-owners/community-settings`, `SUBSTACK_*` sections | platform owner | Substack import status, report, readers email status, upload form, old-link test, plans, trending, platform stats, domain checks; **confirm:** cancel import, pause Substack billing, start the readers email, every domain action |
| `writing` | `/blog/post/new`, `/blog/post/edit` | anyone | plans, trending; the post draft is sent with each message |

Every pack also gets `search_knowledge`, and logged-in users get `remember` and `forget` (up to 20 short notes). `platform_overview` asks the owner's permission the first time per platform.

## Failure modes handled

| Failure | What happens |
|---|---|
| **Forged or replayed approval** | Approvals are HMAC-signed by the SDK and must match the pending approvals on the last stored message exactly, or the request gets `400 invalid_approval`. Once answered, an approval is no longer pending. |
| **Double submit or two tabs** | The turn is claimed with a version check and a busy lock before streaming; the second request gets `409 conflict`. The lock outlasts the 120s run timeout, so a crashed run only blocks the conversation briefly. |
| **Crash mid-action** | Interrupted tool calls are settled as "Result unknown" on the next load, so a half-finished action is never run again. |
| **Prompt injection** | Drafts, help results and tool output go to the model as fenced data, not instructions. Values in the context line are stripped of control characters. Actions still need the user's signed approval. |
| **Reading someone else's data** | No database access to Serey: every account read and action goes through serey-api with the user's own JWT. Owner packs need the active platform in the user's owned list, domain order ids must belong to that platform, and Substack actions check that the import is that platform's. Conversations are keyed to their owner; another owner's id gets `404`. |
| **serey-api slow or down** | Identity failures return `502 upstream_unavailable`. The platform name lookup gives up after 2s and backs off for 30s. Tools time out after 10s and return a friendly error the model can relay. |
| **Slow or broken search** | Search has a 2s deadline and returns `[]`; the help prefetch gives up after 1.5s. The answer goes on without it. |
| **Abuse** | Per user 26 messages a minute and 390 a day; anonymous visitors 10 and 78, keyed by `x-serey-client-ip` (`x-forwarded-for` is ignored). A daily token budget per owner (`DAILY_TOKEN_BUDGET`) ends with a polite message. Bodies over 64 KiB get `413`, messages over 4,000 characters `400`. |

## Run locally

Needs Node 24 and Docker.

```
docker compose up -d db
cp .env.example .env
npm install
npm run db:migrate
npm run dev
```

Check it with `curl localhost:8080/health`.

## Configuration

Every variable is in [.env.example](.env.example) with a placeholder.

| Variable | Required | Default | Meaning |
|---|---|---|---|
| `SERVICE_KEY` | yes | | Shared with the fe proxy; every `/v1/*` call must send it as `x-service-key` |
| `XAI_API_KEY` | yes | | xAI key for Grok |
| `SEREY_API_URL` | yes | | serey-api base URL |
| `SEREY_API_TOKEN_HEADER` | | `authorization` | Header serey-api reads the JWT from |
| `SEREY_INTERNAL_PROXY_SECRET` | | | Sent as `x-internal-proxy-secret` when serey-api needs it |
| `DATABASE_URL` | yes | | This service's own Postgres, never Serey's |
| `TOOL_APPROVAL_SECRET` | yes | | At least 32 characters; signs approval requests |
| `DEFAULT_MODEL` | | `grok-4.7` | Model unless a pack sets its own |
| `DEFAULT_REASONING_EFFORT` | | `low` | `none`, `low`, `medium` or `high` |
| `DAILY_TOKEN_BUDGET` | | `260000` | Tokens per user or anonymous visitor per UTC day |
| `SITE_KNOWLEDGE_URL` | | `https://serey.io/api/help/knowledge` | Help guides and FAQ pulled every 24h |
| `STREAM_SMOOTH_DELAY_MS` | | `15` | Word-by-word streaming delay; `0` turns it off |
| `EMBED_MODEL`, `EMBED_DTYPE`, `EMBED_REVISION` | | `Xenova/bge-m3`, `q8`, pinned | Embedding model; changing one needs a knowledge re-sync |
| `PORT` | | `8080` | HTTP port |

## API

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `POST` | `/v1/chat` | service key, optional JWT | One turn as an AI SDK UI message stream. Body: conversation `id`, `message` or `approvals`, `page`, `section`, `communityId`, `lang`, `draft` |
| `POST` | `/v1/feedback` | service key, optional JWT | Thumbs up or down on a reply in the caller's own conversation |
| `GET` | `/health` | none | `{ "status": "ok" }` |

Every `/v1/*` call comes from the fe proxy. It also sets `x-serey-client-ip` (the visitor's IP, used for anonymous rate limits; without it the socket address is used) and `Authorization: Bearer <jwt>` when the user is logged in. Browser-sent user ids are never trusted.

## Knowledge

Search runs on our own Postgres (pgvector + full-text) with local `Xenova/bge-m3` embeddings. One query takes the vector top 30 and the full-text top 30, fuses them with Reciprocal Rank Fusion (k = 60), and slightly boosts chunks in the user's language. The first run downloads the model into `.cache/models` (about 600 MB).

- Help Center guides live in `knowledge/help/*.md`. Refresh them with `FE_REPO_PATH=../fe-serey-web npm run knowledge:export`.
- FAQ files for a pack go in `src/packs/<pack>/knowledge/*.md`; use `name.kh.md` and `name.nl.md` for other languages.
- The site's help guides, FAQ and public pages (about, terms, contact and others) are pulled from serey.io by the app itself.
- `npm run knowledge:sync` embeds changed files into Postgres (add `--dry-run` to preview). Run it after editing knowledge; in Docker use `docker compose run --rm app npm run knowledge:sync`.

## Development

| Script | What it does |
| --- | --- |
| `npm start` | Run the server |
| `npm run dev` | Run with file watching |
| `npm test` | Unit and route tests |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run db:migrate` | Apply database migrations |
| `npm run knowledge:export` | Write the Help Center guides to `knowledge/help/` (needs `FE_REPO_PATH`) |
| `npm run knowledge:sync` | Embed `knowledge/` and pack knowledge into Postgres (needs `DATABASE_URL`) |
| `npm run eval:retrieval` | Sync knowledge and report recall@3, MRR and latency per language (needs `DATABASE_URL`; exits 1 below the gates) |
| `npm run eval` | Run the promptfoo support evals |
| `npm run eval:regressions` | Run the promptfoo regression set |
| `npm run bench:embeddings` | Compare embedding models on the retrieval set |

`npm test` runs without a database except the DB tests, which run when `TEST_DATABASE_URL` is set (the compose `db` service creates `serey_ai_test`, see `.env.example`).

`npm run eval` runs 20 support questions in `evals/support.yaml` through the real support agent. It needs a real `XAI_API_KEY` in `.env`, and calls xAI. Each case has a keyword check and an `llm-rubric`; the rubric grader is promptfoo's `xai:grok-4.7` provider, which reads `XAI_API_KEY`. Use `npx promptfoo view` to browse results.
