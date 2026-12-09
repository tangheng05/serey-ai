# serey-ai

Serey's AI service (support chat, guide bot, dashboard helper) on the xAI Grok API. Hono + AI SDK, Postgres for chat history.

- Design: [docs/design.md](docs/design.md)
- Milestones: [docs/milestones.md](docs/milestones.md)
- Deploy: [docs/deploy.md](docs/deploy.md)

## Architecture

```mermaid
flowchart LR
    browser["Browser<br/>MiniAIChat"] --> proxy["fe-serey-web<br/>Next API proxy"]
    proxy -- "x-service-key<br/>+ user JWT" --> ai

    subgraph ai["serey-ai (Hono, Node 24)"]
        chat["/v1/chat"] --> pick["Pack picker<br/>by page"]
        pick --> agent["ToolLoopAgent<br/>AI SDK 7"]
        agent --> tools["Pack tools<br/>read / confirm"]
        agent --> search["search_knowledge<br/>vector + FTS, RRF"]
        search --> embed["bge-m3<br/>local embeddings"]
    end

    agent <--> grok["xAI Grok<br/>Responses API"]
    tools -- "user's JWT" --> api["serey-api"]
    ai --> pg[("Postgres + pgvector<br/>chats, knowledge, action log")]
```

```mermaid
sequenceDiagram
    participant U as User
    participant P as fe proxy
    participant A as serey-ai
    participant G as Grok
    participant S as serey-api

    U->>P: message
    P->>A: POST /v1/chat (service key, JWT)
    A->>A: pick pack, prefetch help search
    A->>G: prompt + pack guide + tools
    G-->>A: tool call (read)
    A->>S: GET with user's JWT
    S-->>A: data
    G-->>A: tool call (confirm)
    A-->>U: Confirm card (streamed)
    U->>P: tap Confirm
    P->>A: signed approval
    A->>S: run the approved action
    A-->>U: result card + reply
```

Pay, delete, email and DNS changes are always `confirm` tools: they only run with the user's signed approval, and the exact approved arguments are what run. serey-api stays the only source of account data and permissions.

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

## API

Every `/v1/*` call comes from the fe proxy and needs `x-service-key`. The proxy also sets:

- `x-serey-client-ip`: the visitor's IP, used for anonymous rate limits. `x-forwarded-for` is ignored; without the header the socket address is used.
- the user's JWT as `Authorization: Bearer <jwt>` when logged in.

## Knowledge

Search runs on our own Postgres (pgvector + full-text) with local `Xenova/bge-m3` embeddings. The first run downloads the model into `.cache/models` (about 600 MB).

- Help Center guides live in `knowledge/help/*.md`. Refresh them with `FE_REPO_PATH=../fe-serey-web npm run knowledge:export`.
- FAQ files for a pack go in `src/packs/<pack>/knowledge/*.md`; use `name.kh.md` and `name.nl.md` for other languages.
- `npm run knowledge:sync` embeds changed files into Postgres (add `--dry-run` to preview). Run it after editing knowledge; in Docker use `docker compose run --rm app npm run knowledge:sync`.

## Environment

Every variable is listed in [.env.example](.env.example) with a placeholder and a note where needed.

## Scripts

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

## Tests

`npm test` runs without a database except the DB tests, which run when `TEST_DATABASE_URL` is set (the compose `db` service creates `serey_ai_test`, see `.env.example`).

## Evals

`npm run eval` runs 20 support questions in `evals/support.yaml` through the real support agent. It needs a real `XAI_API_KEY` in `.env`, and calls xAI. Each case has a keyword check and an `llm-rubric`; the rubric grader is promptfoo's `xai:grok-4.7` provider, which reads `XAI_API_KEY`. Use `npx promptfoo view` to browse results.
