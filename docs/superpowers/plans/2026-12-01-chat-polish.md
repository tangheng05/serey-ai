# Chat Widget Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Steps use `- [ ]`.

**Goal:** Make the assistant widget feel like ChatGPT/Gemini: stop, multi-line input, starter questions, copy, one name, and friendly errors.
**Architecture:** fe only (`fe-serey-web-assistant-master`, branch `creator-assistant-master`); shared chat UI in `src/components/AssistantChat/`, panel in `src/components/CreatorAssistant/AssistantPanel.js`, guide bot in `src/components/Feeds/GuideBotChat.js`, styles `src/assets/scss/custom/_mini-ai-chat.scss`, copy `src/translate/creator_assistant.js` (en/kh/nl).
**Spec:** owner-approved items from the 2026-12-01 widget review (1 Stop, 2 growing input, 3 length limit, 6 starter questions, 7 copy, 8 one name) plus owner request: friendly error design. Retry resends the last user question (server has no regenerate).

## Global Constraints
- Serey blue `#0047ab`, current look (grey reply cards, navy user bubbles, system font). kh/nl copy machine-written.
- Server limit: messages over 4,000 characters are rejected → block sending past 4,000.
- Checks: `npx eslint` on touched files + `npx playwright test -c playwright.assistant.config.js` (stop `next dev -p 3030` first). Update HTML snapshots only for intended markup changes and say so.
- Short commits, no co-author lines. Keep earlier behaviour: input keeps focus, fade-in, answer start in view, ratings.

## Review Focus
1. Stop mid-answer → partial text stays, input usable, next question works.
2. Paste 5,000 chars → counter warns, send disabled; Enter does nothing.
3. Shift+Enter adds a line; Enter sends; IME composition (Khmer keyboards) Enter doesn't send mid-composition.
4. Two tool errors in one reply → one friendly line, not two raw ones.
5. Rating row never hidden under the Quick actions bar.

### Task 1: Stop button and growing input
**Files:** `AssistantChat/ChatInput.js`, `AssistantPanel.js`, scss, translations, e2e.
- [ ] Tests: while streaming the send button becomes Stop (aria-label) and clicking it ends the stream, keeps partial text, re-enables send; input grows to max 5 lines then scrolls; Shift+Enter inserts newline, Enter sends, Enter during IME composition (`isComposing`) doesn't send; at >4,000 chars a counter shows `4012 / 4000` style and send/Enter are blocked; counter hidden under 3,500.
- [ ] Implement (textarea, `stop()` from useChat). Commit "Stop button and growing input".

### Task 2: Starter questions and one name
**Files:** `GuideBotChat.js`, `AssistantPanel.js`/`ChatChips.js`, translations, scss, e2e (+ snapshots).
- [ ] Guide bot: name "Serey AI" everywhere (header, greeting, placeholder "Ask Serey AI anything…", trigger aria-label) in en/kh/nl. Creator dock keeps "Serey assistant".
- [ ] Empty state (no messages yet): show 4 starter cards (icon + one line) under the greeting, filling the blank area; tapping sends the question. Guide bot starters: create a platform, plans and prices, write a post, earn money. Creator dock keeps its pack chips but rendered as the same starter cards in the empty state.
- [ ] Tests: names; 4 starters shown on a fresh chat, hidden after the first message; tap sends its query. Commit "Starter questions and one name".

### Task 3: Copy answer
**Files:** new `AssistantChat/ChatActions.js` (or extend `ChatRating.js`), `AssistantPanel.js`, translations, scss, e2e.
- [ ] Copy icon next to the thumbs on finished replies copies the reply's plain text (markdown stripped to readable text) and shows "Copied" for ~1.5 s. Tests: clipboard content (grant permissions), "Copied" feedback. Commit "Copy answers".

### Task 4: Friendly errors and rating clip
**Files:** `cards/index.js` (line ~86 raw `output.error`, `output-error` case), `AssistantPanel.js` (chat error bubble), translations, scss, e2e.
- [ ] Tool errors: never show raw server text. Show one soft notice per reply (amber/grey rounded box, warning icon, "Couldn't finish that step. Try again in a moment.") no matter how many tools failed.
- [ ] Chat-level errors (network, 5xx, 429 rate limit, offline): a designed error card with an icon, a friendly line per type (offline: "You're offline. Check your connection."; rate limit: "Too many messages. Try again in a minute."; other: "Something went wrong.") and a Retry button that resends the last user question.
- [ ] Fix: the rating row is clipped under the Quick actions bar; it must be fully visible.
- [ ] Tests: two failing tools → one notice, no "Internal server error" text; 500 from chat → card + Retry resends; offline (context.setOffline) → offline text; rating row fully visible with quick actions present. Commit "Friendly errors".
