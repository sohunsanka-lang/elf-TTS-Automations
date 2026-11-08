---
name: trend-brief
description: Weekly analysis of top-performing marketplace/affiliate videos and ad-creative stats for a client's shop, written up as a creator-facing trend breakdown (Cruva's own scored video analysis first, Gemini only as fallback) and dropped as engagement content for the client's Discord bot Mon/Wed/Fri posts. Invoke as /trend-brief <client> whenever the week's engagement content needs a refresh — the bot skips its Monday/Wednesday posts rather than posting stale content, so this is the refresh that keeps them live.
---

# Trend Brief (/trend-brief)

## Freshness (rules: [`../../reference/FRESHNESS.md`](../../reference/FRESHNESS.md))

Cruva-calling: Step-0 gate applies — check `reference/cruva/` staleness stamps;
`/cruva-probe <client>` refreshes. This skill IS the freshness source for the bot's engagement
posts: `engagement-content.json` carries `pulled_at` + `brand`, and the bot SKIPS Monday/Wednesday
posts (with a staff note) once that stamp is older than its `engagementStalenessDays` threshold —
so a lapsed weekly run degrades to silence, never to stale content posted as current.

Makes the bot's support-channel Mon/Wed/Fri posts (see the bot repo's `src/engagement.ts`,
creator-community-bot) live instead of hand-seeded. Good candidate for a weekly routine once the
output quality is validated a few times manually — but scheduled syncs wait for the VPS move;
run it manually for now.

## Prefer Cruva's own video analysis over a fresh Gemini pass

`search_videos` (and the marketplace video tools) return `content_overview`, `hooks` (scored),
`top_selling_points` (scored), `target_audience`, `tone`, `product_notes`,
`product_screen_time_seconds`, `product_visible_3s`, `lighting_quality`, `transcript` for videos
Cruva's own backend has already analyzed (`analysis_time` field is non-null). Confirmed live
2026-08-19: real "try this" angles can be written directly from these fields — no Gemini call, no
yt-dlp download, no fabrication. Coverage isn't universal (most videos in a shop have
`analysis_time: null`), so check a handful of top-GMV results before assuming you need the Gemini
fallback below.

## Prerequisites

- Cruva MCP connector for THIS client (two-accounts gotcha).
- `<CLIENT>_BOT_DATA_DIR` from `clients/<client>/.env`. **Stop if unset.**
- Gemini fallback only: a working `GEMINI_API_KEY` for this workspace (confirm before relying on
  it) and `yt-dlp` on PATH.

## Steps

1. `search_videos(shop_id, sort_by="gmv")` (or `list_marketplace_product_videos` for the client's
   product category — **match comparables by category/search term, not `product_id`, product IDs
   are shop-specific**) — pull the current top performers, note which have `analysis_time` set.
2. `list_gmv_max_creatives` or `/ads/creatives` equivalent for per-video CTR/conversion/view-rate
   stats on the client's own top creatives.
3. Write the "what's working" narrative:
   - **If enough top performers are Cruva-analyzed**: build the 2-3 "try this" angles straight
     from their scored `hooks`/`top_selling_points`/`content_overview` — quote the actual scored
     hook/selling-point text, cite `product_visible_3s`/`product_screen_time_seconds` as concrete
     pacing observations. This is the default path — no Gemini needed.
   - **Only if nothing relevant is analyzed**: fall back to Gemini (download via yt-dlp, or work
     from stats/metadata alone for a lighter text breakdown).
4. Write two files:
   - **`$<CLIENT>_BOT_DATA_DIR/cruva/trend-brief.json`** — the full write-up, for
     reference/archival: `{ pulled_at, brand, week_of, summary, angles: [...],
     source_video_links: [...] }`.
   - **`$<CLIENT>_BOT_DATA_DIR/engagement-content.json`** — overwrites the file the bot's
     `src/engagement.ts` reads, in the bot's own `data/` dir (**not** `data/cruva/**` — this is
     the one skill output that lives outside the cruva drop dir). Exact shape required:
     ```json
     {
       "pulled_at": "ISO timestamp",
       "brand": "<client slug>",
       "hookOfTheWeek": { "handle": "", "hook": "", "hookScore": 0, "views": 0, "gmv": 0, "videoLink": "" },
       "topWins": [{ "handle": "", "gmv": 0, "views": 0, "title": "", "videoLink": "", "hook": "optional" }]
     }
     ```
     `brand` must be the client slug exactly — the bot REFUSES a wrong-brand file (this is what
     stops one client's content posting to another client's server). Friday's post is a static CTA
     with no data dependency — nothing to write for it.

## After running

Show the user the drafted week's three posts before considering this done — this is
creator-facing copy going out three times a week, worth a quick human read even though nothing
here is a payment or an irreversible action.

## Posture

Read-only against Cruva; writes only engagement drop files. Creator-facing copy — human-read the
week's posts every run until quality is trusted.
