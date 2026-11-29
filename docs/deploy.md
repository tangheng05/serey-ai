# Deploy

## Server setup

Install Docker Engine with the Compose plugin on the server, then clone this repo.

The db service uses the `pgvector/pgvector:0.8.7-pg18-trixie` image (Postgres 18 with pgvector). An existing Postgres 16 volume can't be reused; there is no prod data yet, so create the volume fresh.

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
| `POSTGRES_PASSWORD` | Strong random password; compose uses it for the database and the app's `DATABASE_URL` |
| `DEFAULT_MODEL`, `DEFAULT_REASONING_EFFORT` | Defaults are fine |

`DATABASE_URL` is overridden to the compose `db` service. Postgres is published on `127.0.0.1` only. The script-only variables (`XAI_MANAGEMENT_KEY`, `FE_REPO_PATH`) never go on this server.

## First time

Run these on a machine that has the fe-serey-web repo and the xAI management key, not on the chat server:

1. `npm run knowledge:create-collection`, then put the printed id in the server's `.env` as `XAI_COLLECTION_ID`.
2. `npm run knowledge:sync` (needs `XAI_MANAGEMENT_KEY` and `FE_REPO_PATH`).

On the server:

```
docker compose up -d db
docker compose run --rm app node scripts/migrate.ts
docker compose up -d
curl localhost:8080/health   # {"status":"ok"}
```

Migrations are not run on startup.

## Network

Port 8080 carries the service key and users' JWTs. Put it behind TLS (a reverse proxy) or firewall it to the fe server only. Docker-published ports bypass ufw, so restrict it at the cloud firewall or bind it to a private interface.

The fe proxy must send the visitor's IP in `x-serey-client-ip`. The service ignores `x-forwarded-for`, so without that header every anonymous visitor shares the proxy's address and one rate limit.

## Before switching fe traffic

Smoke-test identity with one real user JWT, e.g. `POST /v1/feedback` or `/v1/chat` with `Authorization: Bearer <jwt>`. A wrong `SEREY_API_TOKEN_HEADER` or proxy secret makes serey-api answer 401 for every user, which the fe turns into a site-wide logout.

## Routine deploy

```
git pull
export APP_TAG=$(git rev-parse --short HEAD)   # or a date
docker compose build
docker compose run --rm app node scripts/migrate.ts
docker compose up -d
```

Re-run `npm run knowledge:sync` from the sync machine when the Help Center content changes.

## Rollback

Each deploy builds `serey-ai:$APP_TAG`, so older tags stay on the server. To roll back, run `APP_TAG=<previous tag> docker compose up -d --no-build`. Migrations only move forward, so keep them backward compatible.
