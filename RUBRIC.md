# RUBRIC: where each skill came from, and what changed here

A skill re-synced from its source loses the local changes listed below unless they are re-applied.
Sources: `AP-TTS-Automations` at `57be8c2` (2026-09-09) and the `Automations-for-Customers` library
at `7ae4f32` (2026-09-24).

## Provenance

| Skill | Source | Local changes |
|---|---|---|
| `affiliate-health-score` | AP `57be8c2` | Golden re-frozen on an Alpine USA capture; the sale-rate N/A note no longer names the vendor or uses an em-dash |
| `gmv-max-weekly-audit` | AP `57be8c2` (carries AP's rate-limit patch) | Golden re-frozen on a real Alpine USA capture; the synthetic example-shop fixture retired |
| `biweekly-client-deck` | AP `57be8c2` | `--notion` path removed (strategies come from `narrative.json`, else rules); a configured category builds the cohort when the brand is not in marketplace search, with the brand's row stood up from its own shop stats plus a caveat; golden on Alpine USA |
| `creative-brief` | AP `57be8c2` | None to the engine. Golden stays the generated example-brand fixture |
| `competitor-gap-analysis` | AP `57be8c2` (SKILL.md + template) | **REST engine built here** (was MCP-driven): `engine/` writes `gap-data.json`, all prose rule-derived; template caveats and dates tokenised; synthetic fixture retired for an Alpine USA capture |
| `weekly-client-report` | library `7ae4f32` (SKILL.md + routine.md) | **REST engine built here** (was MCP-only); markdown + HTML + `.slack.md`; Slack draft-only; routine unregistered |
| `dark-horse-outreach` | library `7ae4f32`: `competitor-scout` engine + `outreach` copy | **Composed here.** Scout pipeline kept, its off-canon HTML replaced by a house-chassis poach list; DM drafts per tier, keyless merge path |
| `cruva-probe`, `research` | AP `57be8c2` | None |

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

### /biweekly-client-deck
Last two complete Sun-Sat weeks against the two before. `/shop/stats` (21 keys),
`/timeseries/{videos,affiliates}`, `/affiliate/samples/funnel`, `/ads/campaigns`,
`/intelligence/brands/{search,videos/list}`. 13 fixed pages, Skin D, copy lint (no em-dash, no
"X, not Y", no vendor name, titles of 15 words or fewer) blocks the write. Chrome prints the PDF and
`pdftoppm` verifies the page count.

### /weekly-client-report
Seven days ending the day before `--date`, against the prior seven. `/shop/stats` with its own
`percent_change`, `/affiliate/samples/funnel` (404 falls back to counting `/affiliate/samples/list`),
`/timeseries/videos` top 100 filtered to videos posted in the window (the route ignores its date
window). Up to three next moves from fixed rules, each citing its trigger. The source's averaged
stats (`gpm`, `avg_gmv_per_video`) are footnoted and never used by the rules, which compute window
figures from totals.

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
`/shop/stats` monthly (13 months, `stats[]` required, a missing stat stops the run),
`/affiliate/videos/list` for the creator roster, `/ads/campaigns` for GMV Max. The last month is the
baseline (a partial month scaled to a full one). Each of worst / base / best compounds affiliate and
non-affiliate GMV at a monthly rate the account team sets; a missing rate is refused and 0 is the
only flat line (the first real run froze its drivers and plateaued, which is why). P&L: per-order
costs on total GMV, commission on the affiliate slice, GMV Max spend below contribution. Section 9
re-runs the compounding across growth x product cost; the base cell equals the base card (tested).
Peers come from the marketplace brand search, one window for every row.

## Fixtures and goldens

| Skill | Fixture | Kind |
|---|---|---|
| gap analysis | `tests/fixtures/alpine-usa.raw.json` -> `alpine-usa.gap-data.json` | captured 2026-09-24 |
| health score | `tests/fixtures/alpine-usa.json` | captured 2026-09-24 |
| GMV Max | `tests/fixtures/alpine-usa.json` | captured 2026-09-24 |
| deck | `tests/fixtures/alpine-usa.json` (window ending 2026-09-19) | captured 2026-09-24 |
| weekly | `tests/fixtures/alpine-usa.json` (`--date 2026-09-24`) | captured 2026-09-24 |
| dark horse | `tests/fixtures/alpine-usa.json` (window ending 2026-09-19) | captured 2026-09-24 |
| creative brief | `tests/fixtures/example-brand/brief-data.json` | generated by `scripts/make-example-fixtures.ts` |

Captured fixtures are re-captured with `--dump-fixture`, never hand-edited. Every golden renders
offline with pinned dates, so it is byte-stable on any machine.
