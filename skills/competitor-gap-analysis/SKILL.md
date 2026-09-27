---
name: competitor-gap-analysis
description: Run a competitive gap analysis for a TikTok Shop client from Cruva REST data. The engine pulls the shop's own 30-day stats, its six-week trajectory, its listings and sample funnel, plus the marketplace page for its category; scores the four levers (recruitment, retention, conversion, sales) against the median of the nearest-sized peers; writes rule-derived prose into a flat token JSON; and scripts/render-gap-analysis.ts turns that into a self-contained HTML report. Read-only. Invoke as /competitor-gap-analysis <client> whenever asked to analyze a client's competitive gaps or benchmark it against its category.
---

# Competitive gap analysis (/competitor-gap-analysis)

Benchmark one client shop against the brands in its TikTok Shop category and name where it leaks, as an
exec-facing HTML report. Everything is pulled over Cruva REST with the root `.env` key and derived by a
vendored engine; the prose is rule-derived (no LLM), so the same capture always yields the same report.

Read-only. The engine calls read endpoints only; it sends nothing and changes nothing.

## Freshness (rules: [`../../reference/FRESHNESS.md`](../../reference/FRESHNESS.md))

- Vendor: cruva. Depends on `reference/cruva/cruva-api-reference.md` and `cruva-api-notes.md`
  (`/shop/stats`, `/shop/products`, `/affiliate/samples/funnel`, `/intelligence/brands/search`).
- Step 0: check those docs' stamps. Stale per FRESHNESS.md §2: run `bun run cruva-probe -- --shop <slug>`
  first. The probe prints "Intelligence access N/10"; below 10 means the category cohort may fail.
- The engine throws `SchemaDriftError` on an unrecognized envelope or a missing ranked field. On a throw:
  stop, probe the live shape, write the correction back to `reference/cruva/`, then re-run.
- Known drift surface: the `/intelligence/*` body must be NESTED (`{region, params:{...}}`); a flat body
  returns 200 and silently ignores the category filter. The marketplace `creator_count` is CUMULATIVE
  (the attached roster) while `gmv` and `video_count` are windowed. `/shop/products` has no GMV field and
  400s on `sort_by: "gmv"`.

## Inputs

`clients/<client>/configs/competitor-gap-analysis.json`:

| Key | Meaning |
|---|---|
| `cruva_shop_id` | the client's shop (must be on `clients/account-map.json`) |
| `target_brand_name` | the brand's marketplace name |
| `marketplace_brand_id` | optional; pins the target row when several brands match the name |
| `category` | the exact category taxonomy string; required when the brand is not listed in marketplace search |
| `region` | default `us` |
| `window_days` | default 30 |
| `trajectory_weeks` | default 6 |
| `competitors` | optional brand ids; overrides the auto cohort |
| `sample_capacity_per_month` | the client's stated monthly sample capacity, or `null` |
| `data_caveats` | strings rendered in the caveats |
| `calibration` | optional overrides of `engine/config.example.json` |

## Step 1: run the engine

From the repo root (Bun loads `.env` there):

```bash
bun skills/competitor-gap-analysis/engine/competitor-gap-analysis.ts \
  --config clients/<client>/configs/competitor-gap-analysis.json \
  --window-end <YYYY-MM-DD, a Saturday; omit for the last complete Saturday> \
  --data-out clients/<client>/deliverables/gap-analysis-<date>/gap-data.json
```

Add `--dump-fixture <raw.json>` to keep the raw pulls, and `--date YYYY-MM-DD` to set the "Prepared" date (default: today on a live run, the captured date on a replay). `--fixture <raw.json>` rebuilds the token JSON from a
capture with no key and no network (`--config` is optional there; when given, its sample capacity, caveats
and calibration override the captured settings).

What it pulls (about 13 calls, throttled under the ~3 req/s burst limit, 429s retried):

- `/shop/stats` for the current and prior windows and for each trajectory week
  (`affiliate_gmv`, `videos_posted`, `distinct_creators`, `video_views`)
- `/shop/products` (listing price and lifetime units) and `/affiliate/samples/funnel` (soft: a failure is
  recorded, the report still renders)
- `/intelligence/brands/search` for the target by name and the category page for both windows

The console prints the cohort it chose (with brand ids) and each lever's % of median. Paste the ids into
`competitors` if you want to freeze the cohort.

## What the engine decides

- **Target row.** The brand's marketplace row when it is listed. When it is not (a new or demo shop, such
  as Alpine USA), the row is built from the shop's own `/shop/stats` for the same window, and the report
  says so: its creators are the ones who posted in the window while peer creator counts are cumulative
  rosters. In that case recruitment and retention are shown with "basis differs" and are never the headline;
  conversion and sales compare on the same basis.
- **Cohort.** The same rule as `/biweekly-client-deck`: configured `competitors` win; otherwise the
  `cohort_size` brands nearest the target in window GMV within `scale_ratio`x, filled with the next-nearest
  when too few qualify (disclosed in the caveats).
- **Levers.** Recruitment = creators; Retention = videos per creator (shown as %); Conversion = GMV per
  video; Sales = GMV. Each is a % of the peer median; ahead at 100% or more, far behind under 50%.
- **Headline.** The weakest comparable lever. If every comparable lever is ahead and the measured
  sample-to-post rate is under `activation_floor`, the thesis names sample activation instead.
- **Where to start.** Four steps: actions ranked by estimated monthly $ impact, then "hold" steps for levers
  that are ahead. Catalog concentration is a step only when the top listing holds at least
  `catalog_material_share` of listing sales.
- **Catalog.** Lifetime sales = price times lifetime units (the listings feed has no windowed revenue);
  the column headers say lifetime.
- **Recruitment math.** Sized only when `sample_capacity_per_month` is set AND the funnel returned a
  measured sample-to-post rate: conservative, expected and optimistic rows at `activation_band` times that
  rate, the shop's own videos per posting creator and its own $/video. Otherwise `RECRUITMENT_MATH_ATTR` is
  ` hidden` and the section does not render; no capacity is ever assumed.
- **Caveats.** `CAVEATS` is one `<p class="note caveat">` per caveat: the data basis (roster or shop-stats
  row), any cohort supplementing, the posting-rate note, and the config's `data_caveats`.

## Step 2: review the prose (optional)

`gap-data.json` is a flat `{ "TOKEN": "value" }` map. Narrative tokens (`THESIS`, `*_GAP`, `*_TODO`,
`STEP*_TITLE`, `STEP*_DESC`, `PEER_READ`, `TRAJ_NOTE`, `CATALOG_NOTE`, `COHORT_*`, `CAVEATS`) can be hand-edited
before rendering. Keep the copy rules: number-led titles, no em-dashes, no "X, not Y" constructions, no
vendor names. Values are inserted verbatim, so escape `&`, `<` and `>` in anything you add. Never edit a
number; re-run the engine instead.

## Step 3: render

```bash
bun scripts/render-gap-analysis.ts skills/competitor-gap-analysis/tests/fixtures \
  --data clients/<client>/deliverables/gap-analysis-<date>/gap-data.json \
  --out clients/<client>/deliverables/gap-analysis-<date>/<client>-gap-analysis-<date>.html \
  [--kit clients/<client>/configs/brand-tokens.json]
```

The renderer fills [`template.html`](template.html), applies the house skin (or the client kit), and fails
on any unfilled placeholder. The first argument only sets the default kit path; pass `--kit` for a client
accent. The template's section order, chart scaffolding and embedded fonts are the house format; charts are
CSS bars and inline SVG, never canvas.

## PDF export guardrails

Set the viewport to the page width (900px) before loading; wait for `document.fonts.ready`; emulate screen
media; print one continuous page (`height = document.body.scrollHeight`, zero margins,
`printBackground: true`); then rasterize the PDF and check the chart bands top, middle and bottom. The
browser preview is not the deliverable.

## Tests and the gate

```bash
bun run --cwd skills/competitor-gap-analysis/engine typecheck
bun test --cwd skills/competitor-gap-analysis/engine
bun run check    # from the repo root
```

The tests cover the windows, derive, the copy rules on every token, the template token contract, the REST
guards, and a replay: `tests/fixtures/alpine-usa.raw.json` must regenerate `tests/fixtures/alpine-usa.gap-data.json`
byte for byte. To refresh the fixture, re-capture with `--dump-fixture` and `--window-end`, regenerate the
token JSON with `--fixture`, and commit both; never hand-edit a capture.
