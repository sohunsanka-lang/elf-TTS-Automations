# Cruva API notes

> Freshness: verified 2026-09-04 · method: live-probe · scope: REST behavior across shop/timeseries/affiliate/ads/community/workflows/tags/lists/intelligence endpoints, probed against a live shop on this account with `scripts/cruva-probe.ts`; earlier entries observed 2026-05-02 → 2026-08-12 against a different account

Hard-won behaviour of the Cruva REST API that the automations in this repo depend
on. These are **probe-confirmed quirks** (observed 2026-05-02 → 2026-08-12 against a
live shop), not assumptions — they're baked into the defensive parsing in the vendored
`skills/*/engine/lib/cruva*.ts` fetchers.

## Auth

- **Base URL:** `https://api.cruva.com/v1`
- **Headers** (all endpoints except `GET /account/shops`):
  - `Content-Type: application/json`
  - `x-api-key: <CRUVA_API_KEY>` — from `.env`
  - `x-shop-id: <cruva_shop_id>` — the **Cruva internal** shop ID (NOT the TikTok
    shop code), from the client's `clients/<client>/configs/`. Grab it from
    cruva.com/dashboard/my-shops → View Info → "Shop ID".
- `GET /account/shops` needs only `x-api-key` — useful as a key check.

## Operational limits

- **Rate limit:** ~3 req/sec is the binding one. The daily cap is **1,000,000**, not the 50,000
  that older copies of this file quote — a live 429 body reported
  `{"daily_limit":1000000,"daily_used":21}`. Every 429 seen so far has been a per-second burst,
  never daily exhaustion, so retry rather than abort. The clients here throttle to ~2.5 r/s.
- **No webhooks, no streaming, no bulk export.** Pagination only.

## Behaviour gotchas (the important ones)

- **`POST /shop/stats` returns `{"stats": []}` unless you send a `stats:[…]` array.** It needs
  **both** `date_range:{from,to}` **and** `stats`. Sending `date_range` alone is a 200 with an
  empty payload, which reads like "no data for this shop" and is not — this is what made the
  diagnostic dashboard show "endpoint live but no data" for months. Flat `date_from`/`date_to`
  400s with an explicit "date_range is missing required key(s)". Each returned row is
  `{ key, title, total_count, percent_change }` — `percent_change` is a free period-over-period
  delta, so you rarely need to run two windows yourself.
  **The valid stat keys — 27 known good, not the 18 first documented.** The original list
  (verified one-by-one 2026-08-12) was:
  `affiliate_gmv`, `total_gmv`, `affiliate_units_sold`, `total_units_sold`, `videos_posted`,
  `affiliate_videos_posted`, `videos_with_sales`, `video_views`, `commission`, `sample_requests`,
  `samples_approved`, `samples_shipped`, `samples_delivered`, `samples_refunded`, `dms_sent`,
  `live_gmv`, `gpm`, `ad_spend`.
  **Nine more return 200 with real numbers** (all 21 of `/biweekly-client-deck`'s keys captured
  live against a client shop, 2026-09-09 — see `skills/biweekly-client-deck/tests/fixtures/`):
  `distinct_creators`, `first_time_posters`, `daily_active_affiliates`,
  `gmv_per_sample_delivered`, `avg_videos_per_creator`, `avg_gmv_per_video`, `sample_ratio`,
  `reply_ratio`, `replies`.
  `distinct_creators` and `first_time_posters` are the ones worth knowing: they are how you get
  active and new creators for a window WITHOUT walking the affiliate list, and their absence from
  the first list is why `creators` and `active_creators` being invalid was read as "no creator
  count exists" rather than "you guessed the wrong name".
  **Probed on Naturium 2026-11-10:** `daily_active_affiliates` (creators posting each day; a 7-day
  sum is NOT the week's distinct count: 328 summed vs 210), `ads_gmv` (Cruva's Organic/Ads split of
  affiliate orders, a different basis from GMV Max revenue: never chart it beside spend) and
  `ad_roi` are valid. With `include_charts: true` every key above returns `daily_counts`, and for
  `total_units_sold`, `video_views`, `first_time_posters` and `samples_shipped` the last 7 days
  summed to the W total exactly. `creator_id`, `affiliate_id`, `handle`, `creator_handle` and
  `affiliate_handle` are ACCEPTED BUT IGNORED on `/shop/stats` (each returned the shop total), so
  there is no per-creator daily series. `/ads/campaigns` honours a one-day `date_range` (Oct 20:
  $3,089.90 spend, matching `ad_spend`'s daily value to the cent); `include_charts` there is ignored.
  Plausible-but-INVALID: `commission_paid` (use `commission`), `messages_sent` (use `dms_sent`),
  `creators_with_posts`, `creators`, `active_creators` (use `distinct_creators`), `lives`,
  `orders`, `ad_revenue`.
  The 400 echoes the key with a `_no_chart` suffix appended — that is the server's internal
  naming leaking, not a hint to send `<key>_no_chart`.
- **`POST /shop/products` rejects `sort_by:"gmv"`** — `"Invalid sort_by. Must be one of: price,
  units_sold"`. Consistent with the endpoint having no gmv field at all (below). Any client
  sending `gmv` here is 400ing on every call.
- **`/timeseries/affiliates` silently ignores `date_from`/`date_to`.** It returns a
  fixed-recall snapshot — identical `gmv` / `video_count` / `units_sold` for a creator
  across different windows. So **window-slope diagnostics are not reliable** on this
  endpoint (recent-vs-prior comparison). We still send the dates (harmless) and label
  outputs with them; rank on `is_fast_growing` / `med_gmv_revenue` instead of slope.
- **`/affiliate/videos/list` ignores flat `date_from`/`date_to`** (measured 2026-11-26 on a
  live shop: a one-month request returned the lifetime list, `total_count` 67,539). The date
  filter that works is `filters: {date_range: {from, to}, sort_by: "post_time", sort_direction:
  "asc"}` with `page_number`. `from`/`to` are midnight instants and `to` is exclusive, so a
  month is [1st, 1st of the next month) and `from == to` returns nothing. `{just_count: true,
  filters: {date_range}}` returns `data.total_count` for the range. Pages past offset 10,000
  are refused, and deep pages drift, so split ranges to about 2,000 posts and check each against
  its count.
- **Pagination is a no-op on several endpoints** — `/shop/products`,
  `/timeseries/videos`, `/intelligence/brands/search`, `/intelligence/products/search`
  return the same first page regardless of `page_number`. Treat `page_size` (≤100) as
  the row cap. Pagination **is** honored on `/affiliate/crm/list` (`page_number`) and
  `/affiliate/lives/list` (which uses `page_offset`, not `page_number`).
- **`ctr` on `/timeseries/videos` is a percent (0–100), not a ratio.** `conversion_rate`
  and `engagement_rate` on the same row are ratios (0–1). Mixed units in one row —
  normalize with a "divide-by-100-if->1" heuristic.
- **`/shop/products` has no `gmv` field** (only `product_id`, `product_name`, `price`,
  `units_sold`, `status`, `is_open_plan`). Use `price × units_sold` as a lifetime GMV
  proxy for concentration math.
- **`/affiliate/samples/list` `status` is human-readable strings, not slugs** — e.g.
  `To Review`, `Approved`, `Rejected`, `Shipped`, `Delivered`, `Expired`. Match
  case-insensitively.
- **Response envelopes vary.** Rows may arrive bare (a top-level array) or wrapped under
  `data` / `results` / `affiliates` / `videos` / `items`. Helpers try multiple key
  candidates rather than assuming one shape — keep that defensive posture when adding
  endpoints.

## Two confirmed server-side bugs on the product path (verified 2026-07-29)

- **`POST /timeseries/products` is broken.** It 400s with `"date_range.from and date_range.to are
  required."` regardless of body shape — flat `date_from`/`date_to`, nested `date_range{from,to}`,
  ISO datetimes, `start`/`end`, and dotted keys all fail identically. Also note its `sort_by`
  vocabulary differs from `/timeseries/videos`: it rejects `gmv` and accepts `total_gmv`, so a
  shared "metric" value across the two endpoints is wrong even once the dates are fixed.
  **Use `GET /shop/products` instead** for name → id resolution (returns `product_id`,
  `product_name`, `price`, `units_sold`, `status`, `stock`, `is_open_plan`; no GMV field).
  Independently hit in the Overcast repo since 2026-05-21.
- **CORRECTED 2026-11-09: `/timeseries/videos` honors `date_range`, sort, `product_id` and paging when they sit inside `search_params` (official spec).** The two notes about it below came from top-level bodies, which Cruva ignores.
- **(superseded) `POST /timeseries/videos` silently IGNORES the `product_ids` filter.** It returns 200 with the
  shop's videos across every SKU. Verified: identical product spread with no filter, with
  `product_id=<a>`, and with `product_id=<b>`. Anything needing one SKU must **page and filter
  client-side** on the row's `product_id` / `products[]` — and must never fall back to the
  unfiltered rows when nothing matches, or a per-SKU teardown quietly ingests other products'
  videos. `skills/creative-brief/engine/lib/cruva.ts → fetchVideosForProduct()` is the reference
  implementation.

For real per-product GMV, aggregate the videos rows by `product_id` — that is measured, unlike a
`price × units_sold` proxy.

## Common request body

```json
{
  "date_from": "YYYY-MM-DD",
  "date_to": "YYYY-MM-DD",
  "page_size": 100,
  "page_number": 1,
  "sort_by": "gmv",
  "sort_direction": "desc"
}
```

Endpoint-specific filters include `handle`, `product_id`, `product_ids`, `min_gmv`,
`min_view_count`, `min_units_sold`, `sample_status`. `/affiliate/lives/list` uses
`page_offset` instead of `page_number`.

## Tier

Standard-tier endpoints (`/account/shops`, `/shop/*`, `/timeseries/*`,
`/affiliate/*/list`, `/automations/list`) cover every skill in this repo.

**This account has the full enterprise family over REST — verified 2026-09-04.** All **ten**
endpoints the vendor spec tags `enterprise` answer 200 on this key, on every shop tried:

| Endpoint | |
|---|---|
| `/intelligence/brands/search` · `/intelligence/products/search` | discovery, honours `search` |
| `/intelligence/brands/creators/list` · `/brands/videos/list` | slice by brand |
| `/intelligence/creators/brands/list` · `/creators/products/list` · `/creators/videos/list` | slice by creator |
| `/intelligence/products/creators/list` · `/products/videos/list` | slice by product |
| `/affiliate/marketplace/search` ("Creator Data") | single-creator profile — needs a `handle` |

**Access is per API KEY, not per plan tier.** This file previously said these endpoints "403 on a
standard key" and that a non-enterprise plan cannot reach them. Both halves are wrong as stated:

| Key | Shop plan | Result |
|---|---|---|
| this account's key (2026-09-04) | `scale` | **200** on all ten, across five different shops |
| a different account's key (2026-09-03) | `scale` | **403** `"only available for enterprise clients"` |

Same plan, opposite results. The plan name on a shop predicts nothing.

**Two things that will waste your time:**

- **The nine `/intelligence/*` routes take a NESTED body**: `{region, params:{…}}`. A flat
  `{query:"…"}` returns **200** and silently ignores the filter, handing back the global top brands
  — a wrong answer that looks like a right one. Inside `params`, discovery uses `search` (not
  `query`), and paging is `page_number` on the `*/search` and `*/creators/list` routes but `page` on
  the `*/videos/list` routes.
- **`/affiliate/marketplace/search` is a lookup, not a browse.** No `handle` gives
  `400 "handle is required"`. It returns one creator's full profile — age band, bio, categories,
  `avg_commission_rate`, `brand_collaborations`.

Re-check with `bun scripts/cruva-probe.ts --shop <slug>`, which prints an "Intelligence access
N/10 reachable" line. If that ever drops below 10, the account lost something: fall back to the
Cruva MCP connector, which is not key-gated, and log it in `CHANGELOG.md`.

## Posture: read-only

These automations never call Cruva **ACTION** endpoints. For reference, the write
surface that exists but is **intentionally not used** without an explicit opt-in flag +
human confirmation: `/affiliate/samples/approve`, `/affiliate/samples/reject`,
`/affiliate/message/dm` (send DM), and the `automations/*` / `groups/*` mutators. See the
read-only-by-default posture documented in [`../../CLAUDE.md`](../../CLAUDE.md) and each skill's
"Posture" section.

## Read-only endpoints used here

| Path | Method | Used for |
|---|---|---|
| `/account/shops` | GET | Key check / shop-id discovery (no `x-shop-id`) |
| `/shop/sps` | GET | Seller Performance Score (header KPI) |
| `/shop/stats` | POST | Header KPIs — body **must** carry `date_range:{from,to}` **and** `stats:[…]` |
| `/shop/products` | POST | SKU concentration (units × price proxy; `sort_by` = `price`\|`units_sold` only) |
| `/timeseries/affiliates` | POST | Roster + concentration / key-man risk (window ignored) |
| `/timeseries/videos` | POST | Content-pattern mining (window/paging honored via `search_params`; CTR in percent) |
| `/timeseries/products` | POST | Per-product channel-split GMV (**broken**, see above) |
| `/affiliate/crm/list` | POST | Activation / reactivation (pagination honored) |
| `/affiliate/lives/list` | POST | LIVE maturity (`page_offset`) |
| `/affiliate/samples/list` | POST | Sample seeding (status strings) |
| `/affiliate/videos/list` | POST | Per-video detail incl. `face_visible`, `content_overview` |
| `/affiliate/message/inbox` | POST | Inbox conversation list (US/UK only) |
| `/automations/list` | POST | Outreach-funnel metrics + **full DM copy** per campaign |
| `/groups/list` | POST | CRM groups **with the `filters` payload that defines them** |
| `/ads/campaigns` | POST | GMV Max campaigns + shop `totals` w/ `prev` — body needs **nested** `date_range` |
| `/ads/creatives` | POST | Per-video ad performance — body takes **flat** `date_from`/`date_to` |
| `/spark/list` | POST | Spark codes, auth windows, and the resulting ad performance |
| `/community/campaigns/list` | POST | Contests / races / leaderboards / retainers |
| `/community/campaigns/get` | POST | One campaign's full `config` (`{campaign_id}`) |
| `/community/balance` | POST | Creator-payout wallet (`balance`, `total_charges`, `total_transfers`) |
| `/community/stats` | POST | Community GMV / views / videos / spend day series |
| `/affiliate/samples/funnel` | POST | Sample funnel by stage + median days per step (**200**, not 404 — see below) |
| `/workflows/list` | POST | Automation workflows (envelope confirmed, rows unverified) |
| `/tags/list` | POST | Creator tags (envelope confirmed, rows unverified) |
| `/lists/list` | POST | Creator lists (envelope confirmed, rows unverified) |

### Newly mapped surfaces (verified live 2026-08-12)

Four families above were **absent from this reference until now** and are what most "Cruva
can't do that" conclusions were wrongly based on:

- **Ads (`/ads/campaigns`, `/ads/creatives`) and `/spark/list` expose real ad spend, revenue,
  ROI, CPA, impressions, clicks and view rates.** Any claim that "Cruva doesn't expose ad-spend
  data" is false — Layer 5 (platform / paid concentration) and Spark-coverage diagnostics are
  computable on a standard key. `/ads/campaigns` also returns `totals.prev`, giving a
  period-over-period ROI delta for free.
- **`/community/*` exposes the whole incentive program** — budget, `total_spent`, joins,
  `require_approval`, share links, and the payout wallet. Note `/community/balance` is the
  funding check: a campaign can hold a large `budget` while `balance` is `0` with zero
  top-ups, in which case payouts are rejected and creators go unpaid.
- **`/groups/list` returns each group's `filters` object**, including a `statuses[]` array over
  the lifecycle vocabulary (`Shipped`, `Content Pending`, `Posted`, …) plus fields like
  `min_content_unfulfilled_days`, `min_days_messaged`, `replied`, `in_community`. That makes
  "which lifecycle stages have no group, so nothing can trigger off them" a computable check.
  `creator_count` arrives as a **string** — coerce it.
- **`/automations/list` returns full `dm_messages[]` copy** (content + `followup_time_days`),
  `outreach_audience`, `status`, `last_updated_at` and per-campaign `messages_sent` /
  `replies_received`. Campaign copy and estate health are auditable without any extra call.

**REST-absent list corrected 2026-11-09.** `/email/campaigns/list` 404s because the real path is `/emails/campaigns/list` (plural; 200 on 2026-11-09). **Corrected 2026-11-09.** The old 404s were the wrong paths (`.../participants/list`, `.../videos/list`). The real REST routes are `POST /community/campaigns/participants` and `POST /community/campaigns/videos` (also `/community/campaigns/lives`), body `{campaign_id}`. Probed live on CAKES 2026-11-09: participants returns `amount_owed_total`, `amount_owed_note`, `counts` (approved/pending/rejected/under_review) and per-creator rows, so payout checks no longer need the MCP. A missing or wrong `campaign_id` returns 404 `Campaign not found`, which is not the same as the route being absent.

**`/affiliate/samples/funnel` is NOT absent — corrected 2026-09-04.** This file and
`cruva-api-reference.md` both recorded it as a 404 and told you to use the MCP's
`get_sample_funnel` instead. It returns **200** with a richer payload than the MCP tool's prose:
`funnel[]` (five stages: requested → approved → shipped → delivered → content, each with `count`,
`pct_of_entry`, `conversion_from_previous_pct`, `dropped_from_previous`), `by_status[]` (eight
statuses with `count`, `pct_of_total`, `is_open`), `timing[]` (`median_days` per step, e.g.
"Requested → Approved"), `biggest_bottleneck` (the worst stage, pre-computed), and `total_count`.
It accepts an empty body; `time_from`/`time_to` come back null, so the default window is
unbounded. `/shop/sample-funnel` is still a 404 — only the `/affiliate/` path works.

### Workflows, tags and lists (newly mapped 2026-09-04)

Three route families answer 200 and appear in no other file here:

| Path | Method | Body | Envelope |
|---|---|---|---|
| `/workflows/list` | POST | `{page_size}` | `{results[], total_count, has_more}` |
| `/tags/list` | POST | `{page_size}` | `{results[], total_count}` — no paging keys |
| `/lists/list` | POST | `{page_size}` | `{results[], page, page_size, total_count, has_more}` |
| `/workflows/get` | POST | `{workflow_id}` | 400 `"Missing workflow_id"` without it |
| `/lists/get` | POST | `{list_id}` | 400 `"list_id is required and must be an integer"` — note `list_id` is an **integer**, unlike every other id in this API |

`[VERIFY: row shape]` — every shop on this account returns `total_count: 0` for all three, so the
envelope is confirmed and the **contents of `results[]` are not**. Do not write a fetcher that
assumes a field name here until a shop with real workflows, tags or lists has been probed. Per
[`../FRESHNESS.md`](../FRESHNESS.md) §9 this is a Tier-1 result: the route exists, the response
shape does not.
| `/intelligence/*` (9 routes) | POST | Competitive intel. **Reachable on this key** (10/10 of the enterprise family, 2026-09-04). Body is `{region, params:{…}}` — a flat body silently ignores the filter |
| `/affiliate/marketplace/search` | POST | One creator's full marketplace profile. Needs `handle` |

## Workflows (probed 2026-09-08)

- Routes: `POST /workflows/list`, `POST /workflows/get` (`{shop_id, workflow_id}`), `POST /workflows/create`,
  `POST /workflows/toggle`, `DELETE /workflows/delete`. No update route. See `cruva-api-reference.md` §17.
- Condition vocabulary (same builder for trigger, `condition`, `wait_until`): `sample_request_status is
  [..]` (`is` means "is any of" — pass an array; two AND'd `is` rules on one field never both match),
  `sampled_products is_any|is_all|is_only|is_not [product_id..]` with optional `skus: {product_id: [sku_id..]}`,
  `gmv|posts gte|lte n` with optional `timeframeDays`, `replied is true|false`, `in_group is_in|not_in`,
  `in_list is_in|not_in` (int). Confirmed statuses: To Review, Ready to Ship, Shipped, Content Pending,
  Posted, Overdue, Rejected, Expired, Canceled (one L), Ignored, No Request.
- `wait_until.timeout: null` waits indefinitely. With a timeout set, the release on timeout is
  indistinguishable from a match unless the next step is a `condition` that re-tests the awaited field.
- `send_dm.messageItems[]`: `{type: "message", content}` and `{type: "image", content: ""}` as exported by
  the dashboard; the library saw `{type: "image", url}` accepted by create. [VERIFY] which the image
  item honours — settled on the first workflow with a real image.
- Personalization token in DM bodies is `[affiliate_name]` (as on automations); the outreach templates
  file uses `{affiliate_first_name}` and `/client-onboarding --fill` normalizes.
