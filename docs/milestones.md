# Milestones

Design: `docs/design.md`. Each milestone gets its own plan in `docs/plans/` before work starts.

| # | Milestone | Done when | Plan |
|---|---|---|---|
| M1 | **Foundation**: Hono server, `/health`, `/v1/chat` streaming, packs loader, `support` pack, xAI Collections sync + search, Postgres chats/feedback, identity via serey-api, rate limits, promptfoo evals, Docker Compose | Support questions from the Help Center are answered correctly on the new server; eval set passes (2026-11-29: 18/20) | `plans/2026-11-28-m1-foundation.md` |
| M1b | **Local knowledge**: own Postgres 18 + pgvector hybrid search with local multilingual embeddings (replaces xAI Collections); retrieval eval | Khmer/Dutch/English questions find the right guide; retrieval and support evals pass (2026-11-29 retrieval, bge-m3 q8: recall@3 en 1.00, kh 1.00, nl 0.86; MRR 0.96 / 1.00 / 0.89; search p50 23 ms, p95 34 ms; after pinning the revision: same recall and MRR, p50 27 ms, p95 64 ms; support eval 19/20, single run) | `plans/2026-11-29-m1b-local-knowledge.md` |
| M2 | **Domains**: domains pack (buy, connect, look after) with signed approvals, live DNS diagnose; fe-serey-web proxy route, `ai` v5→v7 upgrade, cards in `MiniAIChat`, Domain helper button on Domains pages; Langfuse tracing | An owner buys or connects a domain end to end from the chat on live Global | — |
| M3 | **Guide bot port**: `post-guide` (incl. writing review) and `discovery` packs; fe `/api/ai/chatbot*` switched to serey-ai | `MiniAIChat` / `AIChatBox` run on serey-ai; old chat endpoints unused | — |
| M4 | **Migration**: Substack import, readers campaign (confirm send), YouTube import, podcast sync | A creator migrates from Substack through the chat | — |
| M5 | **Support handoff + more sections**: Chatwoot Agent Bot handoff; homepage/logo, money, shop/booking, analytics packs | Bot hands a chat to a person with history; each new pack has evals | — |
| M6 | **Retire old server**: move builder, summarize-post, categorize-post; switch serey-api; shut the old server | Nothing calls the old `AI_CHATBOT_BASE_URL` | — |

Owner decisions still open: Chatwoot vs another handoff channel (needed by M5); old bot's knowledge files (nice to have for M1/M3).
