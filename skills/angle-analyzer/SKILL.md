---
name: angle-analyzer
description: Analyse every affiliate video a client's TikTok Shop has had since a start date (transcript, on-screen text, hook, selling points, creative idea, content type, tone and one theme from the client's fixed list) and, for any month that has a creative brief, judge which brief angle each video follows (strong, partial or none, with quoted evidence); store it all in the client's own Supabase content database and roll it up by theme and by angle per week. Cruva's own analysis is used when it exists; otherwise Gemini 3.5 Flash Lite watches the smallest mp4 at low resolution, under a weekly spend cap. Read-only on Cruva. Invoke as /angle-analyzer <client> for a daily run, a backfill, a dry-run cost check, or a question like "which content angles are working" or "are creators following this month's brief".
---

# Angle analyzer (/angle-analyzer)

What does each creator video say and show, which kinds of video sell, and (when there is a brief)
are creators making the brief? Every video posted since `startDate` gets one stored analysis and one
theme from a fixed list. A month with `clients/<client>/configs/briefs/<YYYY-MM>.json` also gets a
verdict per video. Merged from CAKES' `/content-analyzer` (the base) and CSC's `/angle-tracker`
(brief mode); see [`PROVENANCE.md`](PROVENANCE.md).

## Freshness (rules: [`../../reference/FRESHNESS.md`](../../reference/FRESHNESS.md))

- Vendor: cruva. `POST /affiliate/videos/list` (nested `date_range` walk, `just_count`, the
  `filters.video_ids` lookup) and `POST /timeseries/products` (`search_params.date_range`). Verified
  on CAKES 2026-10-12 (444 videos, 36 with Cruva's analysis, 12 requests, no 429).
- Vendor: gemini. `generateContent`, inline base64 video, `MEDIA_RESOLUTION_LOW`.
  `gemini-3.5-flash-lite` answered on CAKES' key 2026-10-12.
- Step 0: run `--dry-run` first on any new client or stale stamp. A 200 with an unexpected shape
  throws (`engine/lib/cruva/guard.ts`) rather than storing zeros.
- Known drift surface: the Cruva analysis fields (`transcript`, `hooks[]`, `top_selling_points[]`,
  `content_overview`), and Gemini's structured-output schema handling.

## Set up a client

1. Copy `engine/config.example.json` to `clients/<client>/configs/angle-analyzer.json`. Fill
   `brand`, `brand_line` (one sentence naming the brand and its products) and `themes` (8-12
   snake_case keys with a one-line description each, from the brand's product lines; mark it
   `[VERIFY]` in `_comment` until the client agrees it), `cruva_shop_id`, `startDate`, and the two
   env var names in `supabase`.
2. Apply `supabase/migrations/20261108_angle_analyzer_init.sql` to the client's own Supabase project
   ([`supabase/README.md`](supabase/README.md)). Put the URL and secret key in the root `.env` under
   the names the config gives. Never point two clients at one project.
3. Optional brief mode: one `clients/<client>/configs/briefs/<YYYY-MM>.json` per month, the brief's
   own words, shaped like `engine/tests/fixtures/briefs/2026-10.json` (`month`, `title`, `source`,
   `overview`, `angles[]` with `key`, `name`, `product`, `angle`, `concept`, `hookIdeas[]`,
   `whatToShow`, `cta`). Never write an angle the brief does not contain.

## Prerequisites

| Dependency | Required? | When absent |
|---|---|---|
| `CRUVA_API_KEY` | yes | stops before any call |
| `GEMINI_API_KEY` | yes, except `--dry-run` and `--metrics-only` | stops, naming the key |
| the two Supabase vars named in the config | yes, except `--dry-run` | stops, naming both; a dry run assumes nothing is analysed yet |
| the migration applied | yes for a live run | the first write fails with `PGRST205`; a dry run carries on |
| `yt-dlp` with its `curl-cffi` extra | only for videos Cruva has not analysed | those fail and retry, up to `maxAttempts` |

## Run

```bash
bun skills/angle-analyzer/engine/angle-analyzer.ts --client <client> --dry-run              # plan + estimate, no model, no DB write
bun skills/angle-analyzer/engine/angle-analyzer.ts --client <client> --limit 30             # a small real run
bun skills/angle-analyzer/engine/angle-analyzer.ts --client <client>                        # up to maxNewPerRun, oldest first
bun skills/angle-analyzer/engine/angle-analyzer.ts --client <client> --metrics-only         # refresh views, GMV, units
bun skills/angle-analyzer/engine/angle-analyzer.ts --client <client> --rejudge              # after editing themes or brand_line
```

Per run:

1. Pull every video posted from `startDate` and refresh its metrics (every tracked month, every run).
2. **Brief re-judge.** A done video whose month's brief arrived, changed or was removed since it was
   judged goes back to pending and is judged again from its stored text. No download, no flag.
   `--rejudge` also does this for a theme or brand-line edit.
3. Select what is not done, not restricted and not out of attempts. Oldest first, capped.
4. **Cruva first.** A video Cruva has analysed is never downloaded: its components are Cruva's, and
   Flash Lite reads that text only for the theme (and the verdict).
5. **Otherwise Gemini watches it.** Smallest mp4, inline, low resolution, deleted at once. One call
   returns every component, the theme and, in a brief month, the verdict.
6. **Restricted or over 14 MiB:** theme (and verdict) from the caption alone, confidence capped at
   `captionConfidenceCap`, marked restricted, not retried. An address block retries until the last
   allowed attempt.
7. Spend: every call reserves its estimate first and writes its real cost as soon as it returns, even
   when the answer is rejected. A call that would cross `spend.maxUsdPerWeek` is not made (exit 3).
   The week is seeded from the database's append-only `spend_ledger`, so the cap holds across cloud
   clones. A shared `run_lock` keeps two machines from running at once, and every live run writes one
   `runs` row (start, finish, exit code, counts, cost), so a downstream job can wait for a finished run.

**Optional confirm pass (brief mode only).** Add `models.confirm`, its price and `confirmWhen` (see
`_confirm_comment` in the example config) and a flagged verdict (any angle, low confidence, a
`partial`, or a primary error) is re-judged by the larger model; that answer is stored and both calls
are charged. Off by default: the default is one Flash Lite call per video.

## What it produces

- **The database** (the output that matters): `videos` (identity + latest metrics + status) and
  `video_analyses` (components, `theme`, the verdict columns, `source`, model, prompt version, cost,
  raw answer). Column meanings in [`supabase/README.md`](supabase/README.md).
- `clients/<client>/deliverables/angle-analyzer-<date>/` (gitignored): `summary.md`, `videos.csv`,
  `rollup.csv` (theme x ISO week), `angles.csv` (brief angle x ISO week with strong/partial, only
  when a month has a brief), `run.json`.
- **Exit codes:** `0` finished; `3` stopped on the spend cap, the Gemini quota or the run time budget
  (`maxRunMinutes`, default 25: the engine ends itself before the cloud's command time limit; not a
  fault, the rest stay pending, and `run.json` `result.stopKind` says which). A spend-cap stop with
  videos waiting writes `owner-alert.txt`, a draft the routine quotes in its run report (never sent). `pending` counts every
  waiting video, not only this run's batch; `1` an error, or a fault the run cannot work through (the spend ledger unreachable
  three flushes running, the run lock lost, billed calls left unrecorded).

## Data basis

- **Read on every run:** every video posted since `startDate`. Nothing is read only once.
- **Lookback:** the whole tracked span. Views, GMV and units on a video keep moving for weeks after it is posted, so a shorter lookback would freeze old videos at stale numbers.
- **Cost of a full read:** about one request per 100 videos in the span, plus the counts that cut the span into slices of at most 1,000 rows. It grows as the span grows; the run log prints the request count.

## Operating constraints

- **Refresh policy (this skill's own choice):** every video posted since `startDate` is re-read on every run, so views, GMV and units stay current after a month ends.
  The cost grows with the tracked span. The read is by time slice, never by deep page: no request
  skips more than 1,000 rows (`engine/lib/cruva/paging.ts`, rules in `reference/data-sync.md`). The
  database is read by key, not by offset. Move `startDate` forward when old months no longer need
  fresh numbers.
- **Themes are a draft until the client agrees them.** Editing `themes` changes the prompt version;
  `--rejudge` then re-classifies stored videos from their text. `--rewatch` forces a fresh watch.
- **Cost.** About 3,970 input tokens per watched video at low resolution (CSC 2026-10-06), about
  $0.0033 a video; CAKES' 444-video October dry run estimated $3.10. Dry-run estimates price the
  primary call only; confirm calls depend on the verdicts.
- **Missing numbers stay missing.** Metrics Cruva did not return are null, not zero, in the database
  and the rollups.
- `videos.csv` prefixes creator-written text that starts with `=`, `+`, `-` or `@` with an
  apostrophe, so a spreadsheet does not run it.
- Cruva is paced at `cruvaMaxRequestsPerSecond` with wait-and-retry on 429.

## Scheduling

A cloud routine, daily; [`routine.md`](routine.md) is the template (register it disabled, enable after
the checklist there passes).

## Posture

Read-only against Cruva and TikTok. The only remote writes are to the client's own content database.
It classifies and stores; it never messages a creator, boosts a video or changes anything in Cruva.
