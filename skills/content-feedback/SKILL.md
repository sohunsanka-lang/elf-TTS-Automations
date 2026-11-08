---
name: content-feedback
description: Process a client's queued content-review submissions into real 1:1 coaching DMs, preferring Cruva's own AI-analyzed comparable videos (scored hooks, selling points, content overview — no Gemini needed when Cruva has already analyzed the video) and falling back to a Gemini video-to-video comparison only when Cruva returns no analyzed comparable for the category `[VERIFY: the Gemini fallback has not been exercised live]`, delivered through the Discord bot's drop-file seam. Invoke as /content-feedback <client> whenever the pending-feedback queue has entries to drain.
---

# Content Feedback (/content-feedback)

## Freshness (rules: [`../../reference/FRESHNESS.md`](../../reference/FRESHNESS.md))

Cruva-calling: Step-0 gate applies — check `reference/cruva/` staleness stamps;
`/cruva-probe <client>` refreshes. This skill maintains `feedback-responses.meta.json`
(`{ pulled_at, brand }`) on every run.

Wires the confirmed-working pipeline into the live submission flow. When a creator posts an
attachment in the content-review channel, the bot (the bot repo's `src/contentReview.ts`) already
reacts 👀, tags a human reviewer, and appends a request to
`$<CLIENT>_BOT_DATA_DIR/cruva/pending-feedback-requests.jsonl`. This skill drains that queue.

## Key finding (2026-08-19): Cruva already analyzes video content — use that first

`search_videos` (and the marketplace video tools) return `content_overview`, `hooks` (each
`{hook, explanation, score}`), `top_selling_points` (each `{selling_point, explanation, score}`),
`target_audience`, `tone`, `product_notes`, `product_integration_type`,
`product_screen_time_seconds`, `product_visible_3s`, `lighting_quality`, and `transcript` — **for
videos Cruva's own backend has already analyzed**. Whether a video has been analyzed shows in the
`analysis_time` field (non-null = analyzed). Coverage isn't universal — most videos in a shop's
history have `analysis_time: null` — but enough of the top performers usually are analyzed to find
a genuinely strong comparable without ever touching Gemini or yt-dlp. Confirmed live: built a real
coaching DM entirely from one analyzed video's scored hooks/selling-points/product-visibility data
and delivered it through the actual ingest pipeline — no fabrication, no Gemini call.

## Prerequisites

- Cruva MCP connector for THIS client (two-accounts gotcha).
- `<CLIENT>_BOT_DATA_DIR` from `clients/<client>/.env`. **Stop if unset.**
- Gemini fallback only: `GEMINI_API_KEY` for this workspace and `yt-dlp` on PATH — confirm the
  key actually works before relying on that path.

## Steps

1. Read `$<CLIENT>_BOT_DATA_DIR/cruva/pending-feedback-requests.jsonl`. Each line:
   `{ message_id, author_id, tiktok_handle, attachment_urls, requested_at }`.
   `tiktok_handle` may be `null` if the creator hasn't run `/verify` yet — that's fine, this
   pipeline keys on `author_id`/the Discord attachment directly, it doesn't need the identity map.
2. Skip any `message_id` already present in `feedback-responses.jsonl` (this file is the output,
   but also doubles as the done-list — check it first so re-running the skill on a growing request
   queue doesn't reprocess).
3. For each new request, find a comparable: `search_videos(shop_id, min_gmv=..., sort_by="gmv")`
   or `list_marketplace_product_videos` for the client's product category (**match by
   category/search term, not `product_id` — product IDs are shop-specific**), then look for a
   top-GMV result with `analysis_time` set.
   - **If an analyzed comparable exists**: write the coaching DM directly from its Cruva fields —
     quote the scored hook(s) and selling point(s), note `product_visible_3s` /
     `product_screen_time_seconds` / `lighting_quality` / `tone` as concrete, specific
     observations. No Gemini call needed for this path.
   - **If nothing in-category is analyzed**: fall back to the video-to-video pipeline — download
     the submitted attachment (`attachment_urls[0]`, direct Discord CDN URL) and the comparable via
     `yt-dlp`, upload both to Gemini's Files API, run a timestamped comparison prompt.
   - Either way: condense into a short, encouraging DM (this is coaching, not a grade — warm,
     specific, one clear next action).
4. Append one line to `$<CLIENT>_BOT_DATA_DIR/cruva/feedback-responses.jsonl`:
   `{ message_id, author_id, feedback_dm }`. **Append-only, never truncate** — the bot's ingest
   (`ingestFeedbackResponses` in the bot repo's `src/ingest.ts`) dedupes by `message_id` via
   `feedback_dm_log`, so a duplicate append is harmless but deleting history isn't recoverable.
   Then write `feedback-responses.meta.json` (`{ pulled_at, brand }`) — every run, even a run that
   drained nothing.

## After running

Report how many requests were processed, which path each used (Cruva-native vs. Gemini
fallback), and drop the DM text for at least one in the chat so the user can sanity-check
tone/quality before this runs unattended on a routine.

## Posture

Read-only against Cruva; writes only coaching-DM drop files the bot delivers. Creator-facing copy
— surface at least one drafted DM for a human read every run until quality is trusted.
