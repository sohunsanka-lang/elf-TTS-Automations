# Cruva MCP Tool Reference

> Freshness: verified 2026-08-28 · method: mcp-census · scope: full tool inventory (101 tools) diffed against the live Cruva MCP connector — existence and grouping only; §§1–13 carry their own live-probe vintage where a real call confirmed behavior (see §10, §11, §12), and §14 is census-confirmed existence with docs-only detail. Per [`../FRESHNESS.md`](../FRESHNESS.md) §9, an `mcp-census` stamp licenses existence claims only — it does not license a claim about what a tool's response contains.

**This file is the single canonical MCP tool inventory** — when any other doc in this folder
(including `cruva-tools-reference.md`) disagrees with it about which tools exist, this file wins,
and the live tool list in your session wins over this file. Staleness rules, the census procedure,
and the write-back duty live in [`../FRESHNESS.md`](../FRESHNESS.md).

History: 2026-07-22 live verification against the Cruva Overcast MCP found 58 tools (earlier
doc-only versions listed ~24 and misnamed `search_crm_affiliates` as `search_affiliates`). A
2026-08-19 census run in a sibling client repo found 91 — 35 new — but was never backported here.
The 2026-08-28 census against the demo-account connector found **101**: every earlier tool still
present, no renames, and 30 not yet documented in this file (§14) — email campaigns, sender
identity, Meta ads, lookalike search, workflows, creator tags, and six miscellaneous reads.
Re-verify ACTION tools against the live server before wiring them into a skill.

## How to read this file

- **READ** = the tool only retrieves or views data. Safe to run any time.
- **ACTION** = the tool changes something in the real business (approving, rejecting, sending
  messages, creating/starting automations, or anything that touches live creators or accounts).
  ACTION tools require explicit human confirmation before they run — never default-on.
- **ACTION — DESTRUCTIVE** = irreversible with real cost (shipping product, final rejections).
  These require the user to name the exact items being acted on, not just a vague go-ahead.

Account scope gotcha: this MCP is the **Overcast** Cruva account. It is a different shop/creator
scope than the REST API side — always run `list_shops` first rather than assuming a client
is visible here.

---

## 1. Shop, performance & reference data

- **`list_shops`** — Lists the TikTok shops connected to this Cruva account. Run this first; nearly every other tool needs a `shop_id` from it. **READ**
- **`get_shop_stats`** — Top-level performance numbers for a shop (sales, orders, creator activity). **READ**
- **`get_performance_score`** — The shop's TikTok performance score, 0–5. Scores below 3.5 restrict DM sending. A missing score is normal — TikTok only assigns one past certain volume thresholds, so most small/mid shops don't have one. **READ**
- **`get_creator_tiers`** — The fixed L1–L7 creator tiers, based on platform-wide 30-day affiliate GMV: L1 $0–5K · L2 $5K–25K · L3 $25K–60K · L4 $60K–150K · L5 $150K–400K · L6 $400K–1.5M · L7 $1.5M+. Map "L2+"-style asks straight to GMV bounds; never ask the user to define tiers. **READ**
- **`get_current_date`** — Server's current date. Call before building any relative date range ("last 30 days") — don't assume the year. **READ**

## 2. Sample operations

- **`get_sample_funnel`** — Six-stage funnel of distinct creators: reached → new sample requests → approved → awaiting content → posted → sales. Scope by date range and/or product. The go-to leak diagnostic (lots of reach but few requests = DM/CTA problem; approvals but no posts = follow-through gap). **Not MCP-only** — `POST /affiliate/samples/funnel` returns the same subject matter over REST with more structure (corrected 2026-09-04, see `CHANGELOG.md`). **READ**
- **`search_sample_requests`** — Searches/filters incoming sample requests; rows carry the `apply_id`s that approve/reject need. **READ**
- **`approve_samples`** — Approves sample requests → the shop ships physical product at its own expense. No undo. Only call with explicit user instruction naming the specific `apply_id`s (or an exact reviewed set). **ACTION — DESTRUCTIVE**
- **`reject_samples`** — Permanently rejects sample requests; the creator gets a final denial. No undo. Same explicit-instruction bar as approve. **ACTION — DESTRUCTIVE**

## 3. Creator data & analysis

- **`get_creator_data`** — Profile, audience, and performance data for a specific creator. **READ**
- **`get_affiliate_data`** — Performance data for the shop's affiliates. **READ**
- **`search_crm_affiliates`** — Searches creators already affiliated with the shop (the CRM). *(Previously misdocumented here as `search_affiliates`.)* **READ**
- **`search_videos`** — Searches creator videos tied to the shop/products. Supports CSV export. **READ**
- **`search_live_streams`** — Searches affiliate live streams with performance metrics. GMV means three different things here — live GMV (`min_gmv`), the creator's GMV with *this shop* (`shop_min/max_gmv`), and platform-wide affiliate GMV (`affiliate_min/max_gmv`); clarify which before filtering. L1–L7 tier asks map to the affiliate bounds. **READ**

## 4. Messaging & inbox

- **`list_inbox`** — Inbox conversations with unread counts. US and UK shops only; token-based pagination (follow `next_page_token`). **READ**
- **`read_dms`** — Reads the messages in a conversation. **READ**
- **`send_dm`** — Sends a DM to a creator from the brand's account. **ACTION**

## 5. Lists (uploaded/built creator rosters)

Lists are named rosters of creator handles, used as automation audiences (`outreach_audience: "list"`).

- **`create_list`** — Creates a list from creator handles. **ACTION** (writes to the account, but doesn't contact anyone)
- **`ai_search_creators`** — AI-driven creator search over the platform index. **READ**
- **`create_list_from_ai_search`** — Builds a list from an AI creator search. **ACTION**
- **`create_list_from_brand`** / **`create_list_from_product`** — Builds a list from a brand's or product's social intelligence (e.g. creators already selling a competitor). **ACTION**
- **`list_lists`** / **`get_list`** — Enumerate lists / fetch one list's contents. **READ**
- **`merge_lists`** — Merges lists into one. **ACTION**
- **`remove_from_list`** / **`delete_list`** — Remove handles / delete a list. **ACTION**

## 6. CRM groups (segments of the shop's EXISTING creators)

Groups segment creators **already affiliated with the shop**. They are NOT for prospecting — any
"reach out to / find / recruit [type of] creators" request goes through automations with
`outreach_audience: "new_affiliates"` instead (groups can't see those creators). Group filter fields
are shop-scoped (GMV driven *for this shop*, days since last post/live/message/reply, etc.), and
where names collide with outreach filters (`min_gmv`) the meaning differs.

- **`create_group`** — Creates a CRM group from filters (needs ≥1 filter or it matches nobody). **ACTION**
- **`list_groups`** — Lists the shop's groups. **READ**
- **`delete_group`** — Deletes a group. **ACTION**

## 7. Outreach automations (DM/invite campaigns)

The big addition: full campaign lifecycle from the MCP.

- **`list_automations`** — Lists campaigns with stats (messages sent/remaining, replies, sample requests, videos posted, affiliate GMV); filter/sort by status, type, any stat. Listing does NOT trigger anything. **READ**
- **`create_automation`** — Creates an outreach campaign. Key semantics:
  - `message_type`: `dm`, `invite`, or `invite+dm`.
  - `outreach_audience`: **`new_affiliates`** = platform-wide prospecting (the DEFAULT for any recruit/reach-out request) narrowed by `outreach_filters`; **`groups`** = existing CRM contacts (needs `group_id`); **`list`** = an uploaded roster by title.
  - `dm_messages`: max **5** sequenced messages (TikTok blocks after 5 unanswered).
  - Supports daily send caps, send-time windows, and exclusion of other lists/groups/automations.
  - Defaults to `status: "stopped"` — creating is safe-ish, but setting `status: "active"` starts real outreach. **ACTION**
- **`update_automation`** — PARTIAL update (only passed fields change; `dm_messages` replaces the whole sequence; `{}` clears time/daily limits). Read the campaign via `list_automations` first. **ACTION**
- **`toggle_automation`** — Starts (`active`) or pauses (`stopped`) a campaign. Starting = live DMs to real creators. **ACTION**
- **`delete_automation`** — Deletes a campaign. **ACTION**
- **`list_automation_categories`** — The 25 exact category strings `outreach_filters.categories` accepts (Beauty & Personal Care, Pet Supplies, Health, …). Global, no shop needed. **READ**
- **`get_outreach_filter_schema`** — The full `new_affiliates` filter vocabulary. Call BEFORE building `outreach_filters`. Highlights: numeric bounds for followers, 30d affiliate GMV (`min_gmv`/`max_gmv` — tier basis), live GMV, engagement %, avg views, post rate, promotion performance score (0–5), content quality (0–100); bucket arrays for categories (max 5), units_sold (max 2), follower_ages (max 2), language, gender; free-form appearance/demographic arrays. **Gotchas:** over-cap bucket arrays are silently dropped by the audience estimator; the legacy `gmv_ranges` bucket filters are deprecated — always use numeric bounds. **READ**

## 8. Creator briefs (Growth plan)

Shareable landing pages of example videos, hooks, and do/don't guidelines — drop the brief's link
into an automation's invite/DM. Max 50 per shop.

- **`create_creator_brief`** — Creates a brief. Types: `static` + `manual` (you pick the TikTok video URLs), `static` + `auto` (shop's current top videos per sourcing rules), or `dynamic` (page auto-generates per product the creator picks). **ACTION**
- **`update_creator_brief`** — Partial update; the public link stays the same, so automations already sending it keep working (page updates in place). **ACTION**
- **`list_creator_briefs`** — Lists briefs with shareable links and view counts. **READ**
- **`delete_creator_brief`** — Deletes a brief. **ACTION**

## 9. Product & brand data (the shop's own catalog)

- **`search_brand_products`** — Searches the shop's product catalog. **READ**
- **`list_brand_creators`** — Creators associated with a given brand. **READ**
- **`list_product_creators`** — Creators associated with a given product. **READ**

## 10. Marketplace intelligence (across TikTok Shop, not just this shop)

- **`search_categories`** — Searches TikTok Shop product categories. *(Imported finding, 2026-08-19 —
  not yet re-verified against this repo's own shops, see `CHANGELOG.md`: on an off-taxonomy term it
  does NOT return empty. It silently fuzzy-matches to an unrelated category with no low-confidence
  signal — a wrong cohort and a missing cohort look identical downstream. Sanity-check the resolved
  category name against what you asked for before scoping any search off it.)* **READ**
- **`search_marketplace_brands`** / **`search_marketplace_products`** — Search brands/products across the wider marketplace (competitor discovery). **READ**
- **`list_creator_brands`** / **`list_creator_products`** — Brands/products a given creator promotes. **READ**
- **`list_marketplace_brand_videos`** — Trending videos for any brand (or one of its products): per-video GMV, views, likes, comments, link, product. 180-day max lookback, 9 regions, CSV export up to 50k rows. The competitor-creative data source. **READ**
- **`list_marketplace_creator_videos`** — Same per-video data, scoped to a creator. **READ**
- **`list_marketplace_product_videos`** — Same per-video data, scoped to a marketplace product. **READ**

## 11. GMV Max & Spark (paid amplification)

- **`list_gmv_max_campaigns`** — GMV Max campaigns for the shop, with `ad_spend`, `ad_revenue`, `ad_roi`, `orders`, `cost_per_order`, `budget`, `roas_target` and `operation_status`, **plus shop-level `totals` carrying a prior-period `prev`** — i.e. a period-over-period ROI delta for free. **READ**
- **`list_gmv_max_creatives`** — The creatives inside GMV Max campaigns, with performance. Basis of the weekly creative-fatigue audit. Per-video: `ad_spend`, `gross_revenue`, `roi`, `cpa`, `impressions`, `clicks`, `click_rate`, `conversion_rate`, `view_rate_2s`/`_6s`, `view_count`, `status`. **READ**
- **`list_spark_codes`** — Spark codes creators have shared with the shop: the code, authorization window (`auth_start_time`/`auth_end_time`), `expired` flag, ad status, ad performance (`ad_spend`, `gross_revenue`, `roi`, `cpa`), and a nested `video_data` object with the video's organic stats. Use for spark coverage and expiring-authorization checks. **READ**

> **These three tools mean ad spend IS exposed.** Any skill or playbook asserting that Cruva
> gives no ad-spend/attribution data (and therefore that Layer 5 of the diagnostic framework is
> uncomputable) is out of date — verified live 2026-08-12.

## 12. Community — contests, retainers & creator payouts

The incentive layer. Creators opt in through a public `share_link`; payouts are drawn from a
Stripe-funded wallet that is **separate from a campaign's stated budget**.

- **`list_community_campaigns`** — All campaigns with `campaign_type` (`race` | `contest` | `leaderboard` | `bingo` | `sweepstakes` | `retainer`), `status`, `budget`, `total_spent`, `total_gmv`, `creators_joined`/`creators_applied`, `require_approval` (invite-only), and `share_link`. **READ**
- **`get_community_campaign`** — One campaign's full config: tiers, payout terms, join requirements, guidelines, reminders. **READ**
- **`get_community_balance`** — The payout wallet: `balance`, top-ups (`total_charges`/`charges_count`), payouts sent (`total_transfers`/`transfers_count`). **The funding check.** A campaign can advertise a $5,000 budget while the wallet holds $0 with zero top-ups; payouts are then rejected and creators go unpaid. Budget is an intention, balance is the money — always read both. **READ**
- **`get_community_stats`** — Day series of community GMV, views, videos and spend, scoped to one campaign or the whole program. **READ**
- **`list_campaign_participants`** — Creators in a campaign with progress, payment state and **`amount_owed`**. REST equivalent: `POST /community/campaigns/participants` with `{campaign_id}` (confirmed 2026-11-09; the earlier "MCP-only" note probed the wrong `/participants/list` path). **READ**
- **`list_campaign_videos`** / **`list_campaign_lives`** — Content posted under a campaign. REST equivalents: `POST /community/campaigns/videos` and `/community/campaigns/lives` with `{campaign_id}` (confirmed 2026-11-09). **READ**
- Write surface (gated, never default-on): `create_community_campaign`, `update_community_campaign`, `set_community_campaign_status`, `delete_community_campaign`, `set_campaign_participant_status`, `authorize_campaign_payout`, `record_manual_payout`. **ACTION**

## 13. Help center

- **`search_help_center`** / **`read_help_article`** — Search and read Cruva's help articles for product behavior questions. **READ**

## 14. Census-confirmed additions (2026-08-28) — existence verified, detail docs-only

These 30 tools are present on the live connector (mcp-census 2026-08-28) but have not been
exercised from this repo. Names and grouping are confirmed; parameters, response shapes, and tier
gating below are taken from the tools' own descriptions and input schemas, not from a call — verify
with a live call (and upgrade the entry) before a skill depends on one. Twenty of them (§§14a–14e)
were first censused in a sibling client repo on 2026-08-19 and never backported; the ten in
§§14f–14g (workflows, tags) are new since that census and are documented nowhere else. READ/ACTION
tags follow the descriptions; confirm before any ACTION use.

### 14a. Email campaigns

- **`list_email_campaigns`** — Email campaigns with subject, body preview, sender emails, CC, audience, daily limit, and send stats; `campaign_id` turns on the full HTML body. **READ**
- **`create_email_campaign`** — Creates an email outreach campaign from linked sender emails (max 10, rotated; 60/day each by default, 150 max). Same audience rules as `create_automation` (`new_affiliates` default, `groups`, or `list` ≤10 lists); only creators with a known email receive anything. Defaults to `status: "stopped"`. **ACTION**
- **`update_email_campaign`** / **`toggle_email_campaign`** / **`delete_email_campaign`** — Edit, start/stop, and delete. Starting sends real email; delete is permanent (stop or archive to keep stats). **ACTION**

### 14b. Sender identity

- **`list_sender_emails`** — Linked mailboxes (Gmail/Outlook/SMTP/`ses`) and custom sending domains with verification state. Read before any email campaign. **READ**
- **`create_custom_sender_email`** — Mints an address on a shop domain that is already DNS-verified in the dashboard (`local_part` + `domain`, optional display name); verification itself cannot be done via API. **ACTION**
- **`update_sender_name`** — Changes a sender's From display name. **ACTION**

### 14c. Meta ads (Cruva-pushed partnership ads only)

Scope caveat from the descriptions: these cover **only ads pushed from Cruva** (Meta Ads programs
and licensed content), not the brand's whole Meta account; entities never pushed through Cruva show
as raw ids with null names, and `purchase_value` is Pixel/CAPI-attributed so TikTok Shop sales
don't appear. Metrics come from a daily ClickHouse mirror, summed over the window.

- **`list_meta_programs`** — Joinable creator programs (join URL, approval mode, payout cadence, commission rules) with member counts, pushed-ad spend/sales/ROAS, and creator earnings paid/pending. **READ**
- **`list_meta_program_creators`** — Program memberships per creator: status, commission, earnings paid, `ads_count`, linked Instagram usernames. Live Meta whitelisting status is NOT included. **READ**
- **`list_meta_ad_campaigns`** / **`list_meta_ad_sets`** / **`list_meta_ads`** — Campaign → ad set → ad drill-down with spend, impressions, clicks, CTR, purchases, purchase value, ROAS, cost per purchase; ads map back to the source TikTok video and creator. CSV export available. **READ**

### 14d. Lookalike search

- **`lookalike_search_creators`** — Creator search seeded from up to 25 example handles instead of a text phrase; the seed vector already encodes niche and style, so pass only non-content constraints (numeric thresholds, `only_emails`) as filters. **READ**
- **`create_list_from_lookalike`** — Saves every lookalike match as a list (max 10,000) for an automation. **ACTION**

### 14e. Miscellaneous reads

- **`find_list`** — Resolves a list name to its `list_id` (exact, case-insensitive; suggests near matches on a miss). Every list tool and audience is keyed by id. **READ**
- **`list_outreach_logs`** — Per-message activity log across DM/invite automations and email campaigns: handle, campaign, channel, timestamp, error. Answers "did campaign X message @handle" and "what is failing on Y". **READ**
- **`search_brand_skus`** — SKU-level catalog search (price, COGS, stock per variant) or per-SKU timeseries performance over a date range. **READ**
- **`search_refundable_sample_requests`** — Refundable samples (creator buys, brand refunds after posting): reduced status set, refund fields, SKU detail, commission offered. Period totals belong to `get_shop_stats`' refundable stat keys. **READ**
- **`search_slideshows`** — (REST renamed 2026-11-09: `/affiliate/carousels/list` + `/timeseries/carousels`; the old `slideshows` paths still answer as aliases. The MCP tool name may follow.) TikTok photo-mode posts, tracked separately from videos (a slideshow never appears in `search_videos`). Lifetime list or date-window timeseries. **READ**
- **`get_creator_tags`** — See §14g. **READ**

### 14f. Workflows (trigger-driven creator journeys)

A workflow is a trigger (`creator_matches` or `recurring`) plus a step graph (≤200 steps, validated
server-side, no cycles). An active workflow messages creators on an hourly tick, so it is the one
ACTION surface here that keeps acting after you walk away. Activation is Scale-plan gated.

- **`list_workflows`** — Name, id, status, trigger type, step count, creators entered; `search`, `page_size` ≤100. **READ**
- **`get_workflow`** — One workflow's full trigger and ordered step graph; the shape `create_workflow` accepts, so this is also how you duplicate one. **READ**
- **`create_workflow`** — `name`, `trigger`, `steps`, optional `description`; defaults to `status: "paused"`. Create paused and let a human activate from the dashboard. **ACTION**
- **`toggle_workflow`** — `active` starts hourly creator messaging (requires Scale plan); `paused` stops it. **ACTION**
- **`delete_workflow`** — Stops it for every creator; not undoable. **ACTION — DESTRUCTIVE**

**Confirmed schema, 2026-08-28 (a reference demo shop):** the MCP's
`get_workflow` returns a human-readable summary, not raw JSON, which made config keys look
ambiguous when probed through the MCP alone. The real graph schema was recovered directly from
Cruva's REST API (`https://api.cruva.com/v1`, headers `x-api-key` + `x-shop-id`, same key that
works for every other REST call in this doc):

- `POST /workflows/list` — paginated summary list (name, status, step_count, trigger_type, …).
- `POST /workflows/get {shop_id, workflow_id}` — the **raw graph**: `trigger` + `steps[]`, exact
  keys below.
- `POST /workflows/create {shop_id, name, description (<=500 chars), status, trigger, steps}` —
  `201` with `{workflow_id, ...}`. Rejects unknown step *types* (`400 Unknown step type: <x>`),
  but a step's `config` accepts any keys — wrong ones are silently stored, so always read back.
- `POST /workflows/toggle {shop_id, workflow_id, status}`, `DELETE /workflows/delete
  {shop_id, workflow_id}`.

**Confirmed graph vocabulary (camelCase, verified round-trip via create→get):**

```json
{"trigger": {"type": "creator_matches",
             "config": {"conditions": [
               {"field": "sample_request_status", "operator": "is", "value": ["Shipped"], "timeframeDays": null},
               {"field": "gmv", "operator": "gte", "value": 500, "timeframeDays": 30}
             ], "match": "AND"},
             "next": "s1"},
 "steps": [
  {"id": "s1", "type": "wait",        "config": {"amount": 7, "unit": "days"}, "next": "s2"},
  {"id": "s2", "type": "condition",   "config": {"conditions": [...], "match": "AND"},
                                      "next": null, "branches": {"onTrue": "s3", "onFalse": "s4"}},
  {"id": "s3", "type": "send_dm",     "config": {"messageItems": [{"type": "message", "content": "..."}]}, "next": "s5"},
  {"id": "s4", "type": "wait_until",  "config": {"conditions": [...], "match": "AND",
                                      "timeout": {"amount": 5, "unit": "days"} },  // or null = wait indefinitely
                                      "next": "s5"},
  {"id": "s5", "type": "add_to_list", "config": {"listId": 94586, "listTitle": "Blacklist - Do not sample again"}, "next": "s6"},
  {"id": "s6", "type": "exit",        "config": {}, "next": null}
 ]}
```

- **`match`**: `"AND"` or `"OR"` combines multiple items in one `conditions[]` array (present on
  trigger config, `condition` step config, and `wait_until` step config — same shape everywhere).
- **`timeframeDays`**: integer or `null`, sits on each condition item (not on the array). This is
  the "(last N days)" window that the MCP tool's config vocabulary could not set.
- **`wait_until.timeout`**: `{amount, unit}` or `null` (waits indefinitely until the condition
  matches). Confirmed distinct from a plain `wait` step.
- **Condition fields confirmed live**, matching the Help Center's own list (see
  `search_help_center("workflows")` → `/help-center/crm-automations/workflows`):
  `sample_request_status` (`is` / `is_none_of`, value = array of statuses — To Review, Ready to
  Ship, Shipped, Content Pending, Posted, Overdue, Expired, Cancelled, Rejected, Ignored),
  `sampled_products` (`is_any` / `is_not` / presumably `is_all` / `is_only`, value = array of
  product ids), `gmv` (`gte`/`lte`, shop GMV), `posts` (`gte`/`lte`, shop posts), `in_list`
  (`is_in`, value = **list id as an int**, optional `valueLabel` for display), `in_group`
  (`is_in`, value = **group id as a string**), `replied` (`is`, value = **boolean**, not "Yes"/"No"
  — the MCP-summary rendering shows "Yes"/"No" but the wire value is `true`/`false`).
- `add_to_list.config` = `{listId: <int>, listTitle: <string, display only>}` — confirmed from a
  live template's raw JSON (not just probing).
- `send_dm.config.messageItems[]` items: `{"type": "message", "content": "..."}` confirmed;
  `{"type": "image", "url": "..."}` accepted by create (renders as an item in `get_workflow`'s
  MCP summary) but the exact upload/asset-reference mechanism for a real image was not probed.
- `send_email.config` = `{emails: [<sender_internal_id>], subject: <string>, emailBody:
  <string>}` — confirmed live from the "Post reminder" template. `emails` holds **internal sender
  ids**, not plain email address strings — there is no REST/MCP endpoint found that lists sender
  emails alongside their internal ids (`list_sender_emails` MCP tool shows the addresses but not
  ids; several plausible REST paths for this all 404). Only one sender id
  (`696ee7fb969710954a5c8afc`) was observed in use across the reference demo shop's own templates; to target a
  specific mailbox, create/send one real email campaign from that mailbox in the dashboard first,
  then reuse whatever id shows up, or just build the `send_email` step in the builder UI and copy
  the resulting id via `workflows/get`.
- **No update endpoint.** `PUT/POST /workflows/update`, `/workflows/edit`, and `PUT
  /workflows/<id>` all 404. Editing an existing workflow's steps via the API means `DELETE
  /workflows/delete` then `POST /workflows/create` a replacement — there is no way to patch a
  live graph in place through this surface (the dashboard builder can, obviously).
- `send_tc_dm` (Target Collab invite + DM) full config confirmed from a live template:
  `{inviteTitle, inviteMessage, products: [{id, commission, ...}], contactEmail, expire,
  expirePeriod, freeSamples, autoApproveRequests, contentType, inviteExpirationType,
  autoResolveConflicts, autoResolveConflictsNotAccepted, messageItems: [{type:"invite_card",
  content:""}, {type:"message", content:"..."}]}`. Not used in the 2026-08-28 a reference demo shop pack
  (DM-only by request) but ready to reuse.
- **Groups** (`POST /groups/create {shop_id, title, filters}`) share the Help Center's field
  names directly: `min_gmv`/`max_gmv` (shop GMV), `min_med_gmv_revenue`/`max_med_gmv_revenue`
  (30d platform-wide affiliate GMV — the tier basis), `min_post_rate`, `min_videos`/`max_videos`,
  `min_content_unfulfilled_days`, `previously_worked_with` (bool), `statuses` (sample-status
  array), `products`/`exclude_products`/`posted_products`, `replied` (bool), `include_tags`/
  `exclude_tags`, `min_days_messaged`/`min_days_replied`, etc. **Shop-wide cap: 200 groups** —
  `groups/create` 403s past that with `"Limit reached. You can only create 200 groups per shop."`
  once hit (the reference demo shop's demo account already carries 225 groups from prior testing, so new
  groups there need an old one deleted first; lists have no such cap and were used instead for
  the 2026-08-28 pack).
- `POST /lists/create {shop_id, title, handles: [...]}` requires a **non-empty** handles array —
  there's no way to create an empty list via this endpoint; seed it with at least one real handle.

**Still unconfirmed:** `sampled_products` operators beyond `is_any`/`is_not` (Help Center lists
`is_all`/`is_only` too); the real image-upload flow for a `send_dm` image item.

**Confirmed `sample_request_status` wire values** (from a live `affiliate/samples/list` pull and
existing groups' raw filters, 2026-08-28): `To Review`, `Ready to Ship`, `Shipped`, `Content
Pending`, `Posted`, `Overdue`, `Rejected`, `Expired`, `Canceled` (**one L** — the Help Center
article spells it "Cancelled," which has never been observed as an actual wire value), `Ignored`,
`No Request`. Cruva syncs these from TikTok Seller Center every 2-5 hours; a creator progresses
through most of this pipeline on its own, independent of any workflow.

**Structural bug pattern found in Cruva's own starter templates, 2026-08-28:** "Sample to First
Sale" and "Sample Follow-Through" both have a `wait_until` step whose `next` goes straight to a
status-dependent `send_dm`/`add_to_list` with no re-check condition in between. Since
`wait_until` releases on EITHER a condition match OR its timeout, this treats a timeout as
unconditional success — e.g. sending "your product is on the way!" to a creator whose sample
never actually shipped. An OR-condition `wait_until` (e.g. `replied` OR `sample_request_status`)
has a second failure mode: a re-check that only re-tests one of the two OR'd fields silently
misses anyone who progressed via the other one. Full guardrails, a vendored validator, and the
confirmed condition vocabulary now live at
a `cruva-workflow-builder` skill in the source library (not transplanted here) — run
`engine/validate_workflow.py` on any workflow (local payload or `--workflow-id`) before trusting
it, including workflows you didn't build yourself.

Never activate from MCP or REST without a human review; `toggle`/`/workflows/toggle` to `active`
needs Scale plan and starts hourly (per Help Center: on-tick) creator messaging.

### 14g. Creator tags (CRM labels)

- **`list_tags`** — The shop's tags with creator counts. Read before tagging: spellings are case-sensitive, so `VIP` and `vip` are two tags. **READ**
- **`get_creator_tags`** — Tags on one creator, by handle. **READ**
- **`tag_creators`** — Adds tags (1–60 chars each) to up to 10,000 handles; idempotent; creators must already be in the CRM and unknown handles are reported back, not guessed. **ACTION** (writes to the account, contacts nobody)
- **`untag_creators`** — Removes tags from specific creators. **ACTION**
- **`delete_tag`** — Removes a tag from every creator in the shop. **ACTION — DESTRUCTIVE**

---

## 15. TikTok Shop Seller MCP (through Cruva)

The Cruva connector also carries TikTok's own Seller MCP for shops TikTok has whitelisted:
`tiktok_shop_tools` (list a shop's TikTok tools, or one tool's schema), `tiktok_shop_call` (call one
by TikTok's name) and the `tiktok_shop_mcp_*` wrappers. All are **READ** today, but treat
`seller_get_sample_request_deeplink` as an **ACTION**: it creates a link a creator can use. Which tools a shop
gets is set by TikTok per shop (50, 58 or 141 seen on 2026-12-06), so list first. The tool list,
tiers, gaps and gotchas live in [`tiktok-seller-mcp.md`](tiktok-seller-mcp.md).
