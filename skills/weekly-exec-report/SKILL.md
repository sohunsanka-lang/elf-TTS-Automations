---
name: weekly-exec-report
description: Build a TikTok Shop client's weekly executive report on Cruva as a 16:9 slide deck and PDF with a short Slack headline (program performance W vs P, top creators, named-creator retention with an 8-week trend and settled cohorts, GMV Max campaigns and creatives, new creators and trending products, a What's Working read from Cruva's own hook and style analysis, and written takeaways), every number computed by script from the shop's Cruva data and every client-specific value read from one config file, run by hand or unattended as a Monday cloud routine that delivers to Slack only after a person approves the format. Invoke as /weekly-exec-report <client> whenever asked for the weekly report, "how did the shop do last week", or the Monday exec update.
---

# Weekly exec report (/weekly-exec-report)

## Freshness (rules: [`../../reference/FRESHNESS.md`](../../reference/FRESHNESS.md))

- Vendor: cruva (MCP for the routine, REST for the local engine). Depends on
  `reference/cruva/cruva-mcp-reference.md` (tool names and args) and
  `reference/cruva/cruva-api-notes.md` (stat keys, window rules).
- Step 0: check both stamps. Older than 14 days → run `/cruva-probe` Step 1a before trusting a tool name below.
- Any failed call, or a 200 with a shape these steps do not describe, is a FAILURE. Do not zero-fill.
  Stop, send the failure note, and say which call broke.
- Known drift surface (all measured on a reference shop, 2026-09-24 to 2026-10-14): (1) the
  `get_shop_stats` stat-key list, since a renamed key errors as `<key>_no_chart`; (2) the
  `list_gmv_max_campaigns` shop-totals line, the only source of ads W vs P; (3) the posted-video export
  honouring `date_from`/`date_to` as a midnight instant, so `date_to` must be the next month's 1st;
  (4) the `list_gmv_max_creatives` export taking `performance_from`/`performance_to`, not post dates.

The Monday report for one shop: a 16:9 deck as a PDF, plus one short Slack headline that carries it.
The script computes every number. You write four short passages and, when told to, post.

Read-only against Cruva. Never send a DM, approve or reject a sample, tag a creator, or call any
`create_`, `update_`, `delete_`, `toggle_`, `set_`, `record_`, `authorize_`, `merge_`, `remove_` or `upload_` tool.

## What it produces

In `clients/<client>/deliverables/weekly-exec-report-<W end>/` (cloud runs write to a scratch folder instead):

- `deck.pdf` — the report, one slide per page, 16:9.
- `deck.html` — the same deck as one self-contained file.
- `headline.txt` — the Slack root message that carries the PDF: verdict plus three or four numbers, under 600 characters, no em-dashes.
- `messages.md` / `messages.json` — the same facts as a 10-message thread. The agent reads `messages.md`
  for the numbers and the open `[[AGENT: …]]` slots; the thread is not posted.
- `clients/<client>/data/weekly-exec-report/<W end>/facts.json` — every number and its basis.

## Dependencies

| Need | Required | When it is missing |
|---|---|---|
| `clients/<client>/configs/weekly-exec-report.json` (copy `engine/config.example.json`) | yes | the run stops and names the missing field; a `[FILL…]` placeholder counts as missing |
| Cruva MCP connector for the client's shop | yes (routine path) | failure note, no partial deck |
| `CRUVA_API_KEY` in the client's `.env` | local REST path only | use the MCP path instead |
| Bun ≥ 1.1, `bun install` in `engine/` | yes | no typecheck, no deck |
| Python 3 (stdlib only) | MCP path only | use the REST path. A Bun-only repo deletes `routine/` and runs routine.md Variant B |
| Chromium (`bunx playwright install chromium`, or system Chrome) | yes for `--pdf` and `--final` | `--final` refuses to finish, because slide fit cannot be proven |
| Logo file named in the config | optional | the cover and footer show the brand name |
| `SLACK_BOT_TOKEN` (the Clankers app's bot token), bot invited to `slack_channel` | delivery only | the deck is built, nothing is posted; `engine/lib/slack.ts doctor` names the fix |
| Network allowlist (cloud): `slack.com`, `files.slack.com`, `cdn.playwright.dev`, `playwright.azureedge.net`, `playwright-akamai.azureedge.net` | routine only | a blocked host answers 403 "request blocked"; add the host it names |

## Step 0 — freshness gate

Check the two stamps named above. Stale → `/cruva-probe` Step 1a first.

## Step 1 — the client config

`clients/<client>/configs/weekly-exec-report.json`. Every field is read by `engine/config.ts` and by
`routine/compute.py`; both refuse a missing one.

- `brand`, `brand_short`: the cover/footer name and the short form in the headline.
- `cruva_shop_id`, `tiktok_brand_id`: the shop in Cruva, and its id on the marketplace tools (`brand_id`
  on `search_marketplace_products` rows). Never infer a brand from a product title.
- `trending_query`, `trending_kind`: the category text search, and what a real competitor product is.
- `recipient` (optional): prints a "For …" line on the thread.
- `brand_color`, `brand_color_deep` (optional), `logo` (optional, repo path): the deck's look.
- `deck_theme` (optional, `house` or `brandbook`, default `house`): `brandbook` renders giant uppercase titles, a brand-colour cover with the deep-tone headline and the logo in white, pill labels and rounded tint cards. Same slides and the same numbers; only the look changes.
- `slack_channel`, `fallback_dm`: where the deck goes, and who gets failure notes (never the channel).
- `timezone`: the day boundary for "yesterday".
- `storage` (optional, legacy): no longer read; the PDF is attached to the Slack message.
- `budget_sentinel`: true when the shop's GMV Max budgets are placeholder values. Pacing and daily cap
  then read n/a, and the takeaways must not recommend a budget increase from pacing.

## Step 2 — gather the facts (pick one path)

**MCP path (the routine, and any session with the client's Cruva connector).** Fetch the exports listed
in [`routine.md`](routine.md) into a scratch folder, then:

Not shipped in this repo: the MCP compute step is Python and this repo is Bun-only. Use the REST path below (routine.md Variant B).

**REST path (a local machine with the client's key, or a cloud environment that holds it: routine.md Variant B).**

```bash
bun skills/weekly-exec-report/engine/weekly-exec-report.ts --client <client>            # W = 7 days ending yesterday
bun skills/weekly-exec-report/engine/weekly-exec-report.ts --client <client> --end 2026-09-21
```

W is the 7 days ending on `--end`, P the 7 before. Run on a Monday, W is Monday to Sunday. Both paths
print a cross-check: active creators counted from the video history against Cruva's own
`distinct_creators` stat for W. They matched exactly on a reference shop on 2026-09-24 (1,142 each) and on
2026-10-11 (1,155 each). If they differ by more than 3 percent, stop: the history is incomplete or the
endpoint changed. The first REST run walks the whole video history; later runs refresh the two newest months.

`compute.py` and `weekly-exec-report.ts` render the same text for the same facts
(`engine/tests/routine-parity.test.ts` proves it). Change one, change the other.

## Step 3 — trending (Cruva MCP, marketplace tools)

1. `search_marketplace_products` with `search` = `trending_query`, `date_from`/`date_to` = W,
   `sort: "gmv"`, `as_csv: true`, `limit: 20`. Save as `trending-products.csv`. Rows whose `brand_id`
   equals `tiktok_brand_id` are the client's own.
2. For the top two competitor products that match `trending_kind`, `list_marketplace_product_videos`
   with `ts_start`/`ts_end` = W, `sort: "gmv"`. Use a hook only if the tool returned one; an unanalysed
   video is listed without a hook. Write `competitor-videos.json`: a list of
   `{brand, handle, gmv, views, hook|null, url}`.
3. Both paths build `trending.json` from `trending-products.csv` and `competitor-videos.json` when it does not exist
   (`compute.py` on the MCP path, `engine/trending.ts` on the REST path), in the same folder as `facts.json`.

If a marketplace call errors, `trending.json` carries `products: []` and the note "Trending: marketplace
data unavailable this run". That is a visible gap, not a failure.

### Step 3b: category peers (Cruva MCP, when the config has `competitors`)

The category section (divider, peer table, peer videos) renders only when `competitor-brands.json` exists.

1. For the client and each entry in config `competitors` with a `brand_id`: `search_marketplace_brands`
   (region us) for W and again for L30. Keep `gmv` and `videos` per window, and `creators`.
   `creators` is the brand's cumulative affiliate roster, not a weekly count: the slide labels it
   "Affiliate roster" and never divides GMV by it. Run at most 3 intelligence calls at once (a fourth
   returns 429). REST `/intelligence/*` is 403 on this key, so this step is MCP only.
2. Write `competitor-brands.json` next to `facts.json`:
   `{ "_pulled": "YYYY-MM-DD", "windows": {"week": W, "l30": L30}, "brands": [{name, brand_id, own?, week: {gmv, videos}, l30: {gmv, videos}, creators}], "missing": [{name, note}] }`.
   A peer with no brand id (or no rows) goes in `missing`; the legend names it.
3. Peer videos: `list_marketplace_brand_videos` for the top peers over W, sorted by GMV. Write the top 3
   to `competitor-videos.json` (`{brand, handle, gmv, views, hook|null, product, url}`). They join the
   video media step (bucket `competitors`, 3 slots), so each one is checked and gets frames.

Marketplace figures are estimates and will not match the shop's own GMV; the table legend says so and
prints the shop-reported figure beside it.

The peer table leads with **GMV per video** (brand GMV ÷ videos posted, for W and L30) as the conversion
read, then videos and GMV for scale; brands with under 10 videos in W are listed muted and not ranked.
Write the `category` lead and cards around that read (who converts, who wins on volume, and what the top
peer videos show), from `competitor-brands.json` and the peer video rows only.

Before calling a peer missing, search it again by name over the full 180-day window. Byoma had no US
TikTok Shop brand on 2026-11-12 (checked twice).

### Step 3c: creator levels and the sample funnel (REST, after Step 2)

`bun skills/weekly-exec-report/engine/tiers.ts --client <slug> --end <W end>` writes `tiers.json`
(the L3+ pyramid slide and the funnel on the creator-levels slide). Level = TikTok affiliate level by the
creator's 30-day GMV across all shops, read from `med_gmv_revenue` on each CRM and sample row
(L3 $25,000, L4 $60,000, L5 $150,001, L6 $400,001, L7 $1,500,001; `get_creator_tiers`, checked
2026-11-12). The rows' `med_gmv_revenue_range` is a different bucket index: never read it as the level.
The script prints "stat shipped" next to its own count; they should match.

The pyramid follows e.l.f.'s template (2026-11-11): per level, creators (L3+ in the shop's CRM, prospects
included), ever posted for the shop, posted in W, **affiliate GMV in W** and samples shipped in W, plus a
"Below L3" row. Affiliate GMV comes from REST `/affiliate/orders/list` for W in the shop's timezone,
cancelled/refunded lines dropped, summed by creator handle; sellers outside the L3+ list fall in "Below
L3". The script prints `eligible = levels`; the two must be equal. When last week's `tiers.json` exists,
the creators column adds the change since then; a first run shows none (never back-filled).

## Step 4 — the GMV Max creative export

`list_gmv_max_creatives` with `performance_from`/`performance_to` = L30 (the 30 days ending on W's last
day), `as_csv: true`. Save as `creatives-L30.csv` (MCP path) or
`clients/<client>/data/weekly-exec-report/<W end>/gmvmax-creatives-L30.csv` (REST path, before Step 2).
The tool sums ad metrics over exactly those days; REST `/ads/creatives` returns lifetime counters only.
With the file, the creatives slide ranks by ad spend and ROI; without it the slide says it ranks
last-30-day posts by GMV to date. Both read "last 30 days", never "this week".

Campaign rows can fall short of Cruva's shop totals (on a reference shop about $5,300 a week, measured
2026-09-24). The report prints the remainder as "not attributed to any listed campaign in Cruva". Never
name it or guess what it is.

## Step 5 — the four written passages

Write `insights.json` next to `facts.json`:

```json
{ "hookClusters": "…", "takeaways": "…", "workingAds": "…", "workingAffiliates": "…",
  "spotlights": [{ "why": [{ "title": "…", "body": "…" }, { "title": "…", "body": "…" }] }],
  "productTakeaway": "…",
  "glance": { "figure": "$33.4K", "figureLabel": "…", "read": "…", "actions": [{ "tag": "Confirm", "title": "…", "body": "…" }] },
  "category": { "lead": "…", "actions": [{ "tag": "Watch", "title": "…", "body": "…" }], "captions": { "<video id>": "…" } },
  "actions": [{ "action": "…", "detail": "…", "owner": "[owner]", "due": "Fri Nov 13" }] }
```

Slide space is fixed, so length is enforced: a passage over its cap fails the build and names the field.

- `hookClusters`: up to 3 sentences, each under 140 characters, on the hooks of the creatives the slide
  shows (named in `messages.md` under "The creatives slide shows"). Quote only hooks printed there.
- `workingAds` / `workingAffiliates`: two sentences, under 220 characters in total (the slide also carries a daily chart), the same shape on
  both slides. First, the three winning traits printed in that block, each with its percentage. Second,
  what to brief creators on next, naming one hook or selling point printed there. Exec framing: no
  comparison to weaker videos. Leave a key out when its block says too few videos are analysed.
- `takeaways`: 3 or 4 sentences, each under 190 characters. What moved most and why; one campaign that
  deserves more budget (or say none is budget-constrained); one campaign or creative to cut or review;
  the one retention fact worth repeating. Use only numbers already printed in `messages.md`.
- `spotlights`: one entry per "Spotlight N" in the Video deep dives message, in order, each with exactly
  two "why this works" cards (title under 40 characters, body under 170). Ground each card in that
  video's printed hook, overview and selling points only. No numbers that are not printed there.
- `productTakeaway`: one sentence under 200 characters on the top products (growth, units, ads, daily trend, best video).
  When a product falls, check it in the Cruva MCP before saying why: `search_brand_skus` for stock and
  `list_gmv_max_campaigns` for its campaign's spend. Never write "not in this data" without that check.
- `paidTitle` (optional, under 70): the paid slide title when GMV Max was re-checked after the pull, e.g.
  "GMV Max: $0 spend Nov 3 to 11, after $22.2K the 9 days before" (`list_gmv_max_campaigns` through the
  day before the run; its `prev` block is the comparison).
- `spotlights[i].brief` (optional): the one thing that video puts in the next creator brief, under 140
  characters, grounded in its printed hook and overview.
- `glance`: the at-a-glance page. `figure` under 14 characters, `figureLabel` under 60, `read` under
  420 (what moved, what is building, where the gaps are), and up to 4 tagged decisions (tag under 16,
  title under 48, body under 150). Numbers from `messages.md`, `tiers.json` and `competitor-brands.json` only.
- `category` (only with Step 3b): `lead` under 200 for the divider, up to 2 tagged actions under the
  peer table, and one caption per peer video id (under 110) saying only what its frames and caption show.
- `checked` (when needed): numbers from a Cruva MCP re-check that are not in the pulled files, each
  with its source. Step 6b accepts no other untraced number.
- `actions`: 3 to 5 rows for next week (action under 90, detail under 110, due under 16). Owners are
  never invented: write `[owner]` until the account team names one.
- Hooks or selling points containing a config `claims_review` phrase are tagged "claims review" on the
  slides. Do not recommend them in `workingAds`, `workingAffiliates` or a brief.
- No em-dashes. Client-facing copy: tight, plain, number-led.

### Video analysis on the cards (after the media step)

The top-creator cards (and product cards, when the deck has no product board) show Cruva's own read of
each video beside its cover: the top hook, the content overview, the two strongest selling points, and tags
(tone, product integration, face on camera). The source is the Cruva connector tool `search_videos`
(CSV, analysis columns only), pulled by `engine/video-analysis.ts calls` / `merge` into
`video-analysis.json`. When a video has no analysis yet the engine's own copy from the REST pull is used,
and failing that the card says Cruva has not analysed it. Nobody writes this text by hand.

```bash
bun skills/weekly-exec-report/engine/video-analysis.ts calls --dir <data dir> --shop <shop_id>   # one search_videos call per card video
bun skills/weekly-exec-report/engine/video-analysis.ts merge --dir <data dir>                    # CSVs -> video-analysis.json
```

### Video media (between Step 2 and Step 5)

Every video slide (spotlights, top creators, top products, creatives, competitor videos) shows only
videos that are still public. Shop GMV totals are untouched. Only the videos a slide would show are
checked: the top 3 per section (2 competitor videos), walking down the ranked list when one is gone.
That is about 12 to 16 checks a week, never the whole history.

The one source is the Cruva connector tool `get_video_download_url(shop_id, video_id, handle)`:
an https link back means the video is available (the MP4 also gives the frames), and the text
"No download URL found for this video. It may be private, deleted, or unavailable in this region."
means it is not. TikTok's oEmbed, Embed Player and video pages are not used; the tested reasons are in
[`reference/tiktok/video-media-notes.md`](../../reference/tiktok/video-media-notes.md).

```bash
bun skills/weekly-exec-report/engine/media.ts next  --dir <data dir>     # the calls still to make; remaining=0 when done
bun skills/weekly-exec-report/engine/media.ts fetch --dir <data dir> --id <video_id> --url '<the tool's link>'
bun skills/weekly-exec-report/engine/media.ts mark  --dir <data dir> --id <video_id> --status unavailable|error --note '<the tool's text>'
bun skills/weekly-exec-report/engine/media.ts close --dir <data dir>     # call budget (30) spent: settle short, empty slots
bun skills/weekly-exec-report/engine/product-images.ts --client <client> --dir <data dir>   # photo for any top product without one
bun skills/weekly-exec-report/engine/weekly-exec-report.ts --client <client> --end <W end> --render-only
```

`fetch` downloads the MP4, checks it is a video, cuts an opening frame and a mid-video frame (540px
JPEG, `frames/<id>-a.jpg`, `-b.jpg`) with ffmpeg, and deletes the MP4. `mark --status unavailable`
refuses unless the note carries the tool's own words. A creator whose first 2 checks fail is skipped (a private account fails on every video). After 30 calls, `close` settles with what is confirmed, so the report never fails over videos. The ledger is `media.json`; `--render-only`
settles the picks onto `facts.json` so `messages.md` and the deck agree. `deck.ts --final` refuses while
a needed video is unchecked. Without ffmpeg (`apt-get install -y ffmpeg`, or a static build in
`$HOME/bin`) availability is still checked and the cards show no frame.

Turn the step off per client with `"video_media": false` (videos are then shown as ranked, unchecked,
and messages.md says so); set the creator-level cuts with `"creator_levels": [10, 50]`.

## Step 6 — build the deck

```bash
bun skills/weekly-exec-report/engine/deck.ts --client <client> --end <W end> --pdf --final
bun skills/weekly-exec-report/engine/deck.ts --config clients/<client>/configs/weekly-exec-report.json --dir <scratch> --pdf --final   # the routine
```

`--final` refuses to finish while any `[[AGENT: …]]` marker is left, whether the script placed it or the
agent typed it into `insights.json`, and while any slide clips its content (it measures every slide in a
real browser). `--pdf` checks the page count equals the slide count and deletes the PDF if not.

## Step 6b — check the numbers and the headlines

Every build runs `engine/check-numbers.ts` and writes `checks.md` and `checks.json` beside the deck.
`--final` refuses while any check fails. It proves:

- **Sums**: new + returning = active, retained + reactivated = returning, retained + churned = last
  week's active, the chart's last bar = the table, pyramid levels + below L3 = eligible order GMV,
  posted ≤ shipped and earning ≤ posted, the products title = the sum of its rows.
- **Deltas**: each KPI tile's % equals (W - P) / P from the raw stats.
- **Direction words**: "up / rose / more" or "down / fell / less" beside a metric agrees with that
  metric's change, in every title and every passage you wrote. A clause about one product, peer or
  creator is not read against shop totals.
- **Same name, same number**: "affiliate GMV $X" or "shop GMV $X" equals the tile unless the clause
  names its other basis ("affiliate order GMV", "marketplace").
- **Traced numbers**: every number in a title or passage is in facts.json, tiers.json,
  competitor-brands.json, competitor-videos.json or the engine's own slide data. A number you got from a
  Cruva MCP re-check after the pull (stock from `search_brand_skus`, spend from `list_gmv_max_campaigns`)
  goes in `insights.json` as `"checked": [{"value": "10,979", "source": "search_brand_skus, Mandelic 500ml, pulled Nov 12"}]`.
- **Dates**: each action's due day matches its date and falls after W (a date before the run date warns).

Then read the deck slide by slide yourself: does the title say what the chart and table on that slide
show? A WARN is yours to judge; say what you decided in the delivery note. Fix copy in `insights.json`,
never by editing the check.

## Step 7 — deliver, only when told to

Never post to a client channel without an explicit go-ahead from a person. Preview into a private
DM or a private channel first. Delivery is one command, as the Clankers Slack app:

```bash
cp <dir>/deck.pdf <dir>/<client>-weekly-<END>.pdf   # the attachment's name is what Slack shows
bun skills/weekly-exec-report/engine/lib/slack.ts post --channel <slack_channel> \
  --text-file <dir>/headline.txt --file <dir>/<client>-weekly-<END>.pdf
```

`<dir>` is the folder `deck.ts --dir` built into (Step 6), which holds `deck.pdf` and `headline.txt`.

`headline.txt` is the message and the PDF is attached to it. One message, no thread replies. A
`U…` id as `--channel` sends the preview to that person's DM. [`routine.md`](routine.md) has the
unattended version. Never Zapier's Slack app (it shows "Zapier" whenever a file is attached) and
never the Slack connector (it posts as the person signed in).

## Presentation (house format — canonical)

The slides are the kit's `weekly-exec-deck` (`engine/lib/report-kit`, vendored from clankers-report-kit;
`scripts/check-kit.ts` fails on any local edit). 1280×720, one slide per PDF page, cover on the brand
colour with the logo on a paper chip, fonts embedded, no external requests. In order:

1. **Cover**: brand, period, one number-led verdict sentence.
2. **Program performance**: W vs P tiles; the shop-health score is a line under them.
3. **Daily trend**: shop and affiliate GMV per day for the 28 days ending END, W shaded, titled with W's best day; under it units sold, video views and samples shipped, each with W's figure and a daily line. The last 7 daily values must add up to the W tiles for every summable series (the engine fails the run otherwise); creators per day never sum to the week and are not checked.
4. **Spotlight 1**: the first available new video of W that has a Cruva hook. Two phone frames (opening and mid-video), GMV and views chips, Cruva's overview and two "why this works" cards.
5. **Spotlight 2**: the first available video of L30 by GMV, same layout.
6. **Top creators**: the top 3 creators of W with an available video, each with a frame of their best one.
7. **Products**: the top 5 products by W GMV as a board: product photo, price, GMV and units vs P, share from affiliates, GMV Max ROI and spend, daily GMV over 28 days, the best available video when there is one, and the product takeaway. Photos come from `product-images.ts` (config `product_images`); a product without one says "Photo unavailable". Facts written before 2026-11-10 get the older video-card products slide.
8. **Creator levels**: GMV share by rank band (`creator_levels`), creators, median videos, share posting in W.
9. **Retention**: 8-week trend, this week's new / returning / retained / reactivated / churned, the last 3 settled cohorts and the sample pipeline's biggest drop-off.
10. **GMV Max**: spend, revenue, ROAS tiles and the campaign table. Omitted when the shop has no campaigns. When spend is exactly 0 for the last 3+ days of W while campaigns are enabled (`daily.adsStale`), the tiles drop their week-over-week changes and say where the spend stops, the Slack headline says so instead of quoting ROAS, and messages.md tells the insights writer not to claim a spend drop.
11. **Top creatives**: the top 3 available ad creatives by L30 spend (L30 GMV without the export), with frames, figures and hooks.
12. **New and trending**: top new videos of W (unavailable ones left out), the marketplace sample and 2 competitor videos.
13. **What's working: ads**: three winning traits, two hooks, two selling points and a daily line of GMV Max spend and revenue for the 28 days (one `/ads/campaigns` call per day with spend; their W sum must match the campaign total). After a stalled feed the line stops at the last day with spend. Omitted when too few creatives are analysed.
14. **What's working: affiliates**: same, for affiliate videos, with a daily line of videos posted, creators posting (per day) and first-time posters.
15. **Takeaways**: what to do next week.

Every video frame links to its TikTok video. A slide with no available video drops it.

Copy rules: number-led titles, no metaphors, no em-dashes. A title states what its own slide's chart and
table show. The retention title leads with the week's active creators against last week ("322 active
creators, up 4.2% on the prior week; 77 also posted last week"); the cohort read sits under the cohort
table and names the months it compares, using only the rows shown and month 1 only where that month is
finished (e.l.f. review 2026-11-18: "posting again less" sat over a week that improved).
One metric name means one number: when two bases differ (shop-stat affiliate GMV vs affiliate order
GMV; shop GMV per video vs marketplace GMV per video), the label names the basis. Exec framing on What's Working: only what is working, never "vs the rest".

## Data-basis rules

- **Two date bases.** Affiliate GMV and commission count sales in W. Creator and video counts count posts made in W.
- **Retention is by named creator**, from the full posted-video history. New means first post since the
  history begins; the first month is left-censored and is never a cohort. Retained, reactivated and
  churned compare W with P; the P line compares P with the week before. Nothing is zero-filled.
- **"Earned again"** means a video posted that month has made at least one sale to date. It is not GMV earned that month.
- **The posted-video export's range end is a midnight instant** (measured 2026-09-24), so months are
  queried as [1st, 1st of next month] and de-duplicated by video id. `/shop/stats` ranges are inclusive days.
- **Top creators and top creatives rank on GMV to date**, which favours older posts. There is no
  per-creator WoW delta, because P's videos have had twice as long to earn.
- **No orders count** on the affiliate side. Cruva reports units.
- **DMs** are Cruva-sent DMs only. Outreach from other tools does not appear.
- **Never name or guess** the spend not attributed to any listed campaign.

## Posture

Read-only against Cruva. Nothing messages a creator, approves a sample, or changes a campaign. Slack
delivery is human-gated: the skill builds, a person approves the format, then the routine posts. A
failure note goes to `fallback_dm`, never the channel, and no partial deck is ever posted.
