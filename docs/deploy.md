# Deploy

## Server setup

Install Docker Engine with the Compose plugin on the server, then clone this repo.

Size the server for at least 4 GB RAM: the local embedding model (bge-m3 q8) peaks near 1.6 GB RSS. The image is about 2 GB because it carries the model; it is downloaded at build time, so building needs internet and running does not (`HF_HUB_OFFLINE=1`).

The db service uses the `pgvector/pgvector:0.8.7-pg18-trixie` image (Postgres 18 with pgvector). An existing Postgres 16 volume can't be reused; there is no prod data yet, so create the volume fresh.

## `.env`

`cp .env.example .env` and fill in:

| Variable | Where it comes from |
| --- | --- |
| `SERVICE_KEY` | Random secret, shared with the fe-serey-web proxy |
| `XAI_API_KEY` | Company xAI account, a separate key just for this service |
| `SEREY_API_URL` | Base URL of serey-api reachable from the server |
| `SEREY_API_TOKEN_HEADER` | Confirm with serey-api's `API_TOKEN_KEY` |
| `SEREY_INTERNAL_PROXY_SECRET` | serey-api's internal proxy secret, if it requires one |
| `TOOL_APPROVAL_SECRET` | Random string of at least 32 characters |
| `POSTGRES_PASSWORD` | Strong random password; compose uses it for the database and the app's `DATABASE_URL` |
| `DEFAULT_MODEL`, `DEFAULT_REASONING_EFFORT` | Defaults are fine |
| `EMBED_MODEL`, `EMBED_DTYPE`, `EMBED_REVISION` | Defaults (`Xenova/bge-m3`, `q8`, a pinned commit) match the model baked into the image; changing any of them needs a re-sync |

`DATABASE_URL` is overridden to the compose `db` service. Postgres is published on `127.0.0.1` only. The script-only variables (`FE_REPO_PATH`) never go on this server.

## First time

The knowledge base is committed in `knowledge/` and copied into the image, so the server needs no fe repo. Refresh it elsewhere with `FE_REPO_PATH=... npm run knowledge:export`, commit, then deploy.

On the server:

```
docker compose build
docker compose up -d db
docker compose run --rm app node scripts/migrate.ts
docker compose run --rm app npm run knowledge:sync
docker compose up -d
curl localhost:8080/health   # {"status":"ok"}
```

Migrations and the sync are not run on startup. The app pulls the site help content from `SITE_KNOWLEDGE_URL` at startup when the stored copy is over 24 h old, then every 24 h; `npm run knowledge:sync` is "sync now". Allow the serey-ai server through Cloudflare for `/api/help/knowledge`. The app logs `{"evt":"embedder_ready",...}` once the model is loaded and exits non-zero if it can't load.

## Network

Port 8080 carries the service key and users' JWTs. Compose binds it to `127.0.0.1` by default (`APP_BIND` changes that), so only a proxy or fe on the same host can reach it. Put it behind TLS (a reverse proxy) or firewall it to the fe server only. Docker-published ports bypass ufw, so restrict it at the cloud firewall or bind it to a private interface.

The fe proxy must send the visitor's IP in `x-serey-client-ip`. The service ignores `x-forwarded-for`, so without that header every anonymous visitor shares the proxy's address and one rate limit.

## Before switching fe traffic

Smoke-test identity with one real user JWT, e.g. `POST /v1/feedback` or `/v1/chat` with `Authorization: Bearer <jwt>`. A wrong `SEREY_API_TOKEN_HEADER` or proxy secret makes serey-api answer 401 for every user, which the fe turns into a site-wide logout.

## Routine deploy

```
git pull
export APP_TAG=$(git rev-parse --short HEAD)   # or a date
docker compose build
docker compose up -d db
docker compose run --rm app node scripts/migrate.ts
docker compose run --rm app npm run knowledge:sync
docker compose up -d
```

The sync only embeds changed chunks, and a no-op sync never loads the model, so re-running it each deploy is cheap. A sync that changes content or the model loads the model (~1.6 GB) next to the running app: have about 6 GB free, or stop the app first. The app logs `knowledge_empty` or `knowledge_model_mismatch` at startup if the table is empty or was synced with another model.

## Rollback

Each deploy builds `serey-ai:$APP_TAG`, so older tags stay on the server. To roll back, run `APP_TAG=<previous tag> docker compose up -d --no-build`. Migrations only move forward, so keep them backward compatible.
