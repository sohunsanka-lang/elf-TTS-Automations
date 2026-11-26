# RUBRIC: where each skill came from, and what changed here

A skill re-synced from its source loses the local changes listed below unless they are re-applied.
Sources: `AP-TTS-Automations` at `57be8c2` (2026-09-09) and the `Automations-for-Customers` library
at `7ae4f32` (2026-09-24).

## Provenance

| Skill | Source | Local changes |
|---|---|---|
| `affiliate-health-score` | AP `57be8c2` | Golden re-frozen on an Alpine USA capture; the sale-rate N/A note no longer names the vendor or uses an em-dash |
| `gmv-max-weekly-audit` | AP `57be8c2` (carries AP's rate-limit patch) | Golden re-frozen on a real Alpine USA capture; the synthetic example-shop fixture retired |
| `creative-brief` | AP `57be8c2` | None to the engine. Golden stays the generated example-brand fixture |
| `competitor-gap-analysis` | AP `57be8c2` (SKILL.md + template) | **REST engine built here** (was MCP-driven): `engine/` writes `gap-data.json`, all prose rule-derived; template caveats and dates tokenised; synthetic fixture retired for an Alpine USA capture |
| `weekly-exec-report` | library `2fc1490` | `routine/compute.py` dropped (Bun-only repo); REST engine is the path; Naturium config in brand tokens |
| `angle-analyzer` | library branch `angle-analyzer` `fb632d0` (PR #10) | None; Naturium config, themes drafted from the brand guide `[VERIFY]` |
| `brand-discord-build`, `community-sync`, `content-feedback`, `trend-brief`, `contest-launch`, `applicant-review` | library `2fc1490` | `brand-discord-build/SKILL.md:105` reworded so the runtime gate does not read a Python mention as an invocation |
| `sample-approval` | library `2fc1490` | None; Naturium config ships `apply: false`, threshold and cooldown `[VERIFY]` |
| `dark-horse-outreach` | library `7ae4f32`: `competitor-scout` engine + `outreach` copy | **Composed here.** Scout pipeline kept, its off-canon HTML replaced by a house-chassis poach list; DM drafts per tier, keyless merge path |
| `cruva-probe`, `research` | AP `57be8c2` | None |
| `anti-ai-design` | **Written here** 2026-11-20 from Charles Liu's TikTok "20 AI Design Slop Indicators" (2026-11-03), shared by Alexandra Tanner | Lint engine and Naturium rulings are local; source notes in `skills/anti-ai-design/reference/source-video.md` |

## How each skill works

### /competitor-gap-analysis
`/intelligence/brands/search` by name, then the configured category page for both 30-day windows;
six weekly `/shop/stats` windows for the trajectory; `/shop/products` for catalogue concentration;
`/affiliate/samples/funnel` for activation. The four levers (creators, videos per creator, GMV per
video, GMV) are scored against the median of a peer cohort selected within 10x of the brand's GMV,
filled out from the nearest sellers when too few qualify. Alpine USA is not in marketplace search,
so its row comes from its own shop stats (windowed creators vs the peers' cumulative ones, flagged
"basis differs").

### /affiliate-health-score
Five pillars from `/shop/stats` over four windows, `/timeseries/{affiliates,videos}`,
`/ads/campaigns`, `/shop/sps`. Each pillar is scored against the shop's own trailing baseline plus a
trend, then collapsed into one band.

### /gmv-max-weekly-audit
`/ads/campaigns` (nested `date_range`) and `/ads/creatives` (flat dates) for this week and last.
Every creative sorted into scale / maintain / replace / cut on ROAS, spend, CTR and fatigue.

### /weekly-exec-report
See `skills/weekly-exec-report/SKILL.md`; REST engine `engine/weekly-exec-report.ts`.

### /sample-approval
See `skills/sample-approval/SKILL.md`. Dry run lists what the rules would approve; `apply: true` approves.

### /creative-brief
`/shop/products` + `/timeseries/videos` for the SKU's top videos, mp4 download (yt-dlp fallback),
optional Gemini visual pass, then a merge into `brief-data.json` (Anthropic, or keyless in session)
rendered by `scripts/render-brief.ts`.

### /dark-horse-outreach
`/intelligence/products/search` to resolve each competitor's product, then
`/intelligence/products/creators/list` for the last two complete weeks. A dark horse had at least
$50 in week 1, then at least $500 and 50% growth in week 2, with week 2 under $10,000 (above that
the creator is established). Library defaults; override in the config's `thresholds`. Tiered by followers: micro under 10k, mid 10k-100k, big 100k+. DM drafts: 2-3
per non-empty tier, 450 characters max, `{{handle}}` token.

### /forecast
`/shop/stats` monthly (24 months, `stats[]` required, a missing stat stops the run), plus the
trailing 14 days and last year's matching windows (`total_gmv`, `ad_spend`); `/affiliate/videos/list`
for the creator roster (through `filters.date_range`, each range counted first and split to at
most 2,000 posts; the flat date form is ignored, measured 2026-11-26); `/ads/campaigns` for GMV Max. The model is `engine/lib/forecast/model.ts`.
The current month is booked GMV plus the remaining days at the trailing daily rate; later months
run off the same rate (the earlier engine scaled a partial month to a full one, so the current month
moved with where the window ended). GMV Max: an OLS fit of GMV/day on spend/day over 6 settled
months (used with at least 4 months and R² 0.3, capped at attributed ROAS, halved above the highest
spend measured); spend holds at the trailing pace unless `gmvMaxPlan` changes it. Seasonality: the
config's index, else last year's same-period index once last year's month was 6+ months after
launch, else 1. Peer growth comps come from a committed capture of marketplace exports
(`capture-peers.ts`), with each panel chosen on the earlier window; a panel brand missing from the
later export counts at that export's floor rather than being dropped. Scenario rates are derived
(worst = own lower-quartile month, base = 0, best = latest peer median, clamped to ±25%) unless the
config sets one, which the page labels; overrides must keep worst ≤ base ≤ best. Last year's
windows are non-fatal: without them the index is 1 and the run lists it under `degraded`. P&L: per-order costs on total GMV, commission on the
affiliate slice, GMV Max spend below contribution. Section 9 moves the base path at one rate across
product cost; the base cell equals the base card (tested).

### /anti-ai-design
`engine/lib/lint.ts` parses one HTML file into CSS (style blocks and inline styles, embedded data
URIs and `@font-face` blocks dropped) and visible text (scripts, styles and SVG dropped), then runs one
check per indicator. Hard tells fail (Instrument Serif, negative letter-spacing, code breadcrumbs,
dithering, character art, CSS gradients, short titles ending in a period, em-dashes, "X, not Y"
headlines); counts over the config's budgets come back for review; rows 5, 8, 9, 10 and 16 are judged
on the render. Fonts and hexes are checked against the client config plus `lib/house-skin/tokens.json`.
Calibrated on the five house goldens on 2026-11-20 (date ranges, percentage ranges and `<code>` paths
are not flagged as tells).

## Fixtures and goldens

| Skill | Fixture | Kind |
|---|---|---|
| gap analysis | `tests/fixtures/alpine-usa.raw.json` -> `alpine-usa.gap-data.json` | captured 2026-09-24 |
| health score | `tests/fixtures/alpine-usa.json` | captured 2026-09-24 |
| GMV Max | `tests/fixtures/alpine-usa.json` | captured 2026-09-24 |
| dark horse | `tests/fixtures/alpine-usa.json` (window ending 2026-09-19) | captured 2026-09-24 |
| creative brief | `tests/fixtures/example-brand/brief-data.json` | generated by `scripts/make-example-fixtures.ts` |

Captured fixtures are re-captured with `--dump-fixture`, never hand-edited. Every golden renders
offline with pinned dates, so it is byte-stable on any machine.
