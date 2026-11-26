---
name: forecast
description: Build a brand's client-facing affiliate P&L forecast (monthly P&L anchored on what is already booked, a run-rate projection with the measured GMV Max response, scale-matched peer growth comps, last year's seasonal comp, the creator cohort, worst/base/best scenarios with derived rates the account team can override, and a growth-by-cost sensitivity grid) from a read-only Cruva pull, rendered through the house report kit. Invoke as /forecast <client> whenever someone asks for a forecast, a Q4 projection, a P&L outlook or scenario planning for a TikTok Shop affiliate program.
---

# Affiliate P&L forecast (/forecast)

One HTML report per run: the monthly P&L for the last settled months plus the forecast months, where
each GMV dollar goes, the current-month waterfall, worst / base / best scenario cards with a
GMV-by-month table, the GMV Max paid layer with its measured spend response, and a sensitivity grid of
forward contribution by growth rate and product cost. Every number traces to the pull, the committed
peer capture, a rate or index the account team set, or a labelled placeholder.

## Freshness (rules: [`../../reference/FRESHNESS.md`](../../reference/FRESHNESS.md))

- Vendor: cruva. Depends on `reference/cruva/cruva-api-notes.md` (`/shop/stats` needs `stats[]`;
  `/affiliate/videos/list` takes `filters.date_range` with an exclusive `to`, pages by `page_number`
  with `data.results` + `has_more`, and counts with `just_count`; `/ads/campaigns` takes a nested
  `date_range`). Shapes last probed live 2026-09-28; the video list form 2026-11-26.
- Step 0: check those stamps. Stale per FRESHNESS.md §2 → run `/cruva-probe <client>` first.
- The engine never coalesces a missing stat to 0: a missing key is a `drift` error and the run stops.
- Peers come from the MCP marketplace brand search, whose `gmv` follows `date_from`/`date_to`. Every
  window's rows, the brand's own row included, come from one export of that window.

## Dependencies

| Dependency | Required | When absent |
|---|---|---|
| Bun ≥ 1.1 | yes | `./scripts/setup.sh` detects it and offers the bun.sh installer |
| `CRUVA_API_KEY` (or `<CLIENT>_CRUVA_API_KEY`) in `.env` | for `pull`/`run` | exits 1 naming the variable; `render` from a saved pull still works |
| `clients/<client>/configs/forecast.json` | yes | exits 1; start from `engine/configs/forecast.example.json` |
| Report kit (`lib/report-kit/` in a client repo, or `--kit` / `REPORT_KIT_DIR`) | yes | exits 1 naming the flags |
| Peer capture (`peers.capture`, built by `capture-peers.ts` from MCP exports) | optional | no growth comps; the best case holds the run rate unless the config sets its rate; recorded as degraded. A named capture that is missing stops the render |
| `/ads/campaigns` access | optional | section 8 loses its campaign table; recorded as degraded |
| `clients/<client>/brand/brand-tokens.json`, logo | optional | house accent and the brand name in text; recorded as degraded |

No default shop ids, paths or rates live in the engine.

## Steps

1. **Config.** Copy `engine/configs/forecast.example.json` to `clients/<client>/configs/forecast.json`.
   - Set `cruva_shop_id` from the roster, `brand` and `client`. Keep `pull.historyMonths` at 24 so
     last year's same months, and the months before them, are in the pull.
   - Mark every cost input the client has not confirmed `"placeholder": true`: product cost, shipping, returns.
     Once GMV Max spend sits in the P&L the bottom line is very sensitive to them.
   - Leave `projection.cases.*.growth` at `null`. The model derives each rate (see Method). Set a
     number only when the account team decides to override that case; the page then says the rate
     was set by the team and shows the model's rate beside it.
   - Optional: `projection.seasonality` (one index per forecast month, `null` entries fall back to
     last year's comp) and `projection.gmvMaxPlan` (total GMV Max spend per forecast month, `null`
     entries hold the trailing pace).
2. **Peer capture (agent, in-session; skip if the client has no Cruva MCP connector).**
   1. `get_current_date`, then pick the windows: each full calendar month in the last six, plus the
      current month to yesterday and the same days of the prior month (e.g. Nov 1–25 and Oct 1–25).
      The marketplace refused a `date_from` more than 180 days back when tried on 2026-11-26, so peer
      comps cover recent months only; the seasonal comp comes from the shop's own history.
   2. For each window: `search_marketplace_brands {category: "<the brand's category>", sort: "gmv",
      date_from, date_to, as_csv: true, limit: 2000}`. Save each CSV verbatim as
      `clients/<client>/data/forecast-peers/<from>_<to>.csv` (gitignored). Check the brand's own row is
      in every file; if not, raise `limit` or fix the category.
   3. Build the capture and point `peers.capture` at it:
      ```bash
      bun skills/forecast/engine/capture-peers.ts --dir clients/<client>/data/forecast-peers \
        --self-brand-id <TikTok shop code> --category "<category>" \
        --out clients/<client>/configs/forecast-peers.json
      ```
      It keeps only brands within `--band`x (default 2) of the brand's GMV in at least one window,
      so the file stays small, and it commits so a re-render months later uses the same peers.
3. **Pull and render** from the repo root, so Bun loads `.env`:
   ```bash
   D=clients/<client>/deliverables/forecast-$(date +%F)
   bun skills/forecast/engine/build-forecast.ts run --config clients/<client>/configs/forecast.json \
     --out $D/<client>-affiliate-forecast.html \
     [--brand clients/<client>/brand/brand-tokens.json] [--logo clients/<client>/brand/logo.png]
   ```
   `run` = `pull` (read-only REST, writes `forecast.inputs.json`) then `render` (offline, writes the
   HTML, `forecast-data.json` and `forecast.run.json`). To change rates, the spend plan or the peer
   capture without re-pulling: `render --config … --inputs $D/forecast.inputs.json --out …`. A changed
   `trailingDays` needs a new pull; `render` refuses the saved one.
   From the library, pass `--kit ~/projects/clankers-report-kit` (no kit is vendored there).
4. **Check before sending:**
   - The console prints each case's monthly rate and path. The current month must be at least what
     is already booked, and all three cases must share it.
   - Read the assumptions table: run rate window, GMV Max response (R², months), seasonality source,
     and the basis of each case's rate.
   - Confirm the grid cell marked B equals the base card (also tested).
   - Read `forecast.run.json` `degraded`.
   - Placeholders are listed in the assumptions table; say so when you send.

## Running it from Claude chat

[`claude-chat.md`](claude-chat.md) is a self-contained version for a Claude chat session with the
Cruva connector and no repo: the same method, restated for hand computation over MCP reads, with
a markdown output in the same section order. It is a working forecast for the account team; the
client page still comes from step 3. Keep it in step with the Method below when the engine changes.

## Method (what the engine computes)

All projection logic is in `engine/lib/forecast/model.ts`; `adapt-kit.ts` feeds it from the pull.

- **The current month starts from what is booked.** Projection = month-to-date GMV + the remaining
  days × the trailing daily rate (`trailingDays`, default 14) × the month's seasonal index. It can
  never come in under the booked figure.
- **Forward months run off the daily rate.** Base = trailing daily rate × days × seasonal index, plus
  the GMV Max effect of any planned spend change, moved by the case's monthly rate compounded from the
  first forward month.
- **GMV Max response.** `GMV/day = organic + k × spend/day`, fitted over the last `fitMonths`
  (default 6) settled months. Used only with at least 4 months and R² ≥ 0.3; `k` is capped at the
  median attributed ROAS; above the highest spend month measured the response is halved. Spend holds
  at the trailing pace unless `gmvMaxPlan` changes it, so with no plan the fit only explains.
- **Seasonality.** In order: the config's `seasonality` value for that month; else last year's
  same-period index (last year's daily GMV in that period ÷ last year's version of the trailing
  window), used only if last year's month was at least 6 months after launch (`RAMP_MONTHS`), since a
  launch-ramp month measures growth, not season; else 1. Section 2 shows every index and why it was
  or wasn't used.
- **Peer growth comps.** For each pair of consecutive windows in the capture, the panel is the category
  brands within `peers.band`x of the brand's GMV **in the earlier window** with at least
  `peers.minVideos` videos. Choosing on the later window would favour brands that grew into range.
  A panel brand missing from the later export is counted at that export's lowest GMV (the capture's
  `floors`), an upper bound on its change; dropping it would keep only the brands that held up. The
  month-to-date comp uses the newest partial window against the same days of the month before.
- **Scenario rates, derived unless set.** Worst = the lower quartile of the shop's own month-over-month
  changes (never above 0). Base = hold the run rate (0). Best = the latest peer panel's median change
  (never below 0). Derived rates are clamped to ±25% a month. A number in `cases.<case>.growth`
  replaces that case's rate as given and is labelled as set by the account team. The cases must still
  run worst ≤ base ≤ best after the overrides, or the render stops and says which to set.
- **Last year's windows** feed only the seasonal comp. If they cannot be read (a new shop), the
  forecast runs with an index of 1 and `forecast.run.json` lists it under `degraded`.
- **P&L identity.** This is the kit page's `pnl()`. Returns, referral, product cost and shipping run
  on total GMV. Sampling is samples per month × unit product cost. Commission runs only on the
  affiliate slice, split from total GMV at the measured affiliate share. GMV Max spend sits *below*
  contribution, because its attributed revenue overlaps shop GMV; contribution after it is signed.
- **Cohort** (`lib/forecast/cohort.ts`) comes from the full affiliate video roster, read month by
  month, each range counted first and split until it is at most 2,000 posts; a range that returns
  less than 99.5% of its count is split and read again, and a single day that still cannot be read
  whole stops the pull: posting creators,
  retention, new creators, top-50 kept. It is evidence. "(implied)" rows restate the base case as
  creators at the last full month's GMV per creator.
- **Sensitivity** moves every forward month off the base path at one monthly rate, across the
  product-cost columns. The booked part of the current month does not move, and the base cell equals
  the base card.

Why: the earlier engine compounded from a partial month scaled to a full month, at rates typed by
hand, and held GMV Max outside GMV. That overstated or understated the current month depending on
where the window ended, ignored the spend driving the GMV, and had no external yardstick for growth.

## Presentation (house format — canonical)

This skill renders only through the report kit's `forecast` page (`bun kit shape forecast`), never
through hand-written HTML. It has 9 numbered sections:

1. creator retention and efficiency
2. competitor comps: growth against scale-matched peers, same period last year, funnel matrix
3. revenue trend of settled months (with GMV Max spend), assumptions and the why of each case
4. monthly P&L (base case): booked to date, GMV Max spend, contribution after it
5. where each GMV dollar goes
6. current-month waterfall, before and after GMV Max
7. scenario bottom line (cards plus total GMV by month)
8. paid layer: GMV Max, with the measured response and the next $1,000 of spend at the current
   month's planned pace (half the response above the highest month measured)
9. sensitivity: growth rate × product cost

Eyebrow: `TikTok Shop · Affiliate Program Forecast`. The brand accent may recolour; the chassis
stays house. Prose from the config must be free of vendor and tool names. Numbers in prose are
generated by the engine, except in the qualitative `narrative` fields you write.

## Outputs

`clients/<client>/deliverables/forecast-<date>/`:
- `<client>-affiliate-forecast.html`
- `forecast-data.json`: the page data
- `forecast.inputs.json`: the raw pull (months, run-rate and last-year windows, roster, GMV Max)
- `forecast.run.json`: config, peer capture path, window, commit, degraded

All of these are gitignored. The config and `forecast-peers.json` commit.

## Operating constraints

- No fabrication. A cost input the client did not confirm is a labelled placeholder. A peer not in a
  saved export is not in the capture. An overridden rate is labelled as such.
- Marketplace GMV is a different basis from the shop's own GMV, so comps compare changes, never levels.
- Scenarios are ranges, not promises; the footer says so.
- Tests: `cd skills/forecast/engine && bun test` (set `REPORT_KIT_DIR` to run the card = grid check).
  They cover the model (fit, cap, ramp gate, panel selection, rate clamps), the window plan, the
  adapter (booked anchor, overrides, legacy keys, no capture, spend plan, seasonality precedence), pull
  failure paths and the golden. Regenerate the fixtures with `bun tests/make-fixture.ts` and the golden
  with `UPDATE_GOLDEN=1 bun test`.

## Posture

Read-only. `pull` issues POST reads against `/shop/stats`, `/affiliate/videos/list` and
`/ads/campaigns` only; the peer step makes read-only marketplace searches. There are no DMs, no sample
actions, no ad changes and no mutations. `capture-peers.ts` and `render` are offline.
