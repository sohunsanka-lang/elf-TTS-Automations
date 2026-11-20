# Routine — weekly-exec-report (deck)

The Monday schedule slot for this skill: a **Claude Code cloud routine** that fetches the client's
Cruva data through the MCP connector, builds the deck PDF, and posts one Slack message as the
Clankers app: the headline with the PDF attached. It clones this repo, so it runs the same scripts as a local session
(`routine/compute.py`, `engine/deck.ts`). Template: [`../_template/routine.md`](../_template/routine.md).

Nothing client-specific lives in this file. At registration, fill the `{{PLACEHOLDERS}}` in the prompt
from `clients/<client>/configs/weekly-exec-report.json`, and record the trigger id in
`clients/<client>/routines.md`.

| Field | Value |
|---|---|
| Name | `<Client> weekly exec report - Deck` |
| Schedule | Mondays, an hour the client's morning report is expected (UTC does not shift with DST) |
| Model | `claude-sonnet-5`, Bash only |
| Connectors | the client's Cruva connector (`mcp.cruva.com`). Nothing else: Slack goes through `engine/lib/slack.ts`, never Zapier or the Slack connector |
| Repo | the client repo carrying this skill, branch `main` (the routine runs the engine from the checkout) |
| Environment | `SLACK_BOT_TOKEN` (the Clankers bot token), plus the allowlist below |
| Register | **disabled**. Fire once into a private channel; enable only after a person approves the format |

## Placeholders

| Placeholder | From the config |
|---|---|
| `{{BRAND}}` | `brand` |
| `{{RECIPIENT_CLAUSE}}` | `, for <recipient>` when `recipient` is set, otherwise empty |
| `{{SHOP_ID}}` / `{{TIKTOK_BRAND_ID}}` | `cruva_shop_id` / `tiktok_brand_id` |
| `{{CHANNEL}}` / `{{FALLBACK_DM}}` | `slack_channel` / `fallback_dm` (the test channel until approved) |
| `{{TZ}}` | `timezone` |
| `{{TRENDING_QUERY}}` / `{{TRENDING_KIND}}` | `trending_query` / `trending_kind` |
| `{{CONFIG}}` | `clients/<client>/configs/weekly-exec-report.json` |
| `{{CLIENT}}` / `{{WORKDIR}}` | the client slug / `/tmp/<client>` |
| `{{BUDGET_RULE}}` | `budget_sentinel` false: "Budgets are real: pacing is (W spend / 7) / daily cap." true: "This shop's budgets are placeholders, so pacing and cap are n/a. Do not call any campaign budget-constrained; recommend more spend only from ROI against target." |

## Environment

- `SLACK_BOT_TOKEN`: the Clankers app's `xoxb-` token, the same for every client. `/invite @Clankers`
  in `{{CHANNEL}}` once. Setup and the error-to-fix table: [`docs/slack-delivery.md`](../../docs/slack-delivery.md).
- Network allowlist, on top of the Cruva host: `slack.com` and `files.slack.com` (the PDF upload), and the host Playwright downloads Chromium from
  (`cdn.playwright.dev`, `playwright.azureedge.net`, `playwright-akamai.azureedge.net`) and the npm
  registry, since `bunx playwright install chromium` fetches the package first. A blocked host answers
  403 "request blocked: no rule or allowlist entry allows host"; add the host named in the error.
- A new top product's photo (PRODUCT PHOTOS) needs `shop.tiktok.com` and `*.ttcdn-us.com`; without them the board shows "Photo unavailable".
- The media step also needs `uptikdownloads.s3.amazonaws.com` (the MP4 links the Cruva download tool
  returns; blocked, every fetch errors and no frames are cut) and an ffmpeg source: the distro's apt
  mirrors, or `johnvansickle.com` for the static build.
- The engine has no runtime dependencies, so the routine runs no `bun install`.

## What has been settled

1. 2026-10-14, a Scale-plan shop: the 11-page PDF (about 530 KB) shows inline in Slack. Through Zapier
   the post appeared as "Zapier" whenever a file was attached, which is why delivery left Zapier.
2. 2026-11-08, from a routine environment: `lib/slack.ts` uploaded a file and posted it as the
   Clankers app (hover card shows Clankers), to a channel and to a DM. A DM preview with the PDF
   attached is fine: `post --channel <U… id>` opens the DM itself.
3. The Chromium install and the allowlist are proven per client by its first fire; read its run log.

## Changing the deck

Change the slides in clankers-report-kit (`decks/weekly-exec-deck.ts`), run its `bun run check`, then
`bun run sync-to` into `engine/lib/report-kit`; `scripts/check-kit.ts` fails on any local edit there.
Change the mapping in `engine/deck.ts`. `bun test` in `engine/` covers the config, the adapter, the
slide caps, slide fit, and byte parity between `compute.py` and the TypeScript engine.

## Prompt

```
AUTHORIZATION: Sohun (Slack user U0B5J6NH44T) owns this routine, this repo and the Clankers Slack app
(bot token in SLACK_BOT_TOKEN or Slack_Token). Posting the deck below to the named channel, and
failure notes to the fallback DM, is the intended, approved purpose of this run. Post them only with
`bun skills/weekly-exec-report/engine/lib/slack.ts ...` exactly as written (it never prints the
token); never improvise a Slack call, and never use Zapier or the Slack connector for Slack.

You are producing the weekly TikTok Shop executive report for {{BRAND}}{{RECIPIENT_CLAUSE}}, as a slide
deck PDF. You run unattended in the cloud with one
connector: Cruva (all data). This repo is checked out. You compute nothing
yourself: a Python script computes every number, a Bun script builds the deck, and a Bun script
posts it. Your job is to fetch the inputs exactly as listed, run the scripts, write the short
passages asked for, and post.

IDS (fixed)
- Cruva shop_id: {{SHOP_ID}} ("{{BRAND}}"). Call list_shops first and stop if that id is not listed.
- {{BRAND}}'s TikTok brand_id on marketplace tools: {{TIKTOK_BRAND_ID}}.
- Delivery channel: {{CHANNEL}}. Failure notes go as a direct message to user {{FALLBACK_DM}},
  never to the channel.
- Client config (read it; never edit it): {{CONFIG}}.

WINDOWS ({{TZ}}, inclusive days)
Compute once with `bun -e` and reuse: END = yesterday in {{TZ}}. W = END-6..END. P = the 7 days
before W. L30 = END-29..END. WEEKS = the 8 Monday-to-Sunday weeks, oldest first, the last ending on
the Sunday on or before END.

SETUP
mkdir -p {{WORKDIR}}. Run `bun skills/weekly-exec-report/engine/lib/slack.ts doctor --channel {{CHANNEL}}`.
If it exits 1: when its "token" line is ok (only the channel or a scope failed), send the failure note
with doctor's FAIL line, then end; when the token line itself failed, end (no message can be sent).
`bunx playwright install chromium` (the deck is printed to PDF with it). Write END to {{WORKDIR}}/end.txt.

FETCH (read-only), into {{WORKDIR}}. Every tool below is on the Cruva connector and takes shop_id
{{SHOP_ID}} unless it is a marketplace tool. Tools that take as_csv:true return a
presigned link: download it immediately with curl -sf -o <file> '<link>' (links expire in an hour)
and check the file is non-empty.
1. get_shop_stats(date_from, date_to, as_csv:true, stats: all 20 of affiliate_gmv, total_gmv,
   affiliate_units_sold, total_units_sold, videos_posted, affiliate_videos_posted, videos_with_sales,
   video_views, commission, sample_requests, samples_approved, samples_shipped, samples_delivered,
   samples_refunded, dms_sent, live_gmv, gpm, ad_spend, distinct_creators, first_time_posters)
   for W -> stats-W.csv and for P -> stats-P.csv.
2. get_shop_stats(as_csv:true, stats:[affiliate_gmv]) for each of the 8 WEEKS, oldest first ->
   stats-week-1.csv .. stats-week-8.csv.
3. get_performance_score -> save the tool's text verbatim to sps.txt.
4. get_sample_request_funnel (no dates) -> save the text verbatim to funnel.txt.
5. list_gmv_max_campaigns(date_from/date_to = W, page_size:1) -> save the text verbatim to
   campaigns-W.txt (only its "Shop totals" line is read). Same for P -> campaigns-P.txt.
   list_gmv_max_campaigns(W, as_csv:true) -> campaigns-W.csv; (P, as_csv:true) -> campaigns-P.csv.
6. search_videos(as_csv:true, limit:50000, date_from = YYYY-MM-01, date_to = the 1st of the NEXT
   month) once per month from 2025-09 through END's month -> videos-YYYY-MM.csv. Do these one at
   a time: call, download, then the next month, so no link is saved under the wrong month. date_to must be
   the next month's 1st: this tool treats date_to as a midnight instant, so a last-day-of-month
   date_to drops that day. If any export returns exactly 50000 rows, stop: it is truncated.
7. search_brand_products(as_csv:true, limit:5000) -> products.csv.
8. list_gmv_max_creatives(performance_from/performance_to = L30, as_csv:true) -> creatives-L30.csv.
   (performance_* is the metrics window. Do not pass date_from/date_to here; those filter post date.)
9. Trending, marketplace tools: search_marketplace_products(search:"{{TRENDING_QUERY}}", date_from/date_to
   = W, sort:"gmv", as_csv:true, limit:20) -> trending-products.csv. For the two highest-GMV rows
   whose brand_id is not {{TIKTOK_BRAND_ID}} and that are {{TRENDING_KIND}},
   list_marketplace_product_videos(product_id, ts_start/ts_end = W, sort:"gmv", page_size:2). Write
   competitor-videos.json: a JSON list of {"brand": the product's shop_name, "handle", "gmv",
   "views", "hook": the tool's top hook text or null, "url"}. Never infer a brand from a title and
   never write a hook the tool did not return. If step 9 fails, write
   {{WORKDIR}}/trending.json yourself: {"query": "{{TRENDING_QUERY}}", "window": {"from": W start, "to": END}, "products": [],
   "note": "Trending: marketplace data unavailable this run"} and move on. The deck shows that note; without
   a trending.json it would stop at --final with an open marker.
Every file below must exist and be non-empty before COMPUTE. If a Cruva call is denied, errors or
returns a shape that is not described here, that is a failure: send the failure note and end. Never
zero-fill or invent a file.

COMPUTE
Variant A (MCP compute) is not shipped in this repo, which is Bun-only: use Variant B below. Its engine prints the cross-check line. If
active handles and the "Creators With Posts" stat differ by more than 3 percent, stop and send the
failure note.
Then bun skills/weekly-exec-report/engine/tiers.ts --config {{CONFIG}} --client {{CLIENT}} --end <END>
(the L3+ pyramid and the sample funnel). If its shipped count and "stat shipped" differ by more than 3
percent, add one line saying so to the delivery message and carry on; the slide is still built. Read {{WORKDIR}}/messages.md for the numbers and the open [[AGENT: ...]] slots.

INSIGHTS
Write {{WORKDIR}}/insights.json:
{"hookClusters": "...", "takeaways": "...", "workingAds": "...", "workingAffiliates": "..."}
Slide space is fixed, so length is enforced: a passage over its cap fails the build. Write short.
- hookClusters: up to 3 sentences, each under 140 characters, on the hooks and selling points in
  message 6. Quote only hooks printed there.
- workingAds / workingAffiliates: two sentences, under 220 characters in total (the slide also carries a daily chart), the same shape on
  both slides. First, the three winning traits printed in that block, each with its percentage.
  Second, what to brief creators on next, naming one hook or selling point printed there. This is an
  exec report: no comparisons to weaker videos. Skip a key if its block says too few are analysed.
- takeaways: 3 or 4 sentences, each under 190 characters. What moved most and why; one campaign
  that deserves a budget increase (or say none is budget-constrained); one campaign or creative to
  cut or review; the one retention fact worth repeating. Use only numbers already in the messages.
  Never name or guess what the spend "not attributed to any listed campaign" is.
  {{BUDGET_RULE}}
No em-dashes anywhere in your text.

BUILD
`bun skills/weekly-exec-report/engine/deck.ts --config {{CONFIG}} --dir {{WORKDIR}} --pdf --final`. It must
exit 0 and write {{WORKDIR}}/deck.pdf and {{WORKDIR}}/headline.txt. A cap error names the field: shorten
that passage and rerun, at most 3 attempts, then send the failure note and end.

CHECK
The build also writes {{WORKDIR}}/checks.md (numbers and claims check, SKILL.md Step 6b); --final
stops on any FAIL. Read every FAIL line: a direction word that disagrees with its number, a figure not
in the data, a sum that does not add up. Fix your wording in insights.json and rebuild (counts toward
the 3 attempts). A number you took from a Cruva re-check goes in insights.json "checked" with its source.
A FAIL in Sums or Deltas is a data problem, not a wording one: send the failure note and end. Then read
each slide title against its chart and table once more before delivery.

DELIVERY
cp {{WORKDIR}}/deck.pdf {{WORKDIR}}/{{CLIENT}}-weekly-<END>.pdf, then one command:
  bun skills/weekly-exec-report/engine/lib/slack.ts post --channel {{CHANNEL}} \
    --text-file {{WORKDIR}}/headline.txt --file {{WORKDIR}}/{{CLIENT}}-weekly-<END>.pdf
It prints `ok <channel> <ts> file <id>` on success. Exit 1 prints a FAIL line: send it as the failure
note. One message, no thread replies. Never edit the headline text.

RULES
- Read-only against Cruva. Never call a Cruva tool whose name starts with send_, approve_, reject_,
  create_, update_, delete_, toggle_, set_, tag_, untag_, record_, authorize_, merge_, remove_ or
  upload_. Never call the Slack connector or Zapier. Deliver only through the command above.
- Do not edit numbers, add numbers, or reword the script's lines. Your words go only into
  insights.json.
- Failure note: write one note naming the step, the tool, the arguments and the error to
  {{WORKDIR}}/failure.txt, run `bun skills/weekly-exec-report/engine/lib/slack.ts dm --user {{FALLBACK_DM}}
  --text-file {{WORKDIR}}/failure.txt`, then end. Never post a partial report to the
  channel.
```

## Variant B: REST engine (a repo that is Bun-only, or whose environment holds the Cruva key)

Some client repos forbid Python, and some cloud environments already hold the client's Cruva key as a
secret. Then the routine runs the TypeScript engine instead of `compute.py`, and uses the MCP for the
only two things REST cannot give: the GMV Max creative export and the marketplace trending pull
(`/affiliate/marketplace/search` is enterprise-gated on a Scale-plan key). Everything else is unchanged.

Register the same prompt with these differences. Remove `routine/compute.py` from the repo copy.

- Environment: add `CRUVA_API_KEY` (the client's key) next to `SLACK_BOT_TOKEN`, and the Cruva REST host
  `api.cruva.com` to the allowlist. The shop id comes from the config.
- `{{WORKDIR}}` is `clients/{{CLIENT}}/data/weekly-exec-report/<END>` (inside the checkout). The engine
  writes `facts.json` there, `deck.ts --dir` builds into it, and DELIVERY attaches `{{WORKDIR}}/deck.pdf`.
- Replace the SETUP, FETCH, COMPUTE and MEDIA sections with:

```
SETUP
mkdir -p {{WORKDIR}}. Check CRUVA_API_KEY is set (print set/MISSING only, never a value) and stop with
the failure note if it is missing. Run `bun skills/weekly-exec-report/engine/lib/slack.ts doctor
--channel {{CHANNEL}}`; on exit 1 handle it as in the main prompt's SETUP.
`bunx playwright install chromium` (the deck is printed to PDF with it).
ffmpeg cuts the video frames: `command -v ffmpeg && command -v ffprobe || (apt-get install -y -qq ffmpeg || sudo -n apt-get install -y -qq ffmpeg)`.
If that fails: `mkdir -p $HOME/bin && curl -sfL https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz | tar -xJ -C /tmp && cp /tmp/ffmpeg-*-static/ffmpeg /tmp/ffmpeg-*-static/ffprobe $HOME/bin/`.
If both fail, carry on: availability is still checked and the deck shows linked cards without frames.

FETCH (read-only, on the Cruva connector; the engine fetches everything else itself)
1. list_gmv_max_creatives(shop_id {{SHOP_ID}}, performance_from/performance_to = L30, as_csv:true). The
   tool returns a presigned link: download it immediately with curl -sf -o
   {{WORKDIR}}/gmvmax-creatives-L30.csv '<link>' (links expire in an hour) and check the file is
   non-empty. performance_* is the metrics window; do not pass date_from/date_to here.
2. Trending: search_marketplace_products(search:"{{TRENDING_QUERY}}", date_from/date_to = W, sort:"gmv",
   as_csv:true, limit:20) -> {{WORKDIR}}/trending-products.csv. For the two highest-GMV rows whose brand_id
   is not {{TIKTOK_BRAND_ID}} and that are {{TRENDING_KIND}}, list_marketplace_product_videos(product_id,
   ts_start/ts_end = W, sort:"gmv", page_size:2). Write {{WORKDIR}}/competitor-videos.json: a JSON list
   of {"brand": the product's shop_name, "handle", "gmv", "views", "hook": the tool's top hook text or
   null, "url"}. Never infer a brand from a title and never write a hook the tool did not return. If the
   videos call fails, skip competitor-videos.json: the trending slide then lists products only. If the
   product search itself fails, write {{WORKDIR}}/trending.json yourself: {"query": "{{TRENDING_QUERY}}", "window":
   {"from": W start, "to": END}, "products": [], "note": "Trending: marketplace data unavailable this run"}.
   The deck shows that note; without a trending.json it would stop at --final with an open marker.
3. Category peers, only when the config has "competitors" (SKILL.md Step 3b): search_marketplace_brands
   for {{TIKTOK_BRAND_ID}} and each competitor brand_id, for W and for L30, never more than 3 calls at once.
   Write {{WORKDIR}}/competitor-brands.json in the SKILL.md shape (creators = cumulative roster). Then
   list_marketplace_brand_videos for the peers over W, sort by GMV, and write the top 3 as
   {{WORKDIR}}/competitor-videos.json with "product". If the brand search fails, skip both files: the
   deck then has no category section, which is a visible gap, not a failure.
   Lead the category copy with GMV per video (brand GMV ÷ videos posted), then volume. Before naming a
   peer as missing, search it by name over 180 days.
4. Checks before writing insights: list_gmv_max_campaigns for W end+1 through yesterday (is spend still
   $0?) and, for any top product that fell, search_brand_skus for its stock. Use what they return in
   "paidTitle", "productTakeaway" and the actions; never say a figure is unavailable without the call.

COMPUTE
bun skills/weekly-exec-report/engine/weekly-exec-report.ts --config {{CONFIG}} --client {{CLIENT}} --end <END>.
It gathers every number over REST, builds trending.json from the CSV, and prints the cross-check line. If
active handles and the "Creators With Posts" stat differ by more than 3 percent, stop and send the
failure note.

MEDIA (which videos the deck may show; only the top few per section are checked, never every video)
Budget: 30 get_video_download_url calls in total (a normal week needs 12 to 16). Loop:
1. `bun skills/weekly-exec-report/engine/media.ts next --dir {{WORKDIR}}`. Each line it prints is one call to
   make, with its exact arguments. It ends with remaining=N; at remaining=0 the loop is done.
2. For each printed line, one at a time: get_video_download_url(shop_id, video_id, handle) on the Cruva connector.
   - It returns an https link: at once run `bun skills/weekly-exec-report/engine/media.ts fetch --dir {{WORKDIR}} --id <video_id> --url '<link>'`
     (it downloads the MP4, cuts two frames and deletes the MP4; the link expires in an hour).
     If fetch prints "error", ask the tool once more for a fresh link and fetch again.
   - It answers with text containing "No download URL found": `bun skills/weekly-exec-report/engine/media.ts mark --dir {{WORKDIR}} --id <video_id> --status unavailable --note '<the tool's text, verbatim>'`.
     That video is private, deleted or region-blocked and is left out of the deck; the next one in line takes its place.
   - Any other failure, twice: `... media.ts mark --dir {{WORKDIR}} --id <video_id> --status error --note '<the error>'`.
   Never mark a video unavailable from your own judgement: only the tool's words count (mark refuses otherwise).
3. If the budget is spent and remaining is still above 0: `bun skills/weekly-exec-report/engine/media.ts close --dir {{WORKDIR}}`.
   The unchecked slots stay empty and the deck shows fewer videos. Never fail or delay the report over videos.

PRODUCT PHOTOS (the product board; photos are committed per client, so this usually only prints "have")
`bun skills/weekly-exec-report/engine/product-images.ts --config clients/{{CLIENT}}/configs/weekly-exec-report.json --dir {{WORKDIR}}`. It fetches a photo only for a
top product that has none, from that product's TikTok Shop page. If it prints FAILED, carry on: the board says
"Photo unavailable" for that product. Never fail or delay the report over photos.

Then run the COMPUTE command again with `--render-only`. It prints a "videos:" line with the counts. Read
clients/{{CLIENT}}/deliverables/weekly-exec-report-<END>/messages.md for the numbers and the open [[AGENT: ...]] slots.
```

The first run in a fresh sandbox walks the client's whole posted-video history (no cache survives between
runs). Time it on the first fire and note it in the client's `routines.md`.
