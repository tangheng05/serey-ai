# Faster, friendlier answers

Owner approved items 1, 2, 7 and 4 of the 2026-12-01 review (speed first, then two visible touches).

## Why
Replies took 1.4–3.7 s to first text and up to 3 model calls; some turns reused only ~1,150 cached prompt
tokens; the bot sometimes wrote a guess before searching; action results showed a bare "Done"; there was
no way for users to rate answers.

## Goals
1. **Search first.** serey-ai runs `searchKnowledge` on the latest user text before the model call and
   attaches the hits to that user message for the model only (stored history stays clean, like
   `withDraft`). The model answers in one call; `search_knowledge` stays for a second, sharper search.
   A core rule forbids writing before tool calls. A failed or slow search attaches nothing.
2. **Prompt cache.** Find why consecutive turns reuse only ~1,150 tokens and fix it, measured with the
   `chat_reply` log (`cachedInputTokens`).
3. **Action lines.** `remember`/`forget` results show "Saved to memory" / "Forgot it" / "Not saved"
   (en/kh/nl) instead of "Done".
4. **Rate answers.** Thumbs up/down under each finished assistant reply, posted through a new fe proxy
   to serey-ai's existing `POST /v1/feedback`.

## Non-goals
Model switch, follow-up chips, server history (later items).

## Anti-goals
Slower first text; a stored conversation that contains injected help text; a rating that can target
another user's conversation (serey-ai already checks the owner).

## Approaches
Search-first: inject hits into the system prompt (breaks the cache every turn), into the latest user
message (chosen: prefix stays stable), or keep tool-only and add a rule (still two calls).
