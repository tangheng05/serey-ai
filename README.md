# serey-ai

Serey's AI service (support chat, guide bot, dashboard helper) on the xAI Grok API. Hono + AI SDK, Postgres for chat history.

- Design: [docs/design.md](docs/design.md)
- Milestones: [docs/milestones.md](docs/milestones.md)
- Current plan: [docs/plans/2026-11-28-m1-foundation.md](docs/plans/2026-11-28-m1-foundation.md)
- Deploy: [docs/deploy.md](docs/deploy.md)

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
| `npm run eval` | Run the promptfoo support evals |

## Tests

`npm test` runs without a database except the DB tests, which run when `TEST_DATABASE_URL` is set (the compose `db` service creates `serey_ai_test`, see `.env.example`).

## Evals

`npm run eval` runs 20 support questions in `evals/support.yaml` through the real support agent. It needs a real `XAI_API_KEY` in `.env`, and calls xAI. Each case has a keyword check and an `llm-rubric`; the rubric grader is promptfoo's `xai:grok-4.7` provider, which reads `XAI_API_KEY`. Use `npx promptfoo view` to browse results.
