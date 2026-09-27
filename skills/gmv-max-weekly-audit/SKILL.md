---
name: gmv-max-weekly-audit
description: Build a weekly GMV Max audit for a TikTok-Shop client from the Cruva REST API, framed as a media buyer's routine (ROAS/CPA, budget pacing, CTR/CPM/CVR, creative fatigue → pause/scale/replace), output as a client-ready HTML report. Invoke as /gmv-max-weekly-audit <client> whenever asked to create or refresh a GMV Max / paid-creative weekly report for a client.
---

# GMV Max Weekly Creative Audit — media-buyer template

## Freshness (rules: [`../../reference/FRESHNESS.md`](../../reference/FRESHNESS.md))

- Vendor: cruva. Depends on: `cruva-api-notes.md` (REST envelopes, `/ads/*` behavior),
  `cruva-tools-reference.md` §13 (GMV Max & Spark).
- Step 0: check those docs' stamps — stale per FRESHNESS.md §2 → run `/cruva-probe <client>` first.
- Any failed call, or success with an unexpected shape, is a FAILURE → the engine's `BENCHED_STATUSES`
  enum and the `ad_spend`/`orders`/`cost_per_order` fields the CPO ranker depends on need guarding
  (see S3) — a renamed field silently misclassifies every creative.
- **Known drift surface, live-verified 2026-08-19 via MCP `list_gmv_max_creatives` against a reference
  USA** (shop a reference demo shop): confirmed the engine's dual-spelling
  `BENCHED_STATUSES = ["NOT_DELIVERING", "NOT_DELIVERYING"]` handling is correct and currently
  load-bearing — this shop's live `available_statuses` enum is
  `[AUTHORIZATION_NEEDED, DELIVERING, EXCLUDED, IN_QUEUE, LEARNING, NOT_ACTIVE, NOT_DELIVERYING,
  REJECTED, UNAVAILABLE]`, i.e. only the **misspelled** variant is present. If Cruva fixes the typo,
  the correctly-spelled `NOT_DELIVERING` would still be caught by this dual-spelling handling — but
  confirm this per client via `/cruva-probe`, since the enum is shop-specific, not global. Also
  confirmed live: `title` **does** exist on GMV Max creative rows (unlike the separate marketplace-
  video surface documented in `cruva-mcp-reference.md` §10, which has no `title` field per
  `cruva-mcp-probes.json` `m1`) — the two video surfaces are not interchangeable in shape.

Produce a weekly, per-shop GMV Max audit that reads like a media buyer wrote it, from the
Cruva REST API, output as an offline-safe HTML report in the client's brand style. GMV Max is
an **auto-managed** channel — the buyer does not set bids or audiences. The only levers are the
**ROAS target**, the **daily budget**, and **which creatives feed vs get cut**. This audit
translates the classic KPI stack into those three levers and ends in a ranked action queue.

Read-only against Cruva. Never DM creators, change budgets, or mutate campaigns from this skill.

## What it produces

An HTML report with four sections:
1. **Profitability & pacing** — ROAS & CPA (WoW) + per-campaign target attainment.
2. **Engagement efficiency** — blended CTR / CPM / CVR + AOV.
3. **Creative health** — pause / scale / replace matrix, ranked on cost-per-order (CPO).
4. **This week's moves** — ranked actions, each tagged to a lever (TARGET / SCALE / REPLACE / FIX).

## The framing (six media-buyer pillars → three GMV Max levers)

| Media-buyer pillar | Where it lands | Lever |
|---|---|---|
| ROAS & CPA | §1 hero scorecard (WoW) | — |
| Budget pacing | §1 target attainment | **ROAS target** |
| CTR (relevance / fatigue) | §2 + per-creative | **which creatives feed** |
| CPM (auction cost) | §2 + per-creative | which creatives feed |
| CVR (PDP / checkout) | §2 + per-creative | which creatives feed |
| Creative fatigue & performance | §3 pause/scale/replace | which creatives feed (+ budget) |

## The engine (vendored, ships with this skill)

The runnable engine **ships inside this skill** at `engine/` (REST client `lib/cruva-gmvmax.ts` +
report generator `gmv-max-weekly-audit.ts`), config-driven and proven live
against a live shop. Copy the skill and it travels with you. Don't re-author it per client — run it
from the client's flat working dir:

```bash
# from clients/<client>/ — --env-file loads the SHARED root key; passing it disables
# Bun's automatic cwd .env load, so name the client's .env explicitly too (missing = fine)
bun --env-file=../../.env --env-file=.env \
  ../../skills/gmv-max-weekly-audit/engine/gmv-max-weekly-audit.ts \
  --config configs/gmv-max-weekly-audit.json
# dry-run (live pull, no write):
bun <engine>/gmv-max-weekly-audit.ts --config configs/gmv-max-weekly-audit.json --dry-run
```

It reads `configs/gmv-max-weekly-audit.json` — `{ "brand", "cruva_shop_id", "brand_assets"?,
"calibration"? }` — merges its optional `calibration` block over the engine's bundled
`config.example.json` defaults, and writes the client-branded HTML report (+ `.artifact.html`) to
`deliverables/`. This skill is the **operator's guide**: re-probe the shop, calibrate, run, review.

`brand_assets` points at the client's own marks, paths relative to the config file:
`{ "header_logo", "header_height"?, "footer_logo"?, "footer_height"? }`. They are inlined as data
URIs so the report stays offline-safe. With no `brand_assets` the header falls back to the brand
name set in the client's `brand-tokens.json` display font.

## Prerequisites

- **Flat client layout.** Working dir is `clients/<client>/`, with a config at
  `clients/<client>/configs/gmv-max-weekly-audit.json` (`brand`, `cruva_shop_id`, optional
  `calibration`) and deliverables written to `clients/<client>/deliverables/`.
- The **shared** Cruva account key as `CRUVA_API_KEY` in the **repo-root** `.env` (gitignored) —
  one account key serves every brand; `clients/<client>/.env` carries only that brand's shop id.
  Load both with `--env-file=../../.env --env-file=.env` (see the invocation above).
- The client's Cruva internal `shop_id` — get it from `GET /v1/account/shops` (the only call that
  needs just the api-key). This is the Cruva shop id, **not** the TikTok shop id.
- **Bun** on PATH. The engine has zero runtime deps (`bun install` only needed for `bun run typecheck`).

## Step 1 — RE-PROBE the client (do this for every new client)

Four things vary between Cruva shops. **Never assume — probe, then hardcode what you find.** A
`page_size:1` call per status plus one creative row settles most of it:

1. **Which ad statuses return rows.** The `statuses` enum lists ~11 values; usually only a few
   are populated. **Known quirk:** the benched status is often the *misspelled* `NOT_DELIVERYING`
   (the correctly-spelled `NOT_DELIVERING` returns 0). Map **both** spellings to "benched," and
   drive off the API's echoed `available_statuses` rather than your own enum. `REVIEWING` may be
   empty; `LEARNING` may be populated — confirm per client.
2. **Rate scale.** `view_rate_2s/6s`, `click_rate`, `conversion_rate` may come back as **percents
   (0–100)** or **ratios (0–1)**. Check one row (is `click_rate` ~1.2 or ~0.012?) and normalize:
   treat a value in (0,1] as a ratio and ×100.
3. **`gross_revenue` cap.** Some (demo) shops cap `gross_revenue`, which corrupts ROI — there, rank
   on `cost_per_order` instead. On uncapped production shops, revenue/ROI are trustworthy.
4. **Budget period.** The `budget` field has **no period label**. It is a **daily** cap (confirm:
   if any campaign's *weekly* spend exceeds its `budget`, or a long-running campaign has spent many
   multiples of it, it can't be weekly/lifetime → daily). Round high values (e.g. $100k) are
   effectively-uncapped ceilings. **Never compute `weeklySpend ÷ budget` utilization** — it's
   apples-to-oranges and falsely flags campaigns as "budget-capped."

## Step 2 — the Cruva endpoints

Base `https://api.cruva.com/v1`. Every call: headers `x-api-key: <client key>`,
`x-shop-id: <cruva shop id>`, `Content-Type: application/json`.

**`POST /ads/campaigns`** — the trend backbone. **Windowed → real WoW.**
```json
{ "date_range": {"from":"YYYY-MM-DD","to":"YYYY-MM-DD"}, "page":1, "page_size":100,
  "sort_by":"ad_spend", "sort_direction":"DESC" }
```
Returns `data.totals {ad_spend, ad_revenue, ad_roi, prev:{...}}` — `prev` is the immediately
preceding equal-length window (**this is your trustworthy WoW source**). Each `data.campaigns[]`
row: `campaign_id, campaign_name, operation_status (ENABLE/DISABLE), budget, roas_target,
schedule_start/end_time, item_group_ids, ad_spend, ad_revenue, ad_roi, orders, cost_per_order`.
**`prev` lives only on `totals`, not on campaign rows** — per-campaign WoW = pull both windows and
join by `campaign_id`.

**`POST /ads/creatives`** — the creative layer. **Cumulative / LIFETIME**, not windowed.
```json
{ "page":1, "page_size":1000, "sort_by":"ad_spend", "sort_direction":"DESC",
  "statuses":["DELIVERING"] }
```
Row: `video_id, product_id, status, date_posted, ad_spend, gross_revenue, roi, cpa,
cost_per_order, orders, impressions, clicks, click_rate, ad_click_rate, conversion_rate,
view_rate_2s, view_rate_6s, view_count, handle, title, video_link`. Response echoes
`available_statuses`. `sort_by`: ad_spend | gross_revenue | roi | cpa | orders | cost_per_order |
impressions | clicks | conversion_rate | view_rate_2s | view_rate_6s | view_count | date_posted.
Pagination **works** here (page_size ≤ 1000). `date_range` on this endpoint filters `date_posted`,
**not** a performance window — pass it only for a "new creatives posted this week" count; omit it
for the roster.

## Step 3 — anchor the window

Use the **last complete Sun–Sat** week; prior week is the one before (the campaign `prev` returns it
automatically). Never hardcode the year. On a Saturday, that week isn't complete — use the prior one.

## Step 4 — compute

- **Profitability (§1 hero):** ROAS = `totals.ad_roi`; CPA = `totals.ad_spend ÷ Σ orders`
  (sum campaign `orders`); spend/revenue from `totals`. All WoW via `totals.prev` (+ summed prior orders).
- **Pacing (§1):** per spending campaign, **target attainment = `ad_roi ÷ roas_target`**. ~100% means
  the target is throttling spend; campaigns sit far under their (daily) budgets, so the target — not
  budget — is the lever. Show budget as a daily ceiling for context only.
- **Efficiency (§2):** blend over the top ~50 delivering creatives by spend, **raw-summed** (not an
  average of rates): CTR = `Σclicks ÷ Σimpressions`, CPM = `Σspend ÷ Σimpressions × 1000`,
  CVR = `Σorders ÷ Σclicks`, CPC = `Σspend ÷ Σclicks`. **AOV = revenue ÷ orders is WEEKLY** (from
  campaigns) — the one efficiency metric available weekly. Label CTR/CPM/CVR as **lifetime**.
- **Creative matrix (§3):** classify each delivering creative on **cost-per-order (CPO)**, not
  ROAS — CPO is robust even where a shop caps creative-level `gross_revenue` (a real, observed quirk),
  and it's meaningful everywhere. Every verdict is guarded by a **min-orders floor** so a thin-data
  creative is held, never confidently scaled or cut. The engine's config keys (defaults in the
  engine's `config.example.json`, per-client overrides via the `calibration` block in
  `clients/<client>/configs/gmv-max-weekly-audit.json`):
  `SCALE` = `cost_per_order ≤ goodCpo` and `spend ≤ scaleSpendCeil` (efficient + underfed) ·
  `REPLACE` = `spend ≥ highSpend` and CPO ≥ `badCpo`/missing (money pit) · `MAINTAIN` = acceptable
  CPO or `orders < minOrders` (thin data) · `CUT` = `spend < underfedSpendFloor`, or enough orders
  with bad CPO + low spend. Per-creative weak link = worst of CTR (< `lowCtr`%), CPM (> `highCpm`),
  CVR (< `lowCvr`%). Re-probe and re-tune these per shop against its AOV and CPO distribution.

## Step 5 — assemble the report

- Hero scorecard: ROAS, CPA, spend, revenue — each with a WoW delta (green = good; for CPA/CPM,
  down is good).
- **Verdict line:** if spend fell ≥10% WoW while ROAS rose and CPA fell → "efficiency held, volume
  pulled back" (the target defended itself; not creative fatigue). If AOV also fell, add a caveat —
  cheaper CPA is partly smaller baskets, not only better buying.
- §1 pacing table, §2 efficiency tiles + per-creative table (mark lifetime KPIs), §3 matrix +
  table with SCALE rows surfaced first, §4 lever-tagged action queue.
- Output offline-safe HTML (inline CSS, no external fonts/CDN) to
  `clients/<client>/deliverables/gmv-max-weekly-audit-<sat>.html`, plus an `.artifact.html`
  fragment (no `<!doctype>/<html>/<head>/<body>` wrapper) ready to publish as a hosted Artifact. The
  report carries the **client's own identity** — their logo from `brand_assets`, their accent from
  `brand-tokens.json`. There is no vendor or product chrome on the report: no co-brand bar, no
  agency footer byline, no lead-magnet CTA. This deliverable goes to the client.

## Step 6 — weekly cadence & the warehouse

Creative metrics are lifetime and the endpoint has no history, so **per-creative weekly deltas
(fatigue slope) and weekly CTR/CPM/CVR trends require your own store.** Add a nightly snapshot
script that pages the in-play roster (DELIVERING + benched + LEARNING) into `bun:sqlite` keyed by
`snapshot_date`, and cron it. Until it has ~7 nights, hold fatigue/weekly-trend verdicts as
"pending warehouse" and label CTR/CPM/CVR as lifetime. AOV, ROAS, CPA, and pacing are all live
from day one.

## Data-basis rules (do not get these wrong)

- **Campaign metrics are windowed → real WoW. Creative metrics are lifetime.** Never compare a
  creative's lifetime `ad_spend` to a campaign's weekly spend, and never present a lifetime creative
  KPI next to a weekly account KPI without labeling it.
- **Two "CVR"s trap:** the API's `conversion_rate` ≈ `orders ÷ clicks` (click-to-order), not
  orders/impressions. If you also blend your own CVR, use the same definition so the panel and the
  per-creative column agree; note the blended value is volume-weighted (it sits below the per-row
  median because high-volume creatives run leaner).
- **No fabrication.** Every number comes from a Cruva call. If a metric isn't available weekly
  (CTR/CPM/CVR), say so and mark it lifetime — don't imply a WoW trend you can't compute.
- Rate limit ~3 req/s, 50k/day. No webhooks — everything is cron-polled.

## Presentation (house format — canonical)

The rendered report matches the fatigue-audit canon proven on
the frozen golden at `tests/golden/alpine-usa.html`, on a skin from
[`reference/design-system.md`](../../reference/design-system.md) — Skin B (neo-brutalist) by
default, recolored to the client's accent via `resolveSkin()`. The chrome is the **client's**:

1. **Hero** — eyebrow `GMV Max · Creative Intelligence`, H1, dek naming the window + the
   windowed-vs-lifetime basis, metaline; then the **4-tile KPI scorecard** (ROAS · CPA · Ad spend ·
   Ad revenue) with WoW `▲/▼` deltas and notes.
2. **§1 Profitability & pacing** — campaign table (windowed, WoW from `totals.prev`).
3. **§2 Engagement efficiency** — tiles with **basis tags** (`WEEKLY` vs `LIFE`) on every metric.
4. **§3 Creative health — scale · hold · replace** — the matrix, SCALE rows first, verdict chips.
5. **§4 This week's moves** — ranked action cards, each lever-tagged (`SCALE/REPLACE/FIX/TARGET/PACE`).
6. **Footer** — the client's footer mark, the report name, and the windowed-vs-lifetime basis line.

Deviating from this structure or skin is a presentation sync-drift bug even when the numbers are right.

## Posture

Read-only by default. The only future ACTION surface is spark-code renewal DMs — gate behind
explicit human confirmation, never default-on.

## Before you finish — run the gate

```bash
bun run check    # from the repo root
```

`bun run check` is the presentation canon, the runtime rule (Bun only), the golden renders, and every
engine's types and tests. A report that follows this skill's data logic but not the house format is
the same class of bug as a wrong formula, and this is the command that catches it. If it reports a
golden diff you made on purpose, `bun run sync-golden` and commit the new golden with your change.
