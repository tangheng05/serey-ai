# M1b Local Knowledge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace xAI Collections with hybrid multilingual knowledge search in our own Postgres, with embeddings computed locally, so Grok is the only external API.

**Architecture:** Knowledge Markdown (Help Center export committed under `knowledge/`, plus `src/packs/*/knowledge/`) is chunked, embedded on CPU by an ONNX model through Transformers.js, and stored in Postgres 18 (pgvector `halfvec` + HNSW, plus a full-text `tsvector`). `search_knowledge` embeds the query and runs one SQL query that fuses vector and keyword ranks with Reciprocal Rank Fusion. The embedding model is chosen by a measured bake-off on a labeled en/kh/nl retrieval set.

**Tech Stack:** Postgres 18 + pgvector 0.8.7 (`pgvector/pgvector:0.8.7-pg18-trixie`), `@huggingface/transformers` 4.3.x (ONNX Runtime, CPU), postgres.js, existing Hono / AI SDK 7 / zod stack.

**Spec:** `docs/design.md` (Knowledge section changes from K2 xAI Collections to own Postgres; this plan records why).

## Global Constraints

- Everything in `docs/plans/2026-11-28-m1-foundation.md` Global Constraints still applies (Node 24 type stripping, erasable TS, `.ts` imports, `node --test`, `tsc --noEmit`, short commits without trailers, secrets only from env, never touch Serey's DB).
- Grok (`XAI_API_KEY`) is the only external API at runtime. No embedding or search vendor. Model files are downloaded at image build or first local run, never at container start in production (`HF_HUB_OFFLINE=1` at runtime).
- Postgres image pinned to `pgvector/pgvector:0.8.7-pg18-trixie`; `@huggingface/transformers` pinned to `^4.3.2`.
- Search latency budget: query embed p95 ≤ 100 ms and total `searchKnowledge` p95 ≤ 150 ms on the dev machine (CPU only). Hard deadline 2 s → `[]`.
- Languages `en`, `kh`, `nl`. One cross-lingual query (no per-language retry). Chunks in the user's language get a small boost.
- Never log query text or user text. Structured JSON logs only.
- Removed for good: `src/knowledge/xai-collections.ts`, `scripts/create-collection.ts`, `XAI_COLLECTION_ID`, `XAI_MANAGEMENT_KEY`.
- Candidate models (Hugging Face ids): `Xenova/bge-m3` (q8/int8), `onnx-community/embeddinggemma-300m-ONNX` (q8 or q4; never fp16), `ibm-granite/granite-embedding-97m-multilingual-r2` (fp32 `onnx/model.onnx`), `Xenova/multilingual-e5-small` (q8). Optional reranker `onnx-community/bge-reranker-v2-m3-ONNX` (int8/q8).

## Review Focus

- A Khmer or Dutch question finds the right English guide in the top 3 (cross-lingual retrieval), measured by the retrieval eval.
- Changing the model or chunk text re-embeds exactly the affected chunks; a second sync is a no-op.
- Search never blocks the event loop long enough to stall other requests; deadline still returns `[]`.
- No model download at container start; image builds reproducibly.

---

### Task 1: Embedder

**Files:**
- Create: `src/knowledge/embedder.ts`
- Modify: `package.json` (`@huggingface/transformers`), `.env.example` (`EMBED_MODEL`, `EMBED_DTYPE`, `MODEL_CACHE_DIR`)
- Test: `test/embedder.test.ts`

**Interfaces:**
- Produces `type Embedder = { model: string; dims: number; embedQuery(text: string): Promise<Float32Array>; embedDocs(texts: string[]): Promise<Float32Array[]>; warm(): Promise<void> }`.
- Produces `createEmbedder(opts: { model: string; dtype?: string; cacheDir?: string; now?: () => number }): Embedder` using the Transformers.js `feature-extraction` pipeline with mean/CLS pooling as the model card says, L2-normalized output, and each model's query/document prefixes (a small per-model profile table, e.g. e5 `query: ` / `passage: `; EmbeddingGemma `task: search result | query: ` / `title: none | text: `; BGE-M3 none).
- Query vectors cached in an LRU (500 entries, 1 h TTL, injectable clock). Docs are embedded in batches of 16.
- Produces `createFakeEmbedder(dims = 8): Embedder` (deterministic hashing embedder) for tests in this and later tasks.

- [ ] **Step 1:** Install `@huggingface/transformers@^4.3.2`. Read its docs/README in node_modules for the Node pipeline, `dtype`, `env.cacheDir`, `env.allowRemoteModels`.
- [ ] **Step 2: Failing tests:** fake embedder is deterministic, normalized, `dims` correct; LRU returns the same vector without recomputing and expires after 1 h on the fake clock; profile prefixes are applied (unit-test the prefix function). Real-model test (`EMBED_TEST=1` only): `Xenova/multilingual-e5-small` q8 returns 384 dims and "delete my account" is closer to "How to delete your account" than to "Connect a custom domain".
- [ ] **Step 3:** Implement. **Step 4:** `npm test && npm run typecheck`; run the real-model test once locally.
- [ ] **Step 5:** Commit `Add local embedder`.

### Task 2: Retrieval set and model bake-off

**Files:**
- Create: `evals/retrieval.json`, `scripts/bench-embeddings.ts`, `src/knowledge/retrieval-metrics.ts`
- Modify: `docs/design.md` (bake-off table + chosen model), `package.json` (`bench:embeddings`)
- Test: `test/retrieval-metrics.test.ts`

**Interfaces:**
- `evals/retrieval.json`: `[{ id, lang: 'en'|'kh'|'nl', query, expected: string[] /* source ids, e.g. "help/delete-account" */ }]`, about 40 items: 25 en, 8 kh, 7 nl, written from `../fe-serey-web/src/content/help/guides.mjs` (read source only, never .env). Paraphrase rather than copy titles. Each kh/nl item has `"review": "machine-written"`.
- Produces `recallAtK(ranked: string[], expected: string[], k: number): number`, `reciprocalRank(ranked, expected): number`, `percentile(values: number[], p: number): number` (pure).
- `npm run bench:embeddings` loads chunks via existing `loadSources` + `chunkMarkdown` (`src/knowledge/sources.ts`, `chunk.ts`) with `FE_REPO_PATH`, embeds them in memory per candidate, ranks by cosine (in-process, no DB), and prints a Markdown table per model: recall@3 (all / en / kh / nl), MRR, query-embed p50/p95 ms, peak RSS MB, doc-embed time. With `--rerank` it also reranks the top 20 with the reranker and reports the same metrics plus rerank p95.

- [ ] **Step 1: Failing tests** for the pure metrics (recall, RR, percentile edge cases).
- [ ] **Step 2:** Implement metrics, write the retrieval set, write the bench script.
- [ ] **Step 3:** Run the bench for all four candidates (and `--rerank` on the best two). Pick rule: highest (kh recall@3 + overall recall@3) whose query-embed p95 ≤ 100 ms; ties → smaller RSS. Reranker is enabled only if it lifts overall recall@3 by ≥ 0.05 with rerank p95 ≤ 250 ms.
- [ ] **Step 4:** Write the table, the chosen model + dtype + dims, and the reranker decision into `docs/design.md` (Knowledge section) and set `EMBED_MODEL` / `EMBED_DTYPE` defaults in `.env.example`.
- [ ] **Step 5:** Commit `Add retrieval set and embedding bake-off`.

### Task 3: Postgres 18, pgvector and the knowledge table

**Files:**
- Create: `migrations/003_knowledge.sql`, `src/knowledge/store.ts`
- Modify: `docker-compose.yml` (db image), `docs/deploy.md` (PG 18 note)
- Test: `test/store.test.ts` (needs `TEST_DATABASE_URL`)

**Interfaces:**
- `docker-compose.yml` db image → `pgvector/pgvector:0.8.7-pg18-trixie`. Volume path for PG 18 images is `/var/lib/postgresql` (check the image docs; PG 18 changed `PGDATA`). Local volume is recreated (`docker compose down -v` for db only after confirming it holds only dev/test data).
- Migration: `create extension if not exists vector;` table `knowledge_chunks(id text primary key, pack text not null, lang text not null, source text not null, title text not null, heading text not null default '', body text not null, hash text not null, model text not null, embedding halfvec(<dims from Task 2>) not null, tsv tsvector generated always as (setweight(to_tsvector('simple', title || ' ' || heading), 'A') || to_tsvector('simple', body) || to_tsvector('english', body)) stored, updated_at timestamptz not null default now())`; `create index on knowledge_chunks using hnsw (embedding halfvec_cosine_ops)`; GIN on `tsv`; btree on `(pack, lang)`.
- Produces `listChunkHashes(db): Promise<{ id: string; hash: string }[]>`, `applyChunkChanges(db, upserts: StoredChunk[], removeIds: string[]): Promise<void>` (one transaction), `type StoredChunk = { id; pack; lang; source; title; heading; body; hash; model; embedding: Float32Array }`. halfvec values passed as the `'[...]'` text literal through parameters.

- [ ] **Step 1: Failing tests:** migrate a fresh test DB, insert 3 chunks with fake 8-dim vectors (use a test-only dims via a separate test table? No: run the real migration with the chosen dims and pad fake vectors to that length), list hashes, update one, remove one, all in one transaction (simulate a failure mid-way → nothing changed).
- [ ] **Step 2:** Implement. **Step 3:** both suite runs + typecheck pass.
- [ ] **Step 4:** Commit `Move to Postgres 18 with pgvector and add knowledge table`.

### Task 4: Sync into Postgres

**Files:**
- Create: `scripts/export-knowledge.ts`, `knowledge/help/*.md` (generated, committed), `src/knowledge/sync-db.ts`
- Modify: `scripts/sync-knowledge.ts`, `src/knowledge/sources.ts`, `src/knowledge/chunk.ts` (hash covers text + fields + model), `src/config.ts`, `.env.example`, `package.json` (`knowledge:export`)
- Delete: `src/knowledge/xai-collections.ts`, `scripts/create-collection.ts` and their tests
- Test: `test/sync.test.ts` (update), `test/sync-db.test.ts` (DB)

**Interfaces:**
- `npm run knowledge:export` (needs `FE_REPO_PATH`): writes one Markdown file per Help Center guide to `knowledge/help/<slug>.md` with a front-matter-free first line `# Title`, deterministic output (a second run produces no diff). Reuses the existing guide→Markdown conversion in `sources.ts`.
- `loadSources({ knowledgeDir, packsDir })` now reads `knowledge/**/*.md` (pack `support`, source `help/<slug>`) and `src/packs/*/knowledge/*.md` (lang from `.kh.md` / `.nl.md`); no fe repo needed.
- Chunk hash = sha256 of `model + '\n' + pack + lang + source + title + '\n' + chunk markdown`.
- Embedding input per chunk = `Title › Heading\n\n` + chunk text (contextual header).
- `syncKnowledge({ db, embedder, knowledgeDir, packsDir, dryRun }): Promise<{ upload: number; remove: number }>` uses the existing pure `planSync` (`src/knowledge/sync.ts`) against `listChunkHashes`, embeds only uploads (batched), then `applyChunkChanges`. Prints `upload N, remove M`.
- `npm run knowledge:sync [-- --dry-run]` needs only `DATABASE_URL` (+ model env). `loadConfig` drops `XAI_COLLECTION_ID`; `.env.example` drops `XAI_COLLECTION_ID` and `XAI_MANAGEMENT_KEY`.

- [ ] **Step 1: Failing tests:** export is deterministic; sync of 3 docs → upload 3; second sync → upload 0 remove 0; edit one doc → upload 1 remove 1 (old chunk id) or upsert in place; change model id → everything re-embedded; dry run writes nothing.
- [ ] **Step 2:** Implement, delete the xAI collection code. **Step 3:** run `npm run knowledge:export` and `npm run knowledge:sync` against the dev DB with the chosen model; commit the generated `knowledge/help/*.md`.
- [ ] **Step 4:** both suite runs + typecheck.
- [ ] **Step 5:** Commit `Sync knowledge into Postgres`.

### Task 5: Hybrid search

**Files:**
- Modify: `src/knowledge/search.ts`, `src/tools/search-knowledge.ts`
- Create (only if Task 2 enabled it): `src/knowledge/reranker.ts`
- Test: `test/search.test.ts` (rewrite; DB-backed with the fake embedder)

**Interfaces:**
- Keep `type Hit = { title; source; text; score }`, `createSearchCache`, and `searchKnowledge(q: { query; lang; pack?; limit? }, deps)`; deps become `{ db: Db; embedder: Embedder; cache?: SearchCache; rerank?: Reranker }`.
- One SQL statement (parameterized) inside a transaction with `set local hnsw.ef_search = 100`, `set local hnsw.iterative_scan = relaxed_order`, `set local statement_timeout = '2s'`:
  - `vec` = top 30 by `embedding <=> $qvec::halfvec` (optional `pack = $pack`),
  - `kw` = top 30 by `ts_rank_cd(tsv, websearch_to_tsquery('simple', $q) || websearch_to_tsquery('english', $q))` where `tsv @@ (...)`,
  - fused score = `sum(1.0 / (60 + rank))` across both lists, `+ 0.005` when `lang = $lang`, order desc, limit `$limit` (default 6).
- Optional rerank of the fused top 20 when `deps.rerank` is set (Task 2 decision).
- Errors/timeouts → `[]` with one structured log line (`describeError` from `src/chat/describe-error.ts`). Per call log `{ evt: 'search', msEmbed, msSearch, hits, lang, cached }` (no query text). The 2 s overall deadline remains.
- Tool description: "A standalone search query, in the user's language or English, rewritten so it makes sense without the chat history." Execute returns `[{ title, source, text }]` as before.

- [ ] **Step 1: Failing tests:** keyword-only match found; vector-only match (fake embedder makes paraphrase vectors equal) found; a chunk present in both lists outranks one in a single list; same-lang boost breaks a tie; pack filter; timeout → `[]` within 2.5 s (use a `pg_sleep` stub path or a db wrapper that delays); no query text in logs; cache hit skips embed and SQL.
- [ ] **Step 2:** Implement. **Step 3:** both suite runs + typecheck.
- [ ] **Step 4:** Commit `Add hybrid knowledge search`.

### Task 6: Wiring, image and docs

**Files:**
- Modify: `src/packs/types.ts` (`ToolContext.embedder`, `ToolContext.db`), `src/app.ts` (`AppDeps.embedder`), `src/agent/build-agent.ts`, `src/index.ts`, `evals/provider.ts`, `Dockerfile`, `docker-compose.yml`, `docs/design.md`, `docs/deploy.md`, `README.md`
- Create: `scripts/fetch-model.ts`
- Test: update `test/agent.test.ts`, `test/chat.test.ts` (fake embedder)

**Interfaces:**
- `buildAgent` passes `db` and `embedder` into `ToolContext`; `searchKnowledgeTool` uses them.
- `src/index.ts`: `createEmbedder` from env, `await embedder.warm()` before `serve`, log one line with model + warm ms.
- `scripts/fetch-model.ts` downloads the configured model (and reranker if enabled) into `MODEL_CACHE_DIR`. Dockerfile runs it in the build (needs network at build only), copies `knowledge/`, sets `HF_HUB_OFFLINE=1` and `MODEL_CACHE_DIR` at runtime.
- Deploy flow: `docker compose up -d db` → migrate → `docker compose run --rm app npm run knowledge:sync` → `docker compose up -d`.
- `docs/design.md`: Knowledge section rewritten (own Postgres, local embeddings, RRF, bake-off result); "Calls I made" updated; remove the management-key text everywhere.

- [ ] **Step 1:** Update tests to inject the fake embedder; run → fail where wiring is missing. **Step 2:** Implement.
- [ ] **Step 3:** `docker compose build app`; start the app container with networking disabled for model fetches (`HF_HUB_OFFLINE=1`) and check `/health` and one search via a container-side script.
- [ ] **Step 4:** both suite runs + typecheck. **Step 5:** Commit `Wire local knowledge into the agent and image`.

### Task 7: Evals

**Files:**
- Create: `scripts/eval-retrieval.ts`, `test/retrieval-eval.test.ts` (DB-gated)
- Modify: `package.json` (`eval:retrieval`), `evals/support.yaml` (tighten cases 4, 11, 16), `docs/milestones.md`, `README.md`

**Interfaces:**
- `npm run eval:retrieval`: syncs knowledge into the DB at `DATABASE_URL` (or `TEST_DATABASE_URL` in tests) with the configured model, runs every `evals/retrieval.json` query through the real `searchKnowledge`, prints recall@3 / MRR per language and search p50/p95 ms, exits 1 below recall@3 0.90 (en) or 0.80 (kh, nl). The DB-gated test runs the same check when `TEST_DATABASE_URL` and `EMBED_TEST=1` are set.
- Tighten `evals/support.yaml`: case 4 → "takes 0%" style phrase or a `not-icontains "20%"`; case 11 → "never sell" / "do not sell"; case 16 → "30 days".

- [ ] **Step 1:** Implement the eval script and test. **Step 2:** Run `npm run eval:retrieval` → gates pass (if not, improve chunking/headers/boost, not the gates).
- [ ] **Step 3:** With `XAI_API_KEY`, run `npm run eval` (promptfoo) → record the pass rate in `docs/milestones.md` (M1 row); target ≥ 18/20; fix guide or core-rules wording, not the tests, until it passes.
- [ ] **Step 4:** both suite runs + typecheck. **Step 5:** Commit `Add retrieval eval and record eval results`.
