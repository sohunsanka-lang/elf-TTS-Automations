---
name: affiliate-health-score
description: Grade a TikTok-Shop client's whole affiliate program in one number from the Cruva REST API — a five-pillar scorecard (Acquisition · Activation · Efficiency · Retention · Concentration) scored as continuous LEVELS against the shop's OWN trailing-3-window baseline plus a 4-window TREND slope, collapsed into one Healthy/Stable/At-Risk/Critical band with a radar hero, a "why it scored" breakdown, ⚡ immediate fixes, a per-pillar causal breakout, a model-computed optimization key, key-man / top-performer / up-and-comer tables, and a structural fallback for shops with no windowed stats — output as a client-ready HTML scorecard (+ markdown twin). Invoke as /affiliate-health-score <client> whenever asked to build or refresh an affiliate-program health grade / scorecard for a client.
---

# Affiliate Health Score — one grade for the whole program (/affiliate-health-score)

## Freshness (rules: [`../../reference/FRESHNESS.md`](../../reference/FRESHNESS.md))

- Vendor: cruva. Depends on: `cruva-api-notes.md` (the 18 valid `/shop/stats` keys, the
  required-`stats[]`-array quirk).
- Step 0: check that doc's stamp — stale per FRESHNESS.md §2 → run `/cruva-probe <client>` first.
- Any failed call, or success with an unexpected shape, is a FAILURE → `fetchSps()` returns
  `number | null`; that null is load-bearing for a pillar score, so the engine must distinguish
  "SPS absent from the response" (throw) from "SPS legitimately unset" (null) — see S3.
- **Known drift surface, partially cross-checked 2026-08-19 via MCP against a reference demo
  shop**: the engine's header claims "some shops (demo shops)
  return an empty `data.stats` regardless" as the trigger for the structural Spec-A fallback. A live
  MCP `get_shop_stats` call for this exact shop returned full data for all 18 stat keys, not empty —
  **this is not conclusive** (MCP and REST are separate surfaces per `cruva-mcp-probes.json` `m6`,
  so a REST-specific empty-response quirk can't be ruled in or out from an MCP call), but it means
  the Spec-A trigger should be re-confirmed against a real REST call before assuming that shop still
  triggers it. If it doesn't, the Spec-A fallback path may be dead code that nobody has re-checked.

Produce a per-shop **Affiliate Health Score**: a single band a founder reads in ten seconds
(*"is my program healthy, and which way is it trending?"*), backed by five pillar sub-scores, a score
trajectory, ranked fixes, a causal breakout, and an optimization key — from the Cruva REST API.

Read-only against Cruva. Never DM creators, approve/reject samples, or mutate campaigns from this skill.

## The engine (vendored, ships with this skill)

The runnable engine **ships inside this skill** at `engine/` — a self-contained Cruva REST client +
scorer + scorecard renderer, no external engine dependency. Copy the skill and it travels with you.
Proven live in both directions — a declining production program (At Risk, low-40s, ▼ falling) and a
fast-growing one (Healthy, 90+, ▲▲ rising). Run it from the client's flat working dir:

```bash
# from clients/<client>/ — --env-file loads the SHARED root key; passing it disables
# Bun's automatic cwd .env load, so name the client's .env explicitly too (missing = fine)
bun --env-file=../../.env --env-file=.env \
  ../../skills/affiliate-health-score/engine/affiliate-health-score.ts \
  --config configs/affiliate-health-score.json
# console-only / structural view:
bun <engine>/affiliate-health-score.ts --config configs/affiliate-health-score.json --no-write
bun <engine>/affiliate-health-score.ts --config configs/affiliate-health-score.json --force-fallback
```

It reads `configs/affiliate-health-score.json` — `{ "brand", "cruva_shop_id", "brand_tokens"?,
"brand_assets"?, "cobrand"?, "calibration"?, "data_caveats"? }` — merges the optional `calibration` block over the engine's bundled
`config.example.json` defaults, and writes an offline HTML scorecard (+ `.md`) to `deliverables/`.
Flags: `--window N` (default 30), `--out <path.html>`, `--no-write`, `--force-fallback`. This skill is
the **operator's guide**: run it, read the pillar breakdown, calibrate, review.

Two optional client-config blocks shape the deliverable without touching a number:

- **`brand_assets.header_logo`** (+ `header_height`, default 38px) — a path **relative to the client
  config**, base64-inlined at build time so the file stays offline-safe. Absent, or a path that
  doesn't resolve, renders the header type-only and warns; a broken logo path never costs the client
  their scorecard.
- **`data_caveats: string[]`** — a data-completeness banner under the hero (HTML + markdown), for a
  source that is absent or mid-backfill. Say what is missing, then say what it does and does not
  change: a caveat that reads "data is missing" invites the reader to discount a grade that is
  actually sound. Ground it in a pulled number, not an assertion.

## What it produces

An offline-safe HTML scorecard (+ markdown twin) with:

1. **Hero** — a **five-pillar radar** (N-gon vs the dashed healthy-80 line, static server-rendered
   SVG, no JS) alongside the 0-100 index + band (Healthy / Stable / At Risk / Critical), the **trend
   arrow** (▼▼/▼/→/▲/▲▲), a **score trajectory** strip across the past windows, and an **Overview
   box**: key leaks (scored metrics < 70, weakest first), key fixes (top optimization-key levers with
   their +pts), and the high-level analysis. Optional **co-brand bar** (local assets inlined from the
   client config at build time — offline-safe; omit for an unbranded card).
2. **Five pillar bars** — each with its 0-100 level, per-metric points, and trend slope.
3. **"Why it scored N"** — plain-English, derived from the data (strongest/weakest pillars first),
   never a scripted narrative; every number traces to a pulled stat.
4. **⚡ Immediate fixes** — 4 ranked, data-grounded actions, each citing a pulled number.
5. **Who carries the program** — key-man / top-creator and up-and-comer (`is_fast_growing`) tables.
6. **"What's causing what"** — one causal-breakout box per pillar: **Cause** (the pillar's weakest
   scored metric, with its numbers) → **Why it matters** (the downstream mechanism: supply feeds
   activation feeds efficiency; concentration = key-man risk) → **Fix** (the driver metric's lever play).
7. **Optimization key** — every improvable metric as a lever, sorted by model-computed headroom:
   `+pts = (100 − metricScore) × metricShare-of-pillar × pillarShare-of-composite` — what the index
   gains if that one metric returns to 100 through the same anchors. Levers sum to the gap to 100
   (levers < 0.5 pts omitted and said so). **A score counterfactual, never a GMV forecast — label it.**
   One lever-play line per metric lives in the config (`lever_plays`) so the fix copy stays
   data-adjacent and tunable.

## Scoring model — LEVEL vs the shop's own baseline, plus a TREND

Calibrated to the shop's own recent history, **never to invented industry numbers.**

- **Level (the grade).** Pull the current 30-day window plus **3 trailing** windows from
  `POST /shop/stats` (**with the required `stats` array** — the endpoint returns empty without it;
  it **honors historical `date_range`**, probe-confirmed, so the shop's own past is the baseline).
  Each metric's level = `current ÷ mean(trailing 3)`, mapped through the continuous `ratio` anchors
  `[[0.5,0],[0.8,40],[1.0,70],[1.2,100]]` (piecewise-linear, clamped): **own norm = 70 pts; 20% above
  = 100; half = 0.** Concentration keeps structural absolute anchors (no own-history via REST). If a
  shop's history is < 4 windows, use what exists and say so — 3 windows is a thin norm.
- **Continuous, never banded.** A pillar reads `23`, not a blunt `0`. Tones: **red < 40 · amber 40-69
  · green ≥ 70.**
- **Trend (the direction).** Per pillar, least-squares slope across the 4 windows as **%/month of the
  series mean** → arrow (▼▼ ≤ −20 · ▼ ≤ −5 · → < 5 · ▲ < 20 · ▲▲). Overall trend = weight-mean of
  pillar slopes. Structural pillars (Concentration) have no honest series → no arrow.
- **Five pillars** (weights tunable in `config.example.json`): Acquisition(20) `distinct_creators` +
  `first_time_posters` · Activation(25) `samples_delivered` + `sample_requests` · Efficiency(20)
  sale-rate + `gpm` + `avg_gmv_per_video` · Retention(20) `avg_videos_per_creator` · Concentration(15)
  top-10 share + top-SKU share + mid-tier depth (structural).
- **Composite + overrides.** Pillar = weighted mean of scored metrics (N/A excluded, weight
  **renormalized**); index = weighted mean of pillars. Bands Healthy ≥80 · Stable ≥60 · At Risk ≥40 ·
  Critical <40. **Floor rule:** any red pillar caps the grade at **At Risk**. **Fragility flag:** a red
  Concentration pillar adds a **Fragile** tag.
- **Trajectory.** Each past window is scored against **its own** preceding baseline (the earliest
  window has none → blank), so the strip is an honest retro series, not the current model replayed.

## Metric traps (encoded in the engine — do not undo them)

- **Never score `gmv_per_sample_delivered`** — it is `affiliate_gmv ÷ samples`, a derived ratio that
  **rises mechanically when deliveries collapse** (survivorship). Context only.
- **Degenerate sale-rate guard:** on some shops `videos_with_sales` mirrors `videos_posted` exactly
  across every window — Cruva doesn't differentiate the stat there, so sale-rate is unmeasurable →
  **N/A + renormalize**, never a flattering 100%-of-norm.
- **GPM percentile is context, not score** — annotate the shop GPM with the creator-distribution
  percentile from `/timeseries/affiliates`; a representative per-video distribution is NOT obtainable
  (the videos endpoint returns a gmv-sorted top slice), so score the shop-level level.
- **Concentration shares run slightly conservative** — restrict to `gmv > 0` creators; the top-N
  numerator is exact but the long-tail denominator may be capped. Note it.
- **`GET /shop/sps`** (shop performance score) is hero **context, never scored**; 0/absent → n/a.

## C1 — the GMV Max blended-attribution guardrail (do not skip)

TikTok attributes paid + organic + affiliate GMV **collectively** under GMV Max, so per-affiliate GMV
on boosted content is inflated by paid lift. The engine measures the exposure and discloses it:

- From `POST /ads/campaigns` (body `{ "date_range": {...} }`): ENABLE campaigns, their
  `item_group_ids` SKUs, summed `ad_spend`.
- From `/timeseries/videos`: `paidGmvShare` = Σ gmv of videos with `ad_spend > 0` ÷ total video GMV.
- Recompute top-10 concentration on **organic-only** video GMV (videos with `ad_spend = 0`) as a
  sensitivity check. **If the organic slice is too thin** (> 80% of GMV boosted, common on real
  high-spend shops) say so — the cross-check isn't clean, and per-creator GMV must be read with the
  paid-attribution caveat. Surfaced as a **non-scored guardrail row** on Concentration + footer.

## Structural fallback (Spec A) — when a shop has no windowed stats

If `/shop/stats` returns an empty stat set (a brand-new shop with no history, or one where the surface
isn't backfilled), the engine **falls back to a structural-only score** from `/timeseries/affiliates`
(which returns roster rows regardless): Concentration (top-10 GMV share), Activation (share of roster
with GMV > 0), Growth (`is_fast_growing` share), Efficiency (roster GMV-per-view). No trend, no
Acquisition/Retention (excluded + renormalized), and the report is clearly labelled **"structural
fallback — roster shape only."** In practice `/shop/stats` returns data on both production and demo
shops once the `stats` array is sent, so the fallback rarely triggers — force it with `--force-fallback`.
**Calibrate the fallback anchors before quoting a grade** — they are a coarser prior than the Spec-B level model.

## Data-basis rules / Operating constraints (do not get these wrong)

- **`/shop/stats` needs the `stats` array in the request body.** Without it, the endpoint returns an
  empty set on *every* shop (this looks like "no data" but isn't). The engine always sends it.
- **`/shop/stats` is authoritative and windowed; the timeseries endpoints are structure-only** and
  **ignore the date filter** — use `/timeseries/affiliates|videos` for concentration, distributions,
  up-and-comers, and top tables, **never** for windowed dollar totals or a representative median.
- **Never score a derived ratio that moves with its own denominator** (the GMV/sample trap above).
- **C1 GMV Max exposure is disclosed, never hidden.**
- **No fabrication.** Every number comes from a Cruva call; every weight/anchor/lever-play lives in
  the config. N/A metrics (true sample-to-post, time-to-first-video, cohort M2 retention, sample ROI
  needing COGS, commission efficiency needing a target rate) are excluded + weight-renormalized +
  disclosed in the footer, never invented.
- Rate limit ~3 req/s, 50k/day; no webhooks — cron-poll. The engine throttles ~400 ms between
  paginated pulls and between sequential window pulls.

## Calibrate before quoting a grade on camera

Weights, band cutoffs, ratio anchors, and lever-play copy are tunable defaults in one config block.
Run it on a real shop's output first — the anchors are judgment applied to the shop's OWN baseline,
not invented absolutes, but 3 windows is a thin norm; more history buys seasonal context for free.
`[VERIFY: category prior — beauty/apparel programs run more concentrated than mass-CPG; a genuine
single-hero brand may warrant looser Concentration anchors. Change deliberately, in the config, note
it in the deliverable.]`

## Presentation (house format — canonical)

The scorecard renders on a skin from
[`reference/design-system.md`](../../reference/design-system.md), preserving the engine's v4
anatomy: **hero grade** (letter grade + score, display type) → **5-pillar radar/breakdown** (one
tile per pillar with its band chip) → **⚡ immediate fixes** → **optimization key** (lever plays).
Band colors follow the house chip semantics (green = healthy band, amber = watch, clay = failing);
any pillar the data couldn't support says so on its tile. Grade math lives in the engine config —
the skin never changes a number.

## Posture

Read-only by default. This skill only calls Cruva READ endpoints. The "why it scored" narrative, the
⚡ immediate fixes, and the optimization-key plays (brief rebuilds, sample-queue clears, re-activation
DMs, top-creator retainers) are **recommendations for a human**, gated behind explicit confirmation,
never executed from here.

## Before you finish — run the gate

```bash
bun run check    # from the repo root
```

`bun run check` is the presentation canon, the runtime rule (Bun only), the golden renders, and every
engine's types and tests. A report that follows this skill's data logic but not the house format is
the same class of bug as a wrong formula, and this is the command that catches it. If it reports a
golden diff you made on purpose, `bun run sync-golden` and commit the new golden with your change.
