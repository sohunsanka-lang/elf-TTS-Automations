---
name: forecast
description: Build a brand's client-facing affiliate P&L forecast (monthly P&L, creator cohort, peer matrix, worst/base/best scenarios, GMV Max paid layer and a growth-by-cost sensitivity grid) from a read-only Cruva pull and user-set monthly growth rates, rendered through the house report kit. Invoke as /forecast <client> whenever someone asks for a forecast, a Q4 projection, a P&L outlook or scenario planning for a TikTok Shop affiliate program.
---

# Affiliate P&L forecast (/forecast)

One HTML report per run: the monthly P&L for the baseline month plus the forecast months, where
each GMV dollar goes, the next-month waterfall, worst / base / best scenario cards with a GMV-by-month
table, the GMV Max paid layer, and a sensitivity grid of forward contribution by growth rate and
product cost. Every number traces to the pull, to a rate the account team set, or to a labelled
placeholder.

## Freshness (rules: [`../../reference/FRESHNESS.md`](../../reference/FRESHNESS.md))

- Vendor: cruva. Depends on `reference/cruva/cruva-api-notes.md` (`/shop/stats` needs `stats[]`;
  `/affiliate/videos/list` takes its window under `filters.date_range` and is read by time slice,
  a flat `date_from`/`date_to` is ignored (probed 2026-12-01); `/ads/campaigns` takes a nested
  `date_range`). Other shapes last probed live 2026-09-28.
- Step 0: check those stamps. Stale per FRESHNESS.md §2 → run `/cruva-probe <client>` first.
- The engine never coalesces a missing stat to 0: a missing key is a `drift` error and the run stops.
- Peers come from the marketplace brand search, whose `gmv` is windowed (30 days by default), so
  every peer row and the brand's own row must come from the same call and window.

## Data basis

- **Read on every run:** the videos posted in the configured history span, the shop stats and the GMV Max campaigns for the same span. Nothing is carried over between runs.
- **Lookback:** the full history span each time. The forecast is built on demand, and GMV on older videos still moves, so each build starts from current numbers.
- **Cost of a full read:** about one request per 100 videos in the span, plus the counts that cut it into slices of at most 1,000 rows.

## Dependencies

| Dependency | Required | When absent |
|---|---|---|
| Bun ≥ 1.1 | yes | `./scripts/setup.sh` detects it and offers the bun.sh installer |
| `CRUVA_API_KEY` (or `<CLIENT>_CRUVA_API_KEY`) in `.env` | for `pull`/`run` | exits 1 naming the variable; `render` from a saved pull still works |
| `clients/<client>/configs/forecast.json` | yes | exits 1; start from `engine/configs/forecast.example.json` |
| Report kit (`lib/report-kit/` in a client repo, or `--kit` / `REPORT_KIT_DIR`) | yes | exits 1 naming the flags |
| `/ads/campaigns` access | optional | section 8 is omitted; `forecast.run.json` lists it under `degraded` |
| `clients/<client>/brand/brand-tokens.json`, logo | optional | house accent and the brand name in text; recorded as degraded |
| Peer rows (marketplace brand search, MCP) | yes, in the config | the page shows only the rows given; never invent a peer |

No default shop ids, paths or rates live in the engine.

## Steps

1. **Config.** Copy `engine/configs/forecast.example.json` to `clients/<client>/configs/forecast.json`.
   - Set `cruva_shop_id` from the roster, `brand` and `client`.
   - Mark every cost input the client has not confirmed `"placeholder": true`: product cost, shipping, returns.
   - Fill `comps.rows` from the marketplace brand search, using peers closest to the brand's own
     marketplace GMV and not the category leaders. Aim for less than a 10x spread, and state the
     window in `comps.basis`.
2. **Growth rates, set with the account team.** Each of `projection.cases.worst|base|best` needs an
   `affiliateGrowth` monthly rate (e.g. `0.1` = +10% a month), or one rate per month as an array.
   `nonAffiliateGrowth` is optional and defaults to the affiliate rate. A flat case is written as
   `0`. A missing rate is refused, never defaulted. `seasonality` is optional (one level index per month) and is
   never inferred from last year when last year was a launch or a posting push.
   `sensitivity.growth` and `sensitivity.cogs` set the grid axes; the scenario rates are added to the
   rows automatically.
3. **Pull and render** from the repo root, so Bun loads `.env`:
   ```bash
   D=clients/<client>/deliverables/forecast-$(date +%F)
   bun skills/forecast/engine/build-forecast.ts run --config clients/<client>/configs/forecast.json \
     --out $D/<client>-affiliate-forecast.html \
     [--brand clients/<client>/brand/brand-tokens.json] [--logo clients/<client>/brand/logo.png]
   ```
   `run` = `pull` (read-only REST, writes `forecast.inputs.json`) then `render` (offline, writes the
   HTML, `forecast-data.json` and `forecast.run.json`). To change rates without re-pulling:
   `render --config … --inputs $D/forecast.inputs.json --out …`.
   From the library, pass `--kit ~/projects/clankers-report-kit` (no kit is vendored there).
4. **Check before sending:**
   - The console prints each case month by month. Confirm the base case moves the way the rates say
     it should.
   - Confirm the three cases split from the first forecast month.
   - Confirm the grid cell marked B equals the base card.
   - Read `forecast.run.json` `degraded`.
   - Placeholders are listed in the assumptions table; say so when you send.

## Method (what the engine computes)

- **Baseline** is the last month of the pull. A partial month is scaled to a full month (days in
  month ÷ days covered) and labelled "(run-rate)".
- **Projection** (`lib/forecast/project.ts`). Affiliate and non-affiliate GMV each compound from the
  baseline at their case's monthly rate, times an optional seasonal level. Commission is affiliate
  GMV × the measured commission rate. Nothing is held constant unless the rate is 0.
- **P&L identity.** This is the kit page's `pnl()`. Returns, referral, product cost and shipping run
  on total GMV. Sampling is samples per month × unit product cost. Commission runs only on the
  affiliate slice. GMV Max spend sits *below* contribution, because its attributed revenue overlaps
  shop GMV; it is held at the baseline month's pace.
- **Cohort** (`lib/forecast/cohort.ts`) comes from the full affiliate video roster: posting creators,
  retention, new creators, top-50 kept. It is the evidence for the rates you set. It does not drive
  them. "(implied)" rows restate the base case as creators at the baseline GMV per creator.
- **Sensitivity** re-runs the same compounding at one rate for every line, across the product-cost
  columns, so the base cell reproduces the base card.

Why rates are user-set: the first real run froze every driver at the last month and the base case
plateaued. The fixed point of a retention × new-creator model with constant seeding is a flat line.
Growth is a judgement the account team owns. The sensitivity grid is where the judgement is tested.

## Presentation (house format — canonical)

This skill renders only through the report kit's `forecast` page (`bun kit shape forecast`), never
through hand-written HTML. It has 9 numbered sections:

1. creator retention and efficiency
2. competitor funnel matrix
3. revenue trend, assumptions and the why of each case
4. monthly P&L (base case), with GMV Max spend and contribution after it
5. where each GMV dollar goes
6. next-month waterfall
7. scenario bottom line (cards plus total GMV by month)
8. paid layer: GMV Max
9. sensitivity: growth rate × product cost

Eyebrow: `TikTok Shop · Affiliate Program Forecast`. The brand accent may recolour; the chassis
stays house. Prose from the config must be free of vendor and tool names. Numbers in prose are
generated by the engine, except in the qualitative `narrative` fields you write.

## Outputs

`clients/<client>/deliverables/forecast-<date>/`:
- `<client>-affiliate-forecast.html`
- `forecast-data.json`: the page data
- `forecast.inputs.json`: the raw pull
- `forecast.run.json`: config, window, commit, degraded

All of these are gitignored. Only the config commits.

## Operating constraints

- No fabrication. A rate the team did not set is not in the config. A cost input the client did not
  confirm is a labelled placeholder. A peer not returned by the search is not in the matrix.
- Scenarios are ranges, not promises; the footer says so.
- Tests: `cd skills/forecast/engine && bun test`. They cover projection (rising, flat only at 0,
  refusal on a missing rate, divergence from month one), pull failure paths (auth, drift, empty,
  network, paging), the adapter golden, and the card = grid check when a kit is reachable.
  Regenerate the fixture with `bun tests/make-fixture.ts` and the golden with `UPDATE_GOLDEN=1 bun test`.

## Posture

Read-only. `pull` issues POST reads against `/shop/stats`, `/affiliate/videos/list` and
`/ads/campaigns` only. There are no DMs, no sample actions and no mutations. `render` is offline.
