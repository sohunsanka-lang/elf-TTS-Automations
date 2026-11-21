# Cruva API Reference

> Freshness: verified 2026-09-04 · method: live-probe · scope: MIXED — §17 and the tier/rate-limit notes below were probed live on 2026-09-04 with `scripts/cruva-probe.ts`; everything else is still built from `cruva-api-spec.json` alone and must be cited as "per the spec," never as observed behavior. Live-confirmed REST endpoint behavior lives in [`cruva-api-notes.md`](cruva-api-notes.md).

Built from `cruva-api-spec.json` only — no live Cruva connection was used. Verify everything against the live API once a connection is available, especially anything tagged **ACTION**.

This file documents the Cruva **raw API** (direct HTTP calls). Most jobs run through the **Cruva MCP** instead — see `cruva-mcp-reference.md`. Use the raw API only for gaps the MCP doesn't cover. Those gaps are listed at the bottom of this file.

## How to read this file

- **READ** = retrieves/views data only. Safe to run.
- **ACTION** = changes the real business (approving, rejecting, sending messages, starting or stopping automations). All ACTION endpoints require an explicit human-confirmation gate before they run — read-only by default (see [`../../CLAUDE.md`](../../CLAUDE.md)).

Common setup notes:
- Base URL: `https://api.cruva.com/v1` *(corrected 2026-08-19 — this file previously omitted `/v1`;
  every proven-live engine in this repo (`cruva-gmvmax.ts`, `cruva-stats.ts`, `cruva-affiliates.ts`,
  the creative-brief/trend-analysis `cruva*.ts` files, `cruva-launch.ts`) and `cruva-api-notes.md`
  all use `/v1`)*
- Every call needs the `x-api-key` and `x-shop-id` headers (except `List Shops`, which only needs the key). The `x-shop-id` is a Cruva internal ID, not the TikTok shop code — see the spec for how to find it.
- Rate limits: 3 requests/second is the binding limit. The daily cap is **1,000,000** (observed in a live 429 body), not the 50,000 the spec file carries. Retry a 429; it is almost always a per-second burst.
- Two tiers exist in the spec: **standard** and **enterprise**. **This account has both**: all ten enterprise-tagged endpoints (§13–16) return 200 on this key, across five shops, probed 2026-09-04. Access is granted per API KEY, not per plan — another account's key on the same `scale` plan gets 403. Never decide from the plan name; probe with `bun scripts/cruva-probe.ts --shop <slug>`, which prints an access line. See `cruva-api-notes.md` §Tier.

---

## 1. Account (standard tier)

- **List Shops** — `GET /account/shops` — returns every shop on the account along with each one's internal `shop_id`. You need this ID for every other endpoint. **READ**
- **List Shop Products** — `POST /shop/products` — lists products that belong to a shop. Supports a fuzzy name search and an "open plan" filter. **READ**
- **Shop Performance Score** — `GET /shop/sps` — returns the shop's health score on a 0–5 scale. (Score below 3.5 = the shop loses the ability to send messages to creators, per the spec.) **READ**

## 2. Shop analytics (standard tier)

- **Shop Stats** — `POST /shop/stats` — aggregated shop performance over a date range. Lets you pick from ~30 stat keys (affiliate GMV, total GMV, video views, sample requests, samples approved, DMs sent, replies, EMV, ad spend, ROAS, etc.) and optionally return daily breakdowns for charts. **READ**

## 3. Timeseries (standard tier)

These are the date-range "performance during this window" views. Use them for trend reports and period-over-period comparisons.

- **CRM Timeseries Search** — `POST /timeseries/affiliates` — per-creator performance for a specific date range (GMV, commission, views, likes, comments, units sold, video count, engagement rate, conversion rate, AOV). Sortable, filterable by handle. **READ**
- **Video Timeseries Search** — `POST /timeseries/videos` — per-video performance for a date range. Filterable by handle and product. **READ**
- **Product Timeseries Search** — `POST /timeseries/products` — per-product performance over a date range (total GMV broken into affiliate / video / live / shop-tab, units sold, shop-tab impressions, price). Supports paging, sort, and product filter. **READ**

## 4. Affiliates, videos & lives — CRM lists (standard tier)

These are the "show me everything we have on this creator / video / live" lists, with rich filters (creator-side platform performance plus shop-specific performance).

- **CRM Search** — `POST /affiliate/crm/list` — affiliates who have worked with the shop (videos, samples, showcases). Filters include handle, min videos, platform-wide GMV/followers, shop-specific GMV/units/video-GMV/live-GMV. **READ**
- **Videos Search** — `POST /affiliate/videos/list` — videos posted by affiliates for the shop, with performance and product link. Same affiliate/shop performance filters. **READ**
- **LIVE Stream Search** — `POST /affiliate/lives/list` — live streams by affiliates for the shop, with per-product GMV breakdown inside each live. Same affiliate/shop performance filters. **READ**

## 5. Spark Ads (standard tier)

Spark ad codes that creators have shared with your shop so you can boost their videos as ads. Each record carries the code's authorization window and status, plus the joined performance data for the linked video.

- **Spark Ads Search** — `POST /spark/list` — retrieves spark ad codes shared with your shop, each with its authorization window (`auth_start_time`/`auth_end_time`), `status`, and `expired` flag, plus the joined performance data for the linked video (GMV, commission, CTR, engagement rate, views, likes, comments, units sold). Filterable by handle, exact spark code, status, video IDs, and shared/auth/post date ranges; supports paging and count-only mode. Codes not yet attached to a video come back with `null` video fields. **READ**

## 6. GMV Max (standard tier)

GMV Max is TikTok Shop's automated ad product. These endpoints report on the shop's GMV Max ad campaigns and the per-video creatives running under them.

- **GMV Max - List Campaigns** — `POST /ads/campaigns` — lists the shop's GMV Max ad campaigns with metrics aggregated over a **required** `date_range` (ad spend, ad revenue, ROI/ROAS, orders, cost per order, plus budget, ROAS target, schedule, and operation status), alongside shop-level `totals` with a prior-period `prev` comparison. Sortable and paged. To drill into a campaign's per-video creatives, pass its `item_group_ids` as `product_ids` to GMV Max - List Creatives. **READ**
- **GMV Max - List Creatives** — `POST /ads/creatives` — lists per-creative (per-video) GMV Max ad performance joined to video metadata: `ad_spend`, `gross_revenue`, ROI, CPA, orders, cost per order, impressions, clicks, click/ad-click/conversion rates, 2s/6s view rates, plus handle, title, view count, and video links. Optional `date_range` filters on `date_posted`. To list the creatives for one campaign, pass that campaign's `item_group_ids` (from List Campaigns) as `product_ids`; also filterable by `video_ids` and ad `statuses` (the response echoes the valid `available_statuses`). **READ**

## 7. Sample requests (standard tier)

- **Sample Request Search** — `POST /affiliate/samples/list` — incoming sample requests with rich filters (status, handle, product, request date, approval date, performance filters, expiring-soon, source = Target Collab or Open). Returns `apply_id` values you'll need to approve or reject. **READ**
- **Approve Sample Requests** — `POST /affiliate/samples/approve` — approves one or more sample requests by `apply_id`. Commits the brand to shipping product. **ACTION**
- **Reject Sample Requests** — `POST /affiliate/samples/reject` — rejects one or more sample requests by `apply_id`. Sends a denial back to the creator. **ACTION**

## 8. Outreach — DMs & inbox (standard tier)

- **Send Direct Message** — `POST /affiliate/message/dm` — sends a DM to a creator by handle. Per the spec, only available in the US and UK right now. **ACTION**
- **List Messages** — `POST /affiliate/message/list` — returns the 20 most recent messages exchanged with a creator. **READ**
- **List Inbox** — `POST /affiliate/message/inbox` — lists inbox conversations, filterable by `ALL` / `UNREPLIED` / `READ` / `UNREAD`. Uses opaque cursor pagination (`next_page_token`). **READ**

## 9. Automations (standard tier)

- **List Automations** — `POST /automations/list` — paginated list of outreach automations (campaigns), with messages, invite details (products, commissions, sample policy), audience filters, time-of-day window, and aggregate stats (messages sent, replies, sample requests, videos posted, affiliate GMV). Filterable by status (`active`/`stopped`), message type (`dm`/`invite`/`invite+dm`), and search string. **READ**
- **Create Automation** — `POST /automations/create` — creates a new outreach automation (DM-only, invite-only, or invite+DM). Returns the new `campaign_id` and an estimated audience size (`messages_remaining`). New automations default to `stopped` so they don't send anything until you toggle them. A shop can hold at most 1000 non-archived automations. **ACTION**
- **Delete Automation** — `DELETE /automations/delete` — hard-deletes an automation by `campaign_id`. No archive, no soft delete. Frees a slot against the 1000-automation cap. **ACTION**
- **Toggle Automation** — `POST /automations/toggle` — sets an existing automation to `active` (start) or `stopped` (pause) by `campaign_id`. This *does* affect live creators. **ACTION**
- **List Automation Categories** — `GET /automations/categories/list` — returns the static list of product categories accepted by `outreach_filters.categories` when creating an automation. Global list, doesn't need an `x-shop-id`. **READ**

## 10. Groups (standard tier)

CRM groups bundle a saved filter into a reusable audience that automations can target via `outreach_audience: "groups"`.

- **List Groups** — `POST /groups/list` — paginated list of the shop's CRM groups, searchable by title. Returns each group's `group_id`, cached `creator_count`, and the filter payload that defines it. **READ**
- **Create Group** — `POST /groups/create` — creates a new CRM group from a filter payload (`min_gmv`, `min_videos`, `products`, sample-request `statuses`, etc., all scoped to *your* shop). Shop cap: 200 groups. **ACTION**
- **Delete Group** — `DELETE /groups/delete` — hard-deletes the group by `group_id`. Does *not* cascade — any automation that references the deleted group will keep a dangling `group_id` and fail to send until repointed. **ACTION**

## 11. Community — contests, retainers & creator payouts (standard tier)

The incentive layer: time-bound challenges and recurring retainers creators opt into via a public
share link, plus the wallet those payouts are drawn from. Verified live 2026-08-12 — these were
undocumented here previously, which is why several skills wrongly assumed Cruva had no
contest/incentive surface.

- **List Community Campaigns** — `POST /community/campaigns/list` — paginated list of the shop's
  campaigns. Each row carries `campaign_type` (`race` | `contest` | `leaderboard` | `bingo` |
  `sweepstakes` | `retainer`), `status`, `payout_type`, `progress_metric`, `budget`,
  `total_spent`, `total_gmv`, `creators_joined`, `creators_applied`, `require_approval`,
  `share_link`, schedule, and `is_recurring`. The `videos` field is inconsistently typed (array
  on some rows, number on others) — coerce defensively. **READ**
- **Get Community Campaign** — `POST /community/campaigns/get` — one campaign's full
  configuration under `data.campaign.config`: tiers, guidelines, `budget_enabled`, payout method,
  `require_approval` / `require_stripe_setup`, grace period, and schedule mode. Body is
  `{campaign_id}`. **READ**
- **Community Balance** — `POST /community/balance` — the creator-payout wallet:
  `balance`, `currency`, `total_charges` / `charges_count` (Stripe top-ups),
  `total_transfers` / `transfers_count` (payouts sent). **This is the funding check** — a campaign
  can advertise a large `budget` while the wallet holds `0` with zero top-ups, in which case
  payouts are rejected and participating creators go unpaid. Budget is an intention; balance is
  the money. `GET` on this path is 405 — it must be POST, with a body (`{}` is fine). **READ**
- **Community Stats** — `POST /community/stats` — day series for the community program:
  `data.series[]` of `{ type, total, stats:[{day, value}] }` covering GMV, views, videos and
  spend. Takes flat `date_from` / `date_to`. **READ**

**Corrected 2026-11-09.** The old 404s were the wrong paths (`.../participants/list`, `.../videos/list`). The real REST routes are `POST /community/campaigns/participants` and `POST /community/campaigns/videos` (also `/community/campaigns/lives`), body `{campaign_id}`. Probed live on CAKES 2026-11-09: participants returns `amount_owed_total`, `amount_owed_note`, `counts` (approved/pending/rejected/under_review) and per-creator rows, so payout checks no longer need the MCP. A missing or wrong `campaign_id` returns 404 `Campaign not found`, which is not the same as the route being absent.

## 12. Idempotency (standard tier)

Cross-cutting safety net for the create/delete endpoints on Automations and Groups. When you send a write request with an `Idempotency-Key` header, the server stores the response keyed to that string; replaying the same key returns the cached response instead of running the write again. Use this when network errors mid-request leave you unsure whether the original write succeeded.

- **Lookup Idempotent Response** — `GET /idempotency/<key>` — retrieves a previously stored idempotent response by key (scoped to the current shop). Returns `status: "processing"` if a concurrent write still holds the key, or `status: "completed"` with the cached `response_status` and `response_body`. **READ**

## 13. Creator data — single-creator deep dive (enterprise tier — **reachable on this key**)

- **Creator Data** — `POST /affiliate/marketplace/search` — detailed performance + demographic profile for a single TikTok handle in a given region (US/UK/MX/ES/DE/IE/IT/FR/BR/JP). Returns categories, follower age/gender mix, video engagement, GMV range, tone, language, etc. Handle must match exactly — no fuzzy matching. **READ**

## 14. Creator intelligence — slice by creator (enterprise tier — **reachable on this key**)

- **Creator's Brands** — `POST /intelligence/creators/brands/list` — given a `creator_id` and date range, lists the brands a creator has driven revenue for. **READ**
- **Creator's Products** — `POST /intelligence/creators/products/list` — given a `creator_id` and date range, lists the products a creator has driven revenue for. **READ**
- **Creator's Videos** — `POST /intelligence/creators/videos/list` — given a `creator_id` and date range, lists videos that creator posted; optional brand/product filters and ad/AI flags. **READ**

## 15. Brand intelligence — slice by brand (enterprise tier — **reachable on this key**)

- **Brand Search** — `POST /intelligence/brands/search` — search TikTok Shop brands by name across a date range; returns brand-level GMV, views, creator count, video count, top category. **READ**
- **Brand's Creators** — `POST /intelligence/brands/creators/list` — given a `brand_id` and date range, returns the creators driving revenue for that brand, with full demographic profiles. **READ**
- **Brand's Videos** — `POST /intelligence/brands/videos/list` — given a `brand_id` and date range, returns the videos posted for that brand. **READ**

## 16. Product intelligence — slice by product (enterprise tier — **reachable on this key**)

- **Product Search** — `POST /intelligence/products/search` — search TikTok Shop products by name across a date range; returns product-level GMV, units, views, creator count, video count, associated brand. **READ**
- **Product's Creators** — `POST /intelligence/products/creators/list` — given a `product_id` and date range, returns the creators driving revenue for that product (same shape as Brand's Creators, with `product_gmv`). **READ**
- **Product's Videos** — `POST /intelligence/products/videos/list` — given a `product_id` and date range, lists videos featuring that product. **READ**

---

# API-only gaps (things the MCP doesn't cover)

The MCP tools in scope are *(stale ~24-tool list from the doc-only era — the canonical, current inventory is `cruva-mcp-reference.md`; kept here only to scope the mapping notes below)*: `list_shops`, `get_shop_stats`, `get_sample_funnel`, `get_performance_score`, `search_brand_products`, `search_crm_affiliates`, `search_videos`, `search_live_streams`, `search_sample_requests`, `approve_samples`, `reject_samples`, `send_dm`, `read_dms`, `list_inbox`, `get_creator_data`, `search_categories`, `search_marketplace_brands`, `search_marketplace_products`, `list_creator_brands`, `list_creator_products`, `list_brand_creators`, `list_product_creators`, `list_automations`.

These API endpoints don't have a clear MCP equivalent. They're the candidates for raw API work (mostly Month 2):

<!-- claims-check: off — quotes retracted claims in order to correct them -->
1. **Automations write surface — `POST /automations/create`, `DELETE /automations/delete`, `POST /automations/toggle`, `GET /automations/categories/list`.**
   *(Corrected 2026-08-19 — this claim was stale and self-contradicted `cruva-mcp-reference.md` §7,
   which documents `create_automation`, `update_automation`, `toggle_automation`, `delete_automation`,
   and `list_automation_categories` as live MCP tools, verified 2026-07-22. This file's "MCP has no
   create/delete/toggle/categories tools" claim was wrong; use the MCP tools, not these REST
   endpoints, for this job.)*

2. **Groups write surface — `POST /groups/list`, `POST /groups/create`, `DELETE /groups/delete`.**
   *(Corrected 2026-08-19 — same error: `cruva-mcp-reference.md` §6 documents `create_group`,
   `list_groups`, `delete_group` as live MCP tools. "No MCP equivalents today" was wrong; use the
   MCP tools.)*
<!-- claims-check: on -->

3. **`GET /idempotency/<key>` — retrieve a previously stored idempotent response.** READ.
   Cross-cutting safety net for the create/delete endpoints on Automations and Groups. `[VERIFY: whether an MCP equivalent now exists — not re-checked in the 2026-08-19 pass, which focused on the automations/groups write surfaces above.]` Use it when a write request times out or loses the connection and you need to recover the response without re-running the write.

4. **`POST /timeseries/affiliates` — affiliate performance for a custom date range.** READ.
   `[VERIFY: the MCP's `search_crm_affiliates` is asserted here to map to the CRM-list endpoint
   (lifetime/recent shop performance) per `cruva-tools-reference.md` §3 — that's the source doc's
   own inference, not a live-confirmed mapping between the two surfaces.]` The timeseries flavor —
   "give me each creator's GMV / views / engagement strictly inside this window, sorted, with
   conversion + AOV" — is API-only. Useful for week-over-week or campaign-window reports.

5. **`POST /timeseries/videos` — video performance for a custom date range.** READ.
   Same situation as above: the MCP's `search_videos` likely maps to the CRM video list. The timeseries flavor with the per-window metrics shape is API-only.

6. **`POST /timeseries/products` — product performance for a custom date range.** READ.
   No corresponding MCP tool (`search_brand_products` lists the shop's catalog, not per-window performance). This is the right endpoint for "which of our products did the work this month."

7. **`POST /intelligence/creators/videos/list` — videos by a specific creator across TikTok Shop.** READ.
   The MCP has `list_creator_brands` and `list_creator_products`, but not a creator-videos lister. API-only.

8. **`POST /intelligence/brands/videos/list` — videos for a specific brand across TikTok Shop.** READ.
   The MCP has `list_brand_creators` (and `search_marketplace_brands` for discovery), but not a brand-videos lister. API-only.

9. **`POST /intelligence/products/videos/list` — videos featuring a specific product across TikTok Shop.** READ.
   The MCP has `list_product_creators`, but not a product-videos lister. API-only.

## MCP ↔ REST mapping (resolved live 2026-08-12)

- **`get_sample_funnel` — has a REST equivalent after all. CORRECTED 2026-09-04.** This entry
  previously said both REST paths 404 and a REST-only client could not produce the funnel.
  `POST /affiliate/samples/funnel` returns **200** (`/shop/sample-funnel` is still a 404), and its
  payload is richer than the MCP tool's prose: staged `funnel[]` with per-stage drop-off,
  `by_status[]`, `timing[]` median days per step, and a pre-computed `biggest_bottleneck`. The rest
  of the old note still holds — it is *not* reconstructible from `/shop/stats`, whose sample keys
  count events rather than distinct creators. See §17 and `cruva-api-notes.md`.
- **`search_categories` → `GET /automations/categories/list` — confirmed.** Returns **25**
  categories (not 24 as previously written here). Global; no `x-shop-id` needed.
- **`search_videos` / `search_crm_affiliates` — both wrap BOTH flavors, selected by the tool's
  `timeseries` boolean.** `timeseries=false` → `/affiliate/videos/list` and
  `/affiliate/crm/list`; `timeseries=true` → `/timeseries/videos` and `/timeseries/affiliates`.
  Neither is an API-only gap.
- **`list_campaign_participants` ↔ `POST /community/campaigns/participants` (body `{campaign_id}`)** — REST equivalent confirmed 2026-11-09; the 2026-08-12 "MCP-only" verdict probed the wrong path (`/participants/list`). Both return per-creator `amount_owed` / paid state.
- **`get_performance_score` / `GET /shop/sps`** — currently 400s `"Cookies expired. Please try
  again in 3-5 minutes."` on **both** MCP and REST, across repeated attempts hours apart. Treat
  as an upstream flake, keep null-tolerant handling, and never fabricate an SPS.
- **`get_creator_data`** and all `list_*_brands` / `list_*_products` / `list_*_creators` — API
  equivalents are `/affiliate/marketplace/search` and `/intelligence/*`. **No longer "expect 403"
  (corrected 2026-09-04):** all ten answer 200 on this account's key, on every shop tried. Prefer
  REST here — it returns structured JSON, whereas several MCP twins return formatted prose. Two
  call-shape traps: the nine `/intelligence/*` routes need a NESTED `{region, params:{…}}` body (a
  flat one returns 200 and ignores the filter), and `/affiliate/marketplace/search` needs a
  `handle` — it is a creator lookup, not a browse endpoint.

---

## 17. Workflows, tags, lists & the sample funnel (probed live 2026-09-04)

> Freshness: verified 2026-09-04 · method: live-probe · scope: existence + response envelope for four routes absent from `cruva-api-spec.json`; `results[]` row shapes are NOT verified — see the `[VERIFY]` note below.

Four routes answer 200 and are documented nowhere else in this reference. They were found by
`scripts/cruva-probe.ts`, which is how this section should be refreshed.

- **Sample Funnel** — `POST /affiliate/samples/funnel` — the sample pipeline by stage, with
  drop-off and median days per step. Accepts an empty body (unbounded window); `time_from` /
  `time_to` come back null. Returns `funnel[]` (`stage`, `label`, `count`, `pct_of_entry`,
  `conversion_from_previous_pct`, `dropped_from_previous`), `by_status[]` (`status`, `count`,
  `pct_of_total`, `is_open`), `timing[]` (`step`, `label`, `median_days`), `biggest_bottleneck`
  (`stage`, `label`, `dropped`, `conversion_pct`) and `total_count`. **READ**
- **List Workflows** — `POST /workflows/list` — `{results[], total_count, has_more}`. **READ**
- **List Tags** — `POST /tags/list` — `{results[], total_count}`. No paging keys. **READ**
- **List Creator Lists** — `POST /lists/list` — `{results[], page, page_size, total_count, has_more}`. **READ**
- **Create Workflow** — `POST /workflows/create` — body `{name, description? (<= 500 chars), status:
  "paused"|"active", trigger, steps}`; the graph shape is exactly what `/workflows/get` returns, so a
  graph read from one workflow can be posted as another. Server-side validation is the dashboard
  builder's (known step types, every pointer resolves, no cycles, <= 200 steps) and rejects with the
  reason. Unknown condition fields/operators/enum strings are accepted SILENTLY and match nobody.
  Probed 2026-09-08 with an empty body → 400 "name is required". **ACTION** — always create
  `paused`; an active workflow starts messaging creators on the next hour.
- **Toggle Workflow** — `POST /workflows/toggle` — `{workflow_id, status: "active"|"paused"}`. Probed
  2026-09-08 → 400 "Missing workflow_id". **ACTION**, human-gated: activation is a dashboard step.
- **Delete Workflow** — `DELETE /workflows/delete` — POST returns 405, so the verb is DELETE (library
  evidence 2026-08-28; not re-probed here). No update route: `/workflows/update` and `/import` 404.
  Editing = delete + create.
- **Get Workflow / Get List** — `POST /workflows/get` (`{workflow_id}`), `POST /lists/get`
  (`{list_id}` — an **integer**, unlike every other id in this API). Both 400 with a clear message
  when the id is missing, which is what proves they exist. **READ**

`[VERIFY: results[] row shape]` — every shop on this account returns `total_count: 0` for
workflows, tags and lists, so only the envelope is confirmed. Per
[`../FRESHNESS.md`](../FRESHNESS.md) §9 that is a Tier-1 result: the route exists; what a row
contains is unknown. Do not name a field from these three in a skill until a populated shop has
been probed.

**Still 404** (re-confirmed 2026-11-09): `/shop/sample-funnel`. The other two once listed here were wrong paths: email campaigns live at `/emails/campaigns/list` (plural) and participants at `/community/campaigns/participants` (no `/list`); both 200.
