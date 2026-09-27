---
name: weekly-client-report
description: The weekly Slack report for one TikTok Shop client: a Monday week-in-review of the last 7 days vs the prior 7 (affiliate GMV, units, videos, views, samples, DMs, replies, the creator sample funnel, the top videos posted that week) pulled from the shop analytics REST API by a vendored Bun engine, ending in three rule-derived, number-led next moves, and written as an offline HTML report, a markdown twin and a Slack-ready summary (at most 5 lines) in clients/<client>/reports/; Slack is draft-only, the summary is staged with slack_send_message_draft when the config names a channel and is never posted live. Invoke as /weekly-client-report <client> [--date YYYY-MM-DD] whenever asked for the weekly client update, the weekly Slack report, the Monday report, or "what happened last week" on a shop.
---

# Weekly client report (/weekly-client-report)

## Freshness (rules: [`../../reference/FRESHNESS.md`](../../reference/FRESHNESS.md))

- Vendor: cruva (REST only). Depends on: `reference/cruva/cruva-api-notes.md` (the 21 valid
  `/shop/stats` keys, the required `stats[]` array, `/affiliate/samples/funnel` returning 200,
  `/timeseries/videos` paging being a no-op).
- Re-confirmed live 2026-09-24 on the demo shop: `/shop/stats` rows carry `total_count` and
  `percent_change`; `/affiliate/samples/funnel` binds `time_from`/`time_to` (1,017 vs 793 requests
  for two adjacent weeks, dates echoed back) and returns five stages (requested, approved, shipped,
  delivered, posted); **`/timeseries/videos` ignores the date window entirely** (identical rows for
  a June and a September window), so the engine filters its top 100 rows by `post_time`.
- Step 0: check those docs' stamps. Stale per FRESHNESS.md §2 → run `/cruva-probe <client>` first.
- Any failed call, or a success with an unexpected shape, is a FAILURE (see the failure rule below).
  Self-correct via live introspection (§5), then write back (§6) or emit a DRIFT NOTICE.

**Why REST and not the MCP.** The library version of this skill is MCP-only so it can run as a
cloud routine with no secrets. The Cruva MCP connector available here cannot see this shop, so this
version runs a vendored REST engine with the key from the repo-root `.env`. That is also why the
routine is unregistered (see `routine.md`).

One page that answers, every Monday, "what happened on this shop last week, versus the week before,
and what do we do about it," plus a five-line Slack summary of it.

Read-only against the shop. Never DM creators, approve or reject samples, or toggle automations
from this skill. The only outbound surface is a Slack **draft**, gated by config.

## What it produces

All three in `clients/<client>/reports/`, named by the run date (the Monday), not the window end:

- `weekly-client-report-<YYYY-MM-DD>.html`: offline-safe HTML (inline CSS, embedded house faces,
  no CDN, no JS), **Skin B**.
- `weekly-client-report-<YYYY-MM-DD>.md`: the markdown twin, the durable record.
- `weekly-client-report-<YYYY-MM-DD>.slack.md`: the Slack-ready summary. At most 5 lines, no tables,
  no `|` characters, no em-dashes.

A rerun on the same date overwrites that day's three files.

## Prerequisites

- `clients/<client>/configs/weekly-client-report.json`: `brand`, `cruva_shop_id` (the vendor's
  INTERNAL shop id), `window_days` (7), `top_videos` (5), `slack_channel` (string or `null`),
  `notes` (free text the method block quotes, e.g. a known data quirk). Optional `calibration`
  overrides any rule threshold in `engine/config.example.json` (never the stat keys).
- `CRUVA_API_KEY` in the repo-root `.env` (Bun auto-loads it when run from the repo root). Never
  print or copy it.
- Engine deps once: `bun install --cwd skills/weekly-client-report/engine`.

## The engine (vendored, ships with this skill)

`engine/weekly-client-report.ts`: REST pulls → `RawPulls` → `derive` (pure) → `rules` (pure) →
`render` (HTML) + `markdown` (md twin, Slack text). Zero runtime dependencies.

```bash
# from the repo root
bun skills/weekly-client-report/engine/weekly-client-report.ts \
  --config clients/<client>/configs/weekly-client-report.json --date <YYYY-MM-DD>
```

| Flag | Meaning |
|---|---|
| `--config <path>` | client config (required) |
| `--date YYYY-MM-DD` | run date; default today in America/Los_Angeles. Window = `window_days` ending the day before; prior = the `window_days` before that |
| `--out-dir <dir>` | default `clients/<slug>/reports` (slug from the config path) |
| `--out <file.html>` | explicit HTML path; writes only that file (the golden gate) |
| `--fixture <json>` | render from a captured `RawPulls`; no key, no network |
| `--dump-fixture <json>` | capture this run's `RawPulls` |
| `--no-html` | md + Slack only |

The output embeds no clock: every date derives from `--date`, so a fixture re-render is
byte-identical to the live HTML. `tests/fixtures/alpine-usa.json` is a real capture (run date
2026-09-24) and `tests/example-config.json` drives the golden render.

## Step 1: Anchor the two windows

Take the run date (the Monday; `--date` when rerunning a past week). Current window = the 7 days
ending **yesterday**; prior = the 7 days before that. Never assume the year. Both ranges are printed
in the report header and the method block.

## Step 2: Headline numbers

`POST /shop/stats` for each window with the frozen 21-key list in `engine/config.example.json`
(an unknown key 400s the whole call, so add a key only after a probe). The current-window row's
`percent_change` is the vendor's own comparison against the equal-length prior window and is the
report's WoW basis; the prior-window pull only fills the "last week" column. A stat with a null
`percent_change` prints `n/a`, never `0%`.

Data-basis rule: on some shops `total_gmv` < `affiliate_gmv` (the demo shop, 2026-08-19, 2026-09-05
and 2026-09-24). Headline on **affiliate GMV**; show total GMV in the table with a footnote when the
inequality holds. Do not "fix" either number.

## Step 3: Creator sample funnel, both windows

`POST /affiliate/samples/funnel` with `{time_from, time_to}` for each window. Five stages:
requested → approved → shipped → delivered → posted. The route carries no delta, so WoW is computed
here, plus two stage rates per window: **post rate** = posted ÷ approved and **delivery rate** =
delivered ÷ shipped, each beside its raw counts. The MCP funnel's "reached" stage does not exist on
REST, so the library's request rate is not computed. Open requests in Content Pending come from the
route's `by_status`.

On a **404** the engine falls back to paging `/affiliate/samples/list` and counting requests created
in the window, staged by which milestone dates are set; the method block says which source was used.
Any other error is a failure.

## Step 4: Top videos

`POST /timeseries/videos` sorted by GMV, `page_size` 100 (paging is a no-op). The server ignores the
window, so the engine keeps the rows whose `post_time` falls in the current window and shows the top
`top_videos`: handle · title (60 chars) · GMV · units · views · GMV per 1K views · ad spend · link,
plus top-N share = Σ top-N GMV ÷ window affiliate GMV. GMV on these rows is to date.

If fewer than `min_window_videos` (3) were posted in the window, the table falls back to all-time
rank, is tagged **LIFE**, and the share line and concentration rule are skipped (lifetime rows
against one week of GMV is a unit mismatch).

## Step 5: Three next moves (rule-derived, each citing its number)

Evaluate in this priority order, print only the ones that fire, at most three. Each title leads with
a number; each move names the metric and the value that fired it. If fewer than three fire, the
report says "No further flags this week" instead of inventing one.

1. **Content follow-through**: approved requests up ≥ 20% WoW (funnel) but posted up < 5% → the gap
   is between approval and post; chase delivered and Content Pending creators.
2. **Outreach copy**: reply ratio < 10% → the DM is not converting; test new opener variants.
3. **Boost candidate**: a top video with ad spend = 0 and GMV per 1K views ≥ the window's `gpm` →
   organic winner with no paid support; flag for GMV Max (`/gmv-max-weekly-audit` owns the decision).
4. **Concentration**: top-N share of affiliate GMV ≥ 40% (window-basis table only) → the week rode on
   a handful of posts.
5. **Efficiency drift**: `gpm` down ≥ 15% WoW while views are up → reach grew faster than sales.
6. **Momentum**: affiliate GMV up ≥ 25% WoW → name what drove it from the tables.

Thresholds live in `engine/config.example.json` and can be overridden per client via `calibration`.

## Step 6: Render, then stage the Slack draft

The engine writes the md twin, the HTML and the `.slack.md` in one pass, after a copy lint that
fails the run (nothing written) on an em-dash, an "X, not Y" construction, a vendor name, a title
that is not number-led, a Slack text over 5 lines, or a `|` in the Slack text.

Slack: if `slack_channel` is non-null, stage the contents of the `.slack.md` with
`slack_send_message_draft` via the Slack connector; never `slack_send_message`. If it is `null`,
the `.slack.md` file is the deliverable and nothing touches Slack. The Slack lines are: brand and
window · affiliate GMV with WoW · the single biggest mover · the first next move · the report path.

## Presentation (house format, canonical)

Styles from [`../../reference/design-system.md`](../../reference/design-system.md), **Skin B**
(the house default for reports), built entirely by `chassisCss(resolveSkin(null, "B"))`; the
renderer source names no colour and no font, and `scripts/check-presentation.ts` enforces that.
Section structure, in order:

1. **Hero**: number-led title (`$29,775 affiliate GMV, up 7.7% week over week`), the window vs the
   prior week, run date, `WEEKLY` basis tag.
2. **KPI scorecard**: four tiles, Affiliate GMV · Affiliate units sold · Videos posted · Video views,
   each with its WoW delta.
3. **The read**: 3 to 4 sentences assembled from the numbers. No adjective without a number.
4. **Headline numbers**: all 21 stats, this week · last week · WoW.
5. **Creator sample funnel**: five stages, this week · last week · WoW, plus post and delivery rates.
6. **Top videos**: the Step 4 table + the share line (or the LIFE tag).
7. **Next moves**: numbered cards (≤ 3), each title · trigger · what to do.
8. **Method**: windows, delta sources, the funnel source, the video-window caveat, the `total_gmv`
   footnote, the config `notes`.

Copy rules for every output: number-led titles, no em-dashes, no "X, not Y", no vendor name in
client-facing text. A render that follows the data logic but not this section is the same class of
bug as a formula mismatch.

## Operating constraints / Data-basis rules

- **Failure rule: stop on the first failing call.** The engine pulls sequentially and throws on the
  first HTTP error, schema drift (`api-guard.ts`) or missing stat; nothing is written. Never invent,
  estimate or zero-fill a number to get a report out.
- Windowed: every number is the 7-day window or its WoW, except a LIFE-tagged video fallback.
- Deltas come from the vendor where it supplies one (Step 2) and are computed only where it does not
  (Step 3). The method block says which.
- A next move without a triggering value is not printed.
- Read-only: no ACTION endpoint is ever called here.

## Tests

`cd skills/weekly-client-report/engine && bun run typecheck && bun test`: windows, derive, rules,
markdown/Slack limits, the api client (drift, 429 retry, funnel 404 fallback) and api-guard.

## Routine

`routine.md` is the schedule slot. It is **unregistered**: a cloud routine has no local `.env`, and
the connector available to routines does not see this shop.

## Posture

Read-only by default. One gated outbound surface: a Slack **draft** via `slack_send_message_draft`,
off unless `slack_channel` is set. Never a live post.
