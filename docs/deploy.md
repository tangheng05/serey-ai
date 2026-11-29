# Deploy

## Server setup

Install Docker Engine with the Compose plugin on the server, then clone this repo.

## `.env`

`cp .env.example .env` and fill in:

| Variable | Where it comes from |
| --- | --- |
| `SERVICE_KEY` | Random secret, shared with the fe-serey-web proxy |
| `XAI_API_KEY` | Company xAI account, a separate key just for this service |
| `XAI_COLLECTION_ID` | Printed by `npm run knowledge:create-collection` (first-time steps) |
| `SEREY_API_URL` | Base URL of serey-api reachable from the server |
| `SEREY_API_TOKEN_HEADER` | Confirm with serey-api's `API_TOKEN_KEY` |
| `SEREY_INTERNAL_PROXY_SECRET` | serey-api's internal proxy secret, if it requires one |
| `TOOL_APPROVAL_SECRET` | Random string of at least 32 characters |
| `DEFAULT_MODEL`, `DEFAULT_REASONING_EFFORT` | Defaults are fine |

`DATABASE_URL` is overridden to the compose `db` service. The script-only variables (`XAI_MANAGEMENT_KEY`, `FE_REPO_PATH`) never go on this server.

## First time

Run these on a machine that has the fe-serey-web repo and the xAI management key, not on the chat server:

1. `npm run knowledge:create-collection`, then put the printed id in the server's `.env` as `XAI_COLLECTION_ID`.
2. `npm run knowledge:sync` (needs `XAI_MANAGEMENT_KEY` and `FE_REPO_PATH`).

On the server:

```
docker compose up -d --build
docker compose run --rm app node scripts/migrate.ts
curl localhost:8080/health   # {"status":"ok"}
```

Migrations are not run on startup.

## Routine deploy

```
git pull
docker compose build
docker compose run --rm app node scripts/migrate.ts
docker compose up -d
```

Re-run `npm run knowledge:sync` from the sync machine when the Help Center content changes.

## Rollback

Tag each deploy: `APP_TAG=2026-12-01 docker compose build`. To roll back, run `APP_TAG=<previous tag> docker compose up -d --no-build`. Migrations only move forward, so keep them backward compatible.
