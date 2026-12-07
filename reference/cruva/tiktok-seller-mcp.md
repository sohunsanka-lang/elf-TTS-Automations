# TikTok Shop Seller MCP (through Cruva)

> Freshness: verified 2026-12-06 · method: live-probe · scope: tool catalogs read on three whitelisted shops (50, 58 and 141 tools) through the Cruva connector, and read-only calls to every core-tier tool except the three that need a creator Open ID (see "What it does not have") and `seller_get_sample_request_deeplink` (not called, it creates a link); `search_operation_history` was called and timed out. No write tool exists on any of the three shops (probed 2026-12-06). Buyer-PII tools on the 141 tier were not called.

TikTok's own Seller MCP, reached through the Cruva MCP connector. It is a separate surface from
Cruva's own tools: TikTok decides which tools a shop gets, TikTok's data comes back unchanged, and
TikTok changes it on its own schedule. Read this file for what the surface can read, how to call it,
and what breaks. Cruva's own tools stay in [`cruva-mcp-reference.md`](cruva-mcp-reference.md).

## How to reach it

- **The shop must be whitelisted by TikTok** and connected in Cruva under Integrations, then TikTok
  Shop AI tools. An unconnected shop answers "TikTok's Seller MCP isn't connected for this shop."
- **List first.** `tiktok_shop_tools(shop_id)` returns the tools this shop has. With `tool_name` it
  returns that tool's full input schema. The tool set differs per shop, so never assume one shop's
  list holds for another.
- **Two ways to call.**
  - `tiktok_shop_call(shop_id, tool_name, arguments)` calls any tool the shop has, by TikTok's own
    name. It is the only route to tools Cruva has not wrapped, which today is every 141-tier extra.
  - `tiktok_shop_mcp_<name>` wrappers exist for the core and ACC tools. Some wrapper names differ from
    TikTok's names (table below).
- **Cruva labels overlap.** Each wrapper's description says either "Cruva has no equivalent tool" or
  "Fallback for Cruva's `<tool>`: use that first". Follow the label: Cruva's tool first where one exists.
- **Every tool is a read** on all three shops probed. Some send a request body (search tools), which
  changes nothing.

## Access tiers

A shop gets one of these sets. Tier names are ours, not TikTok's.

| Tier | Tools | What it adds |
|---|---|---|
| Core | 50 | Shop, product, SKU, video and LIVE analytics; market bestseller lists; Shop Performance Score (SPS); off-site (pixel) sales; open and target collaboration; samples; creator marketplace search; affiliate orders; TikTok campaigns |
| Core + ACC | 58 | 7 ACC audience tools (`get_acc_*`) and `get_registered_campaign_counts`. `get_acc_brands` returned an empty list (probed 2026-12-06), so ACC needs a brand authorized by TikTok before the other six return data |
| Full | 141 | 83 operations tools: finance, inventory and FBT, listings and SEO, opportunities, promotions and coupons, SKPP, orders and packages, returns and after-sales, buyer chat. Reached only through `tiktok_shop_call` |

Record which tier each client shop has in that client's own notes, not here.

## Core tools (50), all READ

| Area | Tools | What they return |
|---|---|---|
| Shop | `get_shop_performance`, `get_shop_performance_per_hour` | GMV by channel (creator, seller) and format (video, LIVE, product card), direct vs indirect, shop tab and search. Hourly for any day in the last 30, today included |
| Products and SKUs | `get_shop_product_performance_list`, `_detail`, `get_shop_sku_performance_list`, `_detail` | Per product: total, seller video, seller LIVE, product card, affiliate video, affiliate LIVE and shop tab GMV, with impressions, CTR, add-to-cart and click-to-order rates. Per SKU: GMV, orders, units |
| Videos | `get_shop_video_performance_overview`, `_list`, `_details`, `get_shop_video_product_performance_list` | Views, GPM, CTR, finish rate, video-to-LIVE clicks, advertisable flag, products and daily sales per video |
| LIVE | `get_shop_live_performance_overview`, `_list`, `get_shop_live_minute_performance`, `get_shop_live_products_performance_list` | Session GMV, AOV, engagement rates; minute-level viewers, product clicks and GMV (official account, after the session ends); per-product results inside a session |
| Market | `get_bestselling_creators`, `_products`, `_videos`, `_live_sessions` | Top 100 in the market by GMV range for 1, 7 or 30 days. Market-wide, not the shop's own rank |
| Shop health (SPS) | `get_sps_overview`, `get_sps_metrics`, `get_sps_metric_diagnosis`, `get_sps_metric_problem_details`, `get_sps_metric_top_items` | Score, tier, peer percentile and dimension weights; each metric (NRR, NBFR, SFCR, OTDR, AHT, IM_DSAT) with excellent and poor thresholds; benchmark and trend for one metric; the orders or chats behind it; the products or carriers driving it |
| Off-site | `get_shop_off_site_pixels`, `get_off_site_performance_overview`, `_details`, `get_off_site_audience_insights` | Weekly GMV that TikTok content drove off TikTok (through the shop's pixel, for example on Shopify) vs TikTok Shop GMV, effect rate, the videos, LIVEs and products behind it, and buyer splits |
| Open collaboration | `get_open_collaboration_settings`, `search_open_collaboration`, `get_open_collaboration_sample_rules`, `get_open_collaboration_creator_content_detail` | Auto-add setting; commission, creators showcasing and creators posting per product; free-sample thresholds and quota; creators and content counts per product |
| Target collaboration | `search_target_collaborations`, `query_target_collaboration_detail`, `query_creator_promotion_details_in_target_collaboration`, `check_target_collaboration_conflicts` | Every invite with counts; each invited creator's status and commission per product; one creator's results in an invite; which existing invites conflict with a new creator and product pair |
| Samples | `seller_search_sample_applications`, `seller_search_sample_applications_fulfillments`, `seller_get_sample_request_deeplink` | Requests by status with creator GMV, followers, fulfillment rate and expiry; the exact video or LIVE a sample produced with views and paid orders; a deeplink to a product's sample request page |
| Creators | `seller_search_creator_on_marketplace`, `get_seller_search_creator_marketplace_advanced_filters`, `get_marketplace_creator_performance`, `seller_search_affiliate_open_collaboration_product` | Marketplace search with TikTok's own filters (not invited in 90 days, post rate, fast growing, agency managed, demographics); Category Pro and language options; one creator's profile; any brand's open-collab products by keyword, commission and price |
| Affiliate orders | `search_seller_affiliate_orders` | Each affiliate order line: creator, content id, commission rate and model, estimated vs actual commission, co-funded bonus, Shop Ads commission, return flag, settlement status. Up to 3 months per request |
| Campaigns | `list_registered_campaign`, `get_shop_campaign`, `get_livestream_campaign`, `get_short_video_campaign` | TikTok campaigns the shop joined, with terms, fees, benefits and agreement status |
| Other | `get_engagement_task_performances`, `search_operation_history`, `list_authorized_shops` | Buyer-messaging task results; audit log of MCP calls and write confirmations; shops under the authorization |

`seller_get_sample_request_deeplink` changes no shop state, but it mints a live link a creator can
use, so treat it as an action and do not call it without a person asking for that link.

### Wrapper names that differ from TikTok's names

| TikTok name (for `tiktok_shop_call`) | Cruva wrapper |
|---|---|
| `query_creator_promotion_details_in_target_collaboration` | `tiktok_shop_mcp_query_target_collab_creator_promotion` |
| `seller_search_affiliate_open_collaboration_product` | `tiktok_shop_mcp_search_open_collab_products` |
| `get_seller_search_creator_marketplace_advanced_filters` | `tiktok_shop_mcp_get_creator_marketplace_filters` |

## ACC-tier extras (8), all READ

| Tools | What they return |
|---|---|
| `get_acc_brands` | The brands and industries TikTok has authorized for ACC on this shop. Empty on the one 58-tool shop (probed 2026-12-06), and every other ACC tool needs a `brand_id` and `industry_id` from it |
| `get_acc_audience_overview`, `get_acc_audience_penetration` | Awareness, consideration and conversion audience counts, penetration ratios and industry benchmarks |
| `get_acc_audience_preference_summary`, `get_acc_audience_preference_list` | What a chosen audience prefers: products, LIVEs, videos and photo posts, for the shop or the market |
| `get_acc_top_sales_categories`, `get_acc_live_sales_factors` | Category and LIVE-type rankings for a chosen audience |
| `get_registered_campaign_counts` | How many TikTok campaigns the shop has registered for, by status |

None of the six brand-scoped ACC tools returned data, because the brand list was empty.

## Full-tier extras (83), all READ

| Group | Tools |
|---|---|
| Finance | `get_statements`, `get_transactions_by_statement`, `get_transactions_by_order`, `get_unsettled_transactions` |
| Listings and SEO | `search_products`, `get_product`, `check_product_listing`, `check_listing_prerequisites`, `product_information_issue_diagnosis`, `diagnose_and_optimize_product`, `get_products_seo_words`, `get_recommended_product_title_and_description`, `get_category_rules`, `get_attributes`, `get_categories`, `get_brands`, `recommend_category`, `get_global_listing_rules`, `get_recommended_product_package`, `get_image_translation_tasks` |
| Opportunities | `list_opportunity` (PRODUCT, KEYWORD, CATEGORY), `get_opportunity_detail`, `get_submission_records` |
| Inventory and FBT | `inventory_search`, `search_fbt_inventory`, `search_fbt_inventory_record`, `get_fbt_inbound_order_details`, `get_fbt_warehouse_list`, `get_fbt_merchant_onboarded_regions`, `get_fbt_merchant_mcf_status`, `get_fbt_mcf_order_status`, `query_goods_inventory_for_mcf`, `search_goods_info`, `search_goods_hazmat_and_expiration_info`, `list_available_inbound_methods`, `get_inbound_method_detail`, `get_warehouse_list`, `get_warehouse_delivery_options` |
| Promotions | `search_promotion_activities`, `get_activity`, `search_coupon_list`, `get_coupon`, `list_campaign_group` |
| SKPP | `get_shop_skpp_summary`, `list_products_skpp_status`, `get_product_skpp_detail` |
| Orders and shipping (buyer PII) | `get_order_list`, `get_order_detail`, `get_price_detail`, `get_order_split_attributes`, `get_external_order_references`, `search_order_by_external_order_reference`, `get_pod_detail`, `pod_details`, `search_package`, `get_package_detail`, `get_package_handover_time_slots`, `get_package_shipping_document`, `search_combinable_packages`, `get_tracking`, `get_logistics_tracking`, `tts_tracking_validation`, `get_shipping_providers`, `get_eligible_shipping_service`, `get_available_shipping_template`, `shipping_template_exist_v2`, `search_cancellations` |
| Returns and after-sales (buyer PII) | `search_returns`, `get_return_records`, `search_return_merchandise_authorization`, `search_aftersales_request`, `get_aftersale_eligibility`, `get_decision_eligibility`, `get_review_decision`, `get_reject_reasons`, `calculate_refund` |
| Buyer chat (buyer PII) | `get_conversations`, `get_conversation`, `get_conversation_messages`, `search_sessions`, `get_agent_settings`, `get_message_templates`, `get_engagement_feature_permissions` |

The buyer-PII groups return customer names, addresses and messages. Do not pull them into a client
repo, a report or a model prompt without the client's written go-ahead.

## What it does not have

Checked against all three catalogs (probed 2026-12-06):

- **No write tools.** Nothing creates, updates, approves, sends or deletes. `search_operation_history`
  mentions write confirmations, so TikTok has writes, but none are enabled for these shops.
- **No Voice of Customer index, policy violation records or account status.** These are still Seller
  Center only.
- **No ads or GMV Max data.** The video list's advertisable flag is the only paid signal. Use Cruva's
  GMV Max tools.
- **No creator Open IDs from any read.** Marketplace search, sample applications and target collab
  detail did not return one, so the tools that need an Open ID (`get_marketplace_creator_performance`,
  `check_target_collaboration_conflicts`, `query_creator_promotion_details_in_target_collaboration`, and
  the creator filter on sample search) could not be tested. [VERIFY: where Open IDs come from]

## Gotchas

- **Output is cut near 60,000 characters.** Bestselling products and one LIVE session's minute data
  hit it. Use small page sizes and page through.
- **Data runs to the previous day.** `latest_available_date` was one day behind (probed 2026-12-06).
  Off-site reports are weekly, Sunday to Saturday, and start with the week of 2026-06-14.
- **Bestseller lists are market-wide.** They show the category, not the shop's own position.
- **Two field names are misspelled on the wire** in `seller_search_sample_applications`:
  `creator_user_oepn_id` and `target_collabration_id`. Send them exactly as spelled.
- **Filters often sit inside `body`.** Many search tools, and most full-tier tools through
  `tiktok_shop_call`, take filters nested in a `body` object. Read the schema first.
- **`get_shop_sku_performance_detail` returned zeros** for a top-selling SKU while the SKU list showed
  its sales (probed 2026-12-06). Use the list.
- **`search_operation_history` timed out** on two tries (probed 2026-12-06).
- **`get_sps_metric_diagnosis` can be empty** for a metric with no events in the window (OTDR, probed
  2026-12-06). Empty is not an error.
- **Read `status`, not `status_text`, in `get_sps_metrics`.** On one shop, dispatch time and IM
  dissatisfaction came back with `status` POOR and `status_text` "Normal" in the same record
  (probed 2026-12-06).

## Re-verifying this file

Run `tiktok_shop_tools` on each whitelisted shop and diff the names against the tables above. A
changed tool list or a new tier is a CHANGELOG entry (see [`../FRESHNESS.md`](../FRESHNESS.md) §6).
