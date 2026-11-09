# Cruva Tools Reference (Merged)

> Freshness: verified 2026-09-04 · method: live-probe · scope: PARTIAL — the MCP half is unchanged since 2026-08-28; the REST half of the "MCP-only gaps" table was re-probed on 2026-09-04 and the sample-funnel row was wrong (see CHANGELOG) (nothing tagged ACTION was executed and remains unverified); on 2026-08-28 only the inventory claims were corrected against the mcp-census (§7, §7.1, the API-only gaps table). Per [`../FRESHNESS.md`](../FRESHNESS.md) §9, "same data" claims below assert *subject matter*, not response *shape* — see the `get_shop_stats` correction in §2.

**SUPERSEDED for MCP inventory.** This file covers roughly 33 of the 101 live MCP tools
(mcp-census 2026-08-28). The complete, canonical inventory is
[`cruva-mcp-reference.md`](cruva-mcp-reference.md); where the two disagree about which tools
exist, that file wins. Keep using this one for what it is still good at — the MCP ↔ REST
"same job" pairings and the STANDARD / ENTERPRISE tier tags. Staleness rules live in
[`../FRESHNESS.md`](../FRESHNESS.md).

Built by merging `cruva-mcp-reference.md` and `cruva-api-reference.md`.

**Partially verified live on 2026-08-12** against a real shop over both the MCP connector and a
standard-tier REST key (read-only calls only — nothing tagged **ACTION** was executed, so those
remain unverified). The probe added four tool families this file originally lacked entirely —
**CRM groups, lists, GMV Max / Spark, and Community (contests & payouts)** — see §13 below.
The per-endpoint quirks and the 18 valid `/shop/stats` stat keys live in
[`cruva-api-notes.md`](cruva-api-notes.md); the MCP↔REST mapping resolutions are at the foot of
[`cruva-api-reference.md`](cruva-api-reference.md).

This is the single map for "which tool does which job." Use it together with the read-only-by-default posture in [`../../CLAUDE.md`](../../CLAUDE.md) and each skill's Posture section.

## How to read this file

Every entry carries three tags:

- **MCP** = pre-built Cruva MCP tool. Try MCP first; use the raw API only when no MCP tool covers the job.
- **API** = raw HTTP endpoint. Use only when no MCP tool covers the job.
- **READ** = retrieves/views data only. Safe to run.
- **ACTION** = changes the real business. Requires an explicit human-confirmation gate — read-only by default (see [`../../CLAUDE.md`](../../CLAUDE.md)).
- **STANDARD** = available on the standard Cruva plan.
- **ENTERPRISE** = the vendor's tier tag for the social intelligence layer (the API's `/intelligence/...` paths and a few siblings, plus the matching MCP tools).
  **This tag does NOT mean "unavailable here."** It is a label on the vendor's price sheet, and access
  is granted per API key rather than per plan: **this account reads all ten of them** (probed
  2026-09-04 across five shops on plan `scale`). Treat ENTERPRISE below as "in the intelligence
  layer," not as "will fail." Confirm with `bun run cruva-probe --shop <slug>`, which prints an
  access line. See `cruva-api-notes.md` §Tier.

Entries are grouped by **job type**. When MCP and API both cover the same job, the MCP tool is listed first; the API equivalent is noted inline.

**In the intelligence layer, prefer the API over the MCP tool on this account.** The REST routes all
answer here and return structured JSON, whereas several MCP twins return formatted prose
(`get_shop_stats` is the known case). Two call-shape traps on the REST side: the `/intelligence/*`
routes take a **nested** `{region, params:{…}}` body — a flat one returns 200 and silently ignores
the filter — and inside `params` the filter key is `search`, with paging as `page_number` on the
search and creators-list routes but `page` on the videos-list routes.

---

## 1. Shop & account basics

- **`list_shops`** — lists the TikTok shops on this Cruva account, including each shop's internal `shop_id` (which every other call needs). · **MCP · READ · STANDARD**
- **`GET /account/shops`** — same data, direct API. · **API · READ · STANDARD**
- **`search_brand_products`** — searches the shop's own product catalog (your products, not the wider marketplace). · **MCP · READ · STANDARD**
- **`POST /shop/products`** — same job, direct API. Supports fuzzy name search and an "open plan" filter. · **API · READ · STANDARD**

## 2. Shop performance & analytics

- **`get_shop_stats`** — top-level performance numbers for a shop over a date range (GMV, units, video views, sample-funnel counts, DM activity, ad spend, etc.). *(Imported finding, 2026-08-19 — not yet re-verified against this repo's own shops, see `CHANGELOG.md`: the MCP tool returns FORMATTED PROSE per stat, e.g. `"Sample Requests: 3,025.00 (up 384.0%)"`, not the REST endpoint's structured JSON. "Same data" below means the same subject matter, not the same response shape — parse the two paths differently.)* · **MCP · READ · STANDARD**
- **`POST /shop/stats`** — same underlying stat data, direct API, in structured JSON (`{key, title, total_count, percent_change}` per stat — see `cruva-api-notes.md`). Lets you pick from ~30 stat keys and optionally return daily breakdowns for charts. · **API · READ · STANDARD**
- **`get_performance_score`** — the shop's health score on a 0–5 scale. Per the spec, dropping below 3.5 disables messaging creators. · **MCP · READ · STANDARD**
- **`POST /shop/sps`** — same data, direct API. · **API · READ · STANDARD**
- **`POST /timeseries/products`** — per-product performance for a custom date range (total GMV broken into affiliate / video / live / shop-tab, units, shop-tab impressions). No MCP equivalent — this is an API-only gap. · **API · READ · STANDARD**

## 3. Affiliates — your shop's creators

> **`search_crm_affiliates` and `search_videos` (below) return listings/snapshots, not trends. For sales-over-time / period-over-period trend data, use the timeseries endpoints in §3 and §4 instead — don't reach for these.**

- **`search_crm_affiliates`** — returns affiliate handles who have worked with the shop, as a listing/snapshot of who they are and their shop-relationship details. **Not** timeseries. · **MCP · READ · STANDARD**
- **`POST /affiliate/crm/list`** — the underlying listing endpoint, with rich filters (handle, min videos, platform-wide GMV/followers, shop-specific GMV/units/video-GMV/live-GMV). · **API · READ · STANDARD**
- **`POST /timeseries/affiliates`** — *affiliate sales data over time*: per-creator performance strictly inside a date range (GMV, commission, views, likes, comments, units sold, video count, engagement rate, conversion rate, AOV). Use this for trend reports. API-only gap. · **API · READ · STANDARD**

## 4. Videos & live streams — your shop's content

- **`search_videos`** — returns videos (a listing/snapshot of videos tied to the shop or its products). **Not** timeseries. · **MCP · READ · STANDARD**
- **`POST /affiliate/videos/list`** — the underlying listing endpoint, with the same affiliate/shop performance filters as `search_crm_affiliates`. · **API · READ · STANDARD**
- **`POST /timeseries/videos`** — *video sales data over time*: per-video performance strictly inside a date range. Use this for trend reports. API-only gap. · **API · READ · STANDARD**
- **`search_live_streams`** — searches creator live streams tied to the shop or its products. · **MCP · READ · STANDARD**
- **`POST /affiliate/lives/list`** — same data, direct API. Includes per-product GMV breakdown inside each live. · **API · READ · STANDARD**

## 5. Sample requests

- **`get_sample_funnel`** — tracks sample requests through their stages (requested → approved → shipped → delivered). Its own dedicated tool, not a `get_shop_stats` wrapper. · **MCP · READ · STANDARD**
- **`search_sample_requests`** — searches and filters incoming sample requests, returning the `apply_id` values you'll need to approve or reject. · **MCP · READ · STANDARD**
- **`POST /affiliate/samples/list`** — same data, direct API. Rich filters: status, handle, product, request date, approval date, performance filters, expiring-soon, source (Target Collab vs Open). · **API · READ · STANDARD**
- **`approve_samples`** — approves one or more sample requests. Commits the brand to shipping product. · **MCP · ACTION · STANDARD**
- **`POST /affiliate/samples/approve`** — same job, direct API. · **API · ACTION · STANDARD**
- **`reject_samples`** — rejects one or more sample requests. Sends a denial back to the creator. · **MCP · ACTION · STANDARD**
- **`POST /affiliate/samples/reject`** — same job, direct API. · **API · ACTION · STANDARD**

## 6. Messaging & inbox

- **`list_inbox`** — lists conversations in the Cruva inbox. · **MCP · READ · STANDARD**
- **`POST /affiliate/message/inbox`** — same data, direct API. Filterable by `ALL` / `UNREPLIED` / `READ` / `UNREAD`; opaque cursor pagination. · **API · READ · STANDARD**
- **`read_dms`** — reads the messages in a conversation. · **MCP · READ · STANDARD**
- **`POST /affiliate/message/list`** — same data, direct API. Returns the 20 most recent messages with a creator. · **API · READ · STANDARD**
- **`send_dm`** — sends a direct message from the brand to a creator. · **MCP · ACTION · STANDARD**
- **`POST /affiliate/message/dm`** — same job, direct API. Per the spec, US and UK only for now. · **API · ACTION · STANDARD**

## 7. Automations

- **`list_automations`** — lists the outreach automations (campaigns) on the account, with messages, invite details, audience filters, send-time window, and aggregate stats. **Read-only** — the full create/update/toggle/delete lifecycle is in the MCP too; see `cruva-mcp-reference.md` §7 and §7.1 below. · **MCP · READ · STANDARD**
- **`POST /automations/list`** — same data, direct API. Paginated; filter by status, message type, search string. · **API · READ · STANDARD**

### 7.1 Toggle (ACTION, both surfaces)

- **`toggle_automation`** — starts (`active`) or pauses (`stopped`) a campaign from the MCP. Present since the 2026-07-22 census; an earlier version of this file said the MCP had no toggle tool, which was wrong. Starting = live DMs to real creators, so it goes through the ACTION gate. · **MCP · ACTION · STANDARD**
- **`POST /automations/toggle`** — same job, direct API, by `campaign_id` — the keyed alternative for scheduled jobs. · **API · ACTION · STANDARD**

---

## 8. Social intelligence — single-creator deep dive (ENTERPRISE tag; **reachable on this account's key**)

- **`get_creator_data`** — full profile, audience, and performance for a single creator handle. Handle must match exactly (no fuzzy matching). · **MCP · READ · ENTERPRISE**
- **`POST /affiliate/marketplace/search`** — same data, direct API. Region-scoped (US/UK/MX/ES/DE/IE/IT/FR/BR/JP). **Needs a `handle`** — it is a lookup, not a browse, and 400s `"handle is required"` without one. Returns age band, bio, categories, `avg_commission_rate`, `brand_collaborations`. · **API · READ · ENTERPRISE**

## 9. Social intelligence — discover brands (ENTERPRISE tag; **reachable on this account's key**)

- **`search_marketplace_brands`** — searches brands across the wider TikTok Shop marketplace. *(**Corrected 2026-09-03 by live probe — see `CHANGELOG.md`.** `gmv` and `video_count` ARE windowed to the search's date range (30-day default). **`creator_count` is NOT** — it is the brand's cumulative attached roster and does not move with the window: a 7-day and a 30-day search on the same brand returned an identical 2,934 while GMV and videos both changed. The 2026-08-19 import claimed all three were windowed; it was right about two. So read `creator_count` as roster size and `video_count ÷ creator_count` as the share of that roster producing in-window.)* · **MCP · READ · ENTERPRISE**
- **`POST /intelligence/brands/search`** — same data, direct API. Returns brand-level GMV, views, creator count, video count, top category over a date range — **GMV/videos windowed, creator count cumulative, per the note above.** · **API · READ · ENTERPRISE**
- **`list_brand_creators`** — lists the creators driving revenue for a given brand, with full demographic profiles. · **MCP · READ · ENTERPRISE**
- **`POST /intelligence/brands/creators/list`** — same data, direct API. · **API · READ · ENTERPRISE**
- **`POST /intelligence/brands/videos/list`** — videos posted about a specific brand's products over a date range. No MCP equivalent — API-only gap. · **API · READ · ENTERPRISE**

## 10. Social intelligence — discover products (ENTERPRISE tag; **reachable on this account's key**)

- **`search_marketplace_products`** — searches products across the wider TikTok Shop marketplace. **Same split as `search_marketplace_brands` above: GMV/units/videos windowed, `creator_count` cumulative.** *(The creator-count half is verified on the brands tool; the products tool is assumed to match and is `[VERIFY]` until probed the same way.)* · **MCP · READ · ENTERPRISE**
- **`POST /intelligence/products/search`** — same data, direct API. Returns product-level GMV, units, views, creator count, video count, associated brand over a date range — **GMV/units/videos windowed; creator count cumulative per the note above.** · **API · READ · ENTERPRISE**
- **`list_product_creators`** — lists the creators driving revenue for a given product. · **MCP · READ · ENTERPRISE**
- **`POST /intelligence/products/creators/list`** — same data, direct API. · **API · READ · ENTERPRISE**
- **`POST /intelligence/products/videos/list`** — videos featuring a specific product over a date range. No MCP equivalent — API-only gap. · **API · READ · ENTERPRISE**

## 11. Social intelligence — slice by creator (ENTERPRISE tag; **reachable on this account's key**)

- **`list_creator_brands`** — given a creator, lists the brands they've driven revenue for. · **MCP · READ · ENTERPRISE**
- **`POST /intelligence/creators/brands/list`** — same data, direct API. · **API · READ · ENTERPRISE**
- **`list_creator_products`** — given a creator, lists the products they've driven revenue for. · **MCP · READ · ENTERPRISE**
- **`POST /intelligence/creators/products/list`** — same data, direct API. · **API · READ · ENTERPRISE**
- **`POST /intelligence/creators/videos/list`** — videos posted by a specific creator over a date range, optionally filtered by brand or product. No MCP equivalent — API-only gap. · **API · READ · ENTERPRISE**

## 12. Social intelligence — category search (ENTERPRISE tag; **reachable on this account's key**)

You can pull brands, products, and creators **filtered by TikTok Shop category** through the social intelligence layer. Both routes work:

- **`search_categories`** — searches product categories within the social intelligence layer. · **MCP · READ · ENTERPRISE**
- **API route** — pass the `category` parameter on the intelligence search endpoints. Confirmed working on `POST /intelligence/brands/search` (returns only brands whose `top_category` matches). The same `category` parameter is accepted on `POST /intelligence/products/search`. · **API · READ · ENTERPRISE**
  - **Category name must be exact.** Use TikTok Shop's canonical taxonomy string — for example `"Womenswear & Underwear"`, not `"Womenswear"`. Wrong casing or partial names return no matches.
  - No standalone "list all categories" endpoint is documented in the spec, so you need to know the canonical name up front. The MCP `search_categories` tool is the most likely source for that name list.

## 13. Targeting, paid & incentives — added after the 2026-08-12 live probe

Four families this file previously omitted. All **STANDARD** tier, all verified live.

**CRM groups & lists — who you can target**

- **`list_groups`** · `POST /groups/list` — groups with the `filters` payload that defines each one, including a `statuses[]` array over the lifecycle vocabulary (`Shipped`, `Content Pending`, `Posted`) and fields like `min_content_unfulfilled_days`, `min_days_messaged`, `replied`, `in_community`. This is what makes "which lifecycle stage has no group, so nothing can trigger off it" answerable. `creator_count` comes back as a **string**. · **MCP + API · READ · STANDARD**
- **`create_group` / `delete_group`** · `POST /groups/create`, `DELETE /groups/delete` — cap 200 groups/shop. Delete does **not** cascade: automations keep a dangling `group_id` and silently stop sending. · **ACTION · STANDARD**
- **`list_lists` / `get_list`** — uploaded or built creator rosters (handles or emails), enriched with follower/GMV/engagement stats. · **MCP · READ · STANDARD**
- **`get_outreach_filter_schema`** — the exact `outreach_filters` vocabulary for prospecting the platform-wide index. Call it before building any `new_affiliates` automation; note bucket arrays are silently DROPPED when over their caps (categories max 5, units_sold max 2, follower_ages max 2). · **MCP · READ · STANDARD**

**GMV Max & Spark — paid amplification (ad spend IS exposed)**

- **`list_gmv_max_campaigns`** · `POST /ads/campaigns` — needs a **nested** `date_range:{from,to}`. Returns per-campaign `ad_spend`/`ad_revenue`/`ad_roi`/`orders`/`cost_per_order`/`budget`/`roas_target`, plus shop `totals` with a prior-period `prev`. · **MCP + API · READ · STANDARD**
- **`list_gmv_max_creatives`** · `POST /ads/creatives` — takes **flat** `date_from`/`date_to` (it genuinely differs from the campaigns endpoint). Per-video impressions, clicks, CTR, conversion rate, 2s/6s view rates, ROI, CPA. · **MCP + API · READ · STANDARD**
- **`list_spark_codes`** · `POST /spark/list` — spark authorizations with windows, `expired` flag, resulting ad performance, and nested organic `video_data`. Dates are `MM/DD/YYYY` strings, not ISO. · **MCP + API · READ · STANDARD**

**Community — contests, retainers & creator payouts**

- **`list_community_campaigns`** · `POST /community/campaigns/list` — `campaign_type`, `budget`, `total_spent`, `creators_joined`, `require_approval`, `share_link`. · **MCP + API · READ · STANDARD**
- **`get_community_campaign`** · `POST /community/campaigns/get` — full config incl. tiers and join requirements. · **MCP + API · READ · STANDARD**
- **`get_community_balance`** · `POST /community/balance` — the payout wallet. **Read this alongside any budget**: a campaign can advertise a $5,000 budget while the wallet holds $0 with zero top-ups, in which case payouts are rejected and creators go unpaid. Budget is an intention; balance is the money. · **MCP + API · READ · STANDARD**
- **`get_community_stats`** · `POST /community/stats` — day series of community GMV/views/videos/spend. · **MCP + API · READ · STANDARD**
- **`list_campaign_participants`** — per-creator progress, paid state, and **`amount_owed`**. · **MCP + REST `/community/campaigns/participants` (2026-11-09) · READ · STANDARD**
- Write surface (gated): `create_community_campaign`, `update_community_campaign`, `set_community_campaign_status`, `set_campaign_participant_status`, `authorize_campaign_payout`, `record_manual_payout`. · **ACTION · STANDARD**

---

# Summary of API-only gaps

When the MCP doesn't cover a job, fall back to the raw API. The gaps are:

| Job | API endpoint | Tag |
|---|---|---|
| Affiliate sales **over time** (trends) | `POST /timeseries/affiliates` | READ · STANDARD |
| Video sales **over time** (trends) | `POST /timeseries/videos` | READ · STANDARD |
| Product sales **over time** (trends) | `POST /timeseries/products` | READ · STANDARD (**broken** — see api-notes) |

All three are READ. Two rows this table used to carry are no longer gaps (mcp-census 2026-08-28):
start/stop an automation is `toggle_automation` in the MCP (REST `POST /automations/toggle` is the
keyed equivalent), and the three marketplace video listings (`/intelligence/{creators,brands,products}/videos/list`)
are `list_marketplace_creator_videos` / `list_marketplace_brand_videos` /
`list_marketplace_product_videos` — see `cruva-mcp-reference.md` §7 and §10.

# Summary of MCP-only gaps (no REST equivalent — verified 404)

**Removed from this table 2026-11-09: campaign participants.** `POST /community/campaigns/participants` (body `{campaign_id}`) is a REST twin of `list_campaign_participants`, `amount_owed` included. See `cruva-api-endpoints.md`.

| Job | MCP tool | Why it matters |
|---|---|---|
| Videos/lives posted under a community campaign | `list_campaign_videos`, `list_campaign_lives` | — |

A REST-only client cannot answer these two. Route them through MCP.

**Removed from this table 2026-09-04: the sample funnel.** It was listed here as MCP-only on the
strength of a 404, but `POST /affiliate/samples/funnel` returns **200** and a richer payload than
the tool's prose — staged drop-off, per-status split, median days per step, and a pre-computed
biggest bottleneck. `/shop/sample-funnel` (the other path that was tried) is still 404. The one
part of the old claim that survives: it is still not reconstructible from `/shop/stats`, whose
sample keys count events rather than distinct creators. See `cruva-api-reference.md` §17.
