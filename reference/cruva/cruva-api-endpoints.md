# Cruva REST endpoint index (generated)

Generated 2026-11-09 from the Cruva API spec dated 2026-11-09 ([`cruva-api-spec.json`](cruva-api-spec.json), 117 endpoints). Do not hand-edit: re-run the generator when Cruva ships a new spec. Field-level request/response shapes live in the spec JSON; measured behaviour and traps live in the hand-written reference files next to this one, and they win where they disagree with the spec.

- Base URL: `https://api.cruva.com`. The `/v1` prefix the repo code uses also works (both return 200, probed 2026-11-09).
- Headers: `x-api-key`, `x-shop-id` (Cruva internal shop id, not the TikTok shop code), `Content-Type: application/json`.
- Rate limits (spec): 10/s, 1,000,000/day, max pagination depth 10,000. In practice bursts throttle near 3/s.
- **WRITE** rows change the live shop (ads spend, creator messages, payouts, automations). Never call one without explicit user approval for that specific call.

## Idempotency

| Method | Path | Kind | Title |
|---|---|---|---|
| GET | `/idempotency/<key>` | read | Idempotency - Lookup by Key |

## Account

| Method | Path | Kind | Title |
|---|---|---|---|
| GET | `/account/shops` | read | List Shops |

## Products

| Method | Path | Kind | Title |
|---|---|---|---|
| POST | `/shop/products` | read | List Shop Products |
| POST | `/shop/skus` | read | List Shop SKUs |
| POST | `/timeseries/products` | read | Product Timeseries Search |
| POST | `/timeseries/skus` | read | SKU Timeseries Search |
| POST | `/intelligence/products/search` | read | Product Search |
| POST | `/intelligence/products/creators/list` | read | Product's Creators |
| POST | `/intelligence/products/videos/list` | read | Product's Videos |

## Analytics

| Method | Path | Kind | Title |
|---|---|---|---|
| POST | `/shop/stats` | read | Shop Stats |

## Shop health

| Method | Path | Kind | Title |
|---|---|---|---|
| GET | `/shop/sps` | read | Shop Performance Score |

## Dashboards

| Method | Path | Kind | Title |
|---|---|---|---|
| POST | `/dashboards/list` | read | Dashboards - List |
| POST | `/dashboards/get` | read | Dashboards - Get |
| POST | `/dashboards/data` | read | Dashboards - Data |
| POST | `/dashboards/create` | WRITE | Dashboards - Create |
| POST | `/dashboards/update` | WRITE | Dashboards - Update |
| DELETE | `/dashboards/delete` | WRITE | Dashboards - Delete |

## Halo Effect

| Method | Path | Kind | Title |
|---|---|---|---|
| POST | `/halo-effect` | read | Halo Effect - Report |
| POST | `/halo-effect/product-links` | read | Halo Effect - Product Links |

## CRM & Content

| Method | Path | Kind | Title |
|---|---|---|---|
| POST | `/affiliate/crm/list` | read | CRM Search |
| POST | `/affiliate/videos/list` | read | Videos Search |
| POST | `/timeseries/affiliates` | read | CRM Timeseries Search |
| POST | `/timeseries/videos` | read | Video Timeseries Search |
| POST | `/affiliate/carousels/list` | read | Carousel Search |
| POST | `/timeseries/carousels` | read | Carousel Timeseries Search |
| POST | `/affiliate/lives/list` | read | LIVE Stream Search |
| POST | `/affiliate/orders/list` | read | Affiliate Orders |

## TikTok Ads

| Method | Path | Kind | Title |
|---|---|---|---|
| POST | `/spark/list` | read | Spark Ad Search |
| POST | `/ads/campaigns` | read | GMV Max - List Campaigns |
| POST | `/ads/creatives` | read | GMV Max - List Creatives |
| POST | `/ads/excluded-creatives` | read | GMV Max - List Excluded Creatives |
| POST | `/ads/boosted-creatives` | read | GMV Max - List Boosted Creatives |
| POST | `/ads/creatives/boost` | WRITE | GMV Max - Boost Creatives |
| POST | `/ads/creatives/boost/stop` | WRITE | GMV Max - Stop Boosts |
| POST | `/ads/creatives/boost/update` | WRITE | GMV Max - Update Boosts |
| POST | `/ads/creatives/exclude` | WRITE | GMV Max - Exclude Creatives |
| POST | `/ads/creatives/restore` | WRITE | GMV Max - Restore Creatives |

## Meta Ads

| Method | Path | Kind | Title |
|---|---|---|---|
| POST | `/meta/campaigns` | read | Meta Ads - List Campaigns |
| POST | `/meta/adsets` | read | Meta Ads - List Ad Sets |
| POST | `/meta/ads` | read | Meta Ads - List Ads |
| POST | `/meta/programs` | read | Meta Ads - List Programs |
| POST | `/meta/programs/creators` | read | Meta Ads - List Program Creators |

## Sample Requests

| Method | Path | Kind | Title |
|---|---|---|---|
| POST | `/affiliate/samples/funnel` | read | Sample Funnel |
| POST | `/affiliate/samples/list` | read | Sample Request Search |
| POST | `/affiliate/samples/refundable/list` | read | Refundable Sample Request Search |
| POST | `/affiliate/samples/approve` | WRITE | Approve Sample Requests |
| POST | `/affiliate/samples/reject` | WRITE | Reject Sample Requests |
| POST | `/affiliate/samples/ignore` | WRITE | Ignore Sample Requests |
| POST | `/affiliate/samples/unignore` | WRITE | Unignore Sample Requests |

## Outreach

| Method | Path | Kind | Title |
|---|---|---|---|
| POST | `/affiliate/message/dm` | WRITE | Outreach - Send Direct Message |
| POST | `/affiliate/message/list` | read | Outreach - List Messages |
| POST | `/affiliate/message/inbox` | read | Outreach - List Inbox |
| POST | `/affiliate/message/read` | WRITE | Outreach - Mark Conversations as Read |
| POST | `/outreach/logs/list` | read | Outreach - List Activity Logs |

## Automations

| Method | Path | Kind | Title |
|---|---|---|---|
| POST | `/automations/list` | read | Automations - List Automations |
| POST | `/automations/create` | WRITE | Automations - Create Automation |
| POST | `/automations/update` | WRITE | Automations - Update Automation |
| POST | `/automations/toggle` | WRITE | Automations - Toggle Automation |
| DELETE | `/automations/delete` | WRITE | Automations - Delete Automation |
| GET | `/automations/categories/list` | read | Automations - List Categories |

## Email Campaigns

| Method | Path | Kind | Title |
|---|---|---|---|
| GET | `/emails/senders/list` | read | Email Campaigns - List Sender Emails |
| POST | `/emails/senders/create-custom` | WRITE | Email Campaigns - Create Custom Sender Email |
| POST | `/emails/senders/update-sender-name` | WRITE | Email Campaigns - Update Sender Name |
| POST | `/emails/campaigns/create` | WRITE | Email Campaigns - Create Email Campaign |
| POST | `/emails/campaigns/list` | read | Email Campaigns - List Email Campaigns |
| POST | `/emails/campaigns/update` | WRITE | Email Campaigns - Update Email Campaign |
| POST | `/emails/campaigns/toggle` | WRITE | Email Campaigns - Start / Stop |
| DELETE | `/emails/campaigns/delete` | WRITE | Email Campaigns - Delete Email Campaign |

## Groups

| Method | Path | Kind | Title |
|---|---|---|---|
| POST | `/groups/list` | read | Groups - List Groups |
| POST | `/groups/create` | WRITE | Groups - Create Group |
| DELETE | `/groups/delete` | WRITE | Groups - Delete Group |

## Lists

| Method | Path | Kind | Title |
|---|---|---|---|
| POST | `/lists/create` | WRITE | Lists - Create List |
| POST | `/lists/list` | read | Lists - List Lists |
| POST | `/lists/get` | read | Lists - Get List Members |
| POST | `/lists/rename` | WRITE | Lists - Rename List |
| POST | `/lists/merge` | WRITE | Lists - Merge Lists |
| POST | `/lists/remove` | WRITE | Lists - Remove Entries |
| DELETE | `/lists/delete` | WRITE | Lists - Delete List |

## Tags

| Method | Path | Kind | Title |
|---|---|---|---|
| POST | `/tags/list` | read | Tags - List Tags |
| POST | `/tags/add` | WRITE | Tags - Tag Creators |
| POST | `/tags/remove` | WRITE | Tags - Remove Tags |

## Workflows

| Method | Path | Kind | Title |
|---|---|---|---|
| POST | `/workflows/list` | read | Workflows - List Workflows |
| POST | `/workflows/get` | read | Workflows - Get Workflow |
| POST | `/workflows/campaigns` | read | Workflows - List Campaigns |
| POST | `/workflows/create` | WRITE | Workflows - Create Workflow |
| POST | `/workflows/toggle` | WRITE | Workflows - Activate / Pause |
| POST | `/workflows/holds/set` | WRITE | Workflows - Put a Creator on Hold |
| POST | `/workflows/holds/get` | read | Workflows - Get Creator Holds |
| POST | `/workflows/holds/clear` | WRITE | Workflows - End a Creator Hold |
| DELETE | `/workflows/delete` | WRITE | Workflows - Delete Workflow |

## Creator Briefs

| Method | Path | Kind | Title |
|---|---|---|---|
| POST | `/creator-briefs/create` | WRITE | Creator Briefs - Create Brief |
| POST | `/creator-briefs/update` | WRITE | Creator Briefs - Update Brief |
| POST | `/creator-briefs/list` | read | Creator Briefs - List Briefs |
| DELETE | `/creator-briefs/delete` | WRITE | Creator Briefs - Delete Brief |

## Community

| Method | Path | Kind | Title |
|---|---|---|---|
| POST | `/community/campaigns/list` | read | Community - List Campaigns |
| POST | `/community/campaigns/get` | read | Community - Get Campaign |
| POST | `/community/campaigns/create` | WRITE | Community - Create Campaign |
| POST | `/community/campaigns/update` | WRITE | Community - Update Campaign |
| POST | `/community/campaigns/set_status` | WRITE | Community - Set Campaign Status |
| DELETE | `/community/campaigns/delete` | WRITE | Community - Delete Campaign (deprecated) |
| POST | `/community/campaigns/participants` | read | Community - List Participants |
| POST | `/community/campaigns/participants/set_status` | WRITE | Community - Approve / Reject Participant |
| POST | `/community/campaigns/videos` | read | Community - List Campaign Videos |
| POST | `/community/campaigns/lives` | read | Community - List Campaign LIVEs |
| POST | `/community/members` | read | Community - List Members |
| POST | `/community/discord/members` | read | Community - List Discord Members |
| POST | `/community/stats` | read | Community - Stats |
| POST | `/community/balance` | read | Community - Balance |
| POST | `/community/payouts/authorize` | WRITE | Community - Authorize Payout |
| POST | `/community/payouts/manual` | WRITE | Community - Record Manual Payout |

## Creators

| Method | Path | Kind | Title |
|---|---|---|---|
| POST | `/affiliate/marketplace/search` | read | Creator Data |
| POST | `/intelligence/creators/brands/list` | read | Creator's Brands |
| POST | `/intelligence/creators/products/list` | read | Creator's Products |
| POST | `/intelligence/creators/videos/list` | read | Creator's Videos |

## Brands

| Method | Path | Kind | Title |
|---|---|---|---|
| POST | `/intelligence/brands/search` | read | Brand Search |
| POST | `/intelligence/brands/creators/list` | read | Brand's Creators |
| POST | `/intelligence/brands/videos/list` | read | Brand's Videos |
