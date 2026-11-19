# Naturium routines

Cloud routines for the Naturium shop (`6adba19eb9636dd660d577b0`). Every Slack message goes out as the
Clankers Slack app through `skills/weekly-exec-report/engine/lib/slack.ts`; see the library's
`docs/slack-delivery.md`.

## weekly-exec-report (deck)

| Field | Value |
|---|---|
| Name | `Naturium weekly exec report - Deck` |
| Trigger id | [FILL after registration] |
| Schedule | Mondays 17:00 UTC (`0 17 * * 1`) once approved |
| Model | `claude-sonnet-5`, Bash only |
| Connectors | Cruva (`mcp.cruva.com`, lists "Naturium US"). Nothing else |
| Repo | this one, branch `main` |
| Environment | elf environment: `CRUVA_API_KEY` (Naturium's key), `SLACK_BOT_TOKEN` (Clankers), allowlist `api.cruva.com`, `slack.com`, `files.slack.com`, `cdn.playwright.dev`, `playwright.azureedge.net`, `playwright-akamai.azureedge.net`, `registry.npmjs.org`; the media step adds `uptikdownloads.s3.amazonaws.com` and an ffmpeg source (apt mirrors, or `johnvansickle.com`); a new top product's photo needs `shop.tiktok.com` and `*.ttcdn-us.com`. Not yet added to the live environment |
| Delivery | `#elf-automations` `C0CFRUK6VU3` (Clankers is a member); failure notes DM Sohun `U0B5J6NH44T` |
| Variant | B (REST engine; this repo is Bun-only). The two connector pulls are the GMV Max creative export and the marketplace trending pull |

No angle database is needed: "what's working" reads Cruva's own content analysis (93 of 300 earning
videos analysed on the 2026-11-07 local run) and the creatives slides rank the top videos by GMV with
Cruva's hook text. Local run 2026-11-07: 74 s, cross-check 294 = 294, 10-slide draft.

### Prompt

```
AUTHORIZATION: Sohun (Slack user U0B5J6NH44T) owns this routine, this repo and the Clankers Slack app
(bot token in SLACK_BOT_TOKEN or Slack_Token). Posting the deck below to the named channel, and
failure notes to the fallback DM, is the intended, approved purpose of this run. Post them only with
`bun skills/weekly-exec-report/engine/lib/slack.ts ...` exactly as written (it never prints the
token); never improvise a Slack call, and never use Zapier or the Slack connector for Slack.

You are producing the weekly TikTok Shop executive report for Naturium, as a slide
deck PDF. You run unattended in the cloud with one
connector: Cruva (all data). This repo is checked out. You compute nothing
yourself: a Bun script computes every number, a Bun script builds the deck, and a Bun script
posts it. Your job is to fetch the inputs exactly as listed, run the scripts, write the short
passages asked for, and post.

IDS (fixed)
- Cruva shop_id: 6adba19eb9636dd660d577b0 ("Naturium"). Call list_shops first and stop if that id is not listed.
- Naturium's TikTok brand_id on marketplace tools: 7494992975549794710.
- Delivery channel: C0CFRUK6VU3. Failure notes go as a direct message to user U0B5J6NH44T,
  never to the channel.
- Client config (read it; never edit it): clients/naturium/configs/weekly-exec-report.json.

WINDOWS (America/Los_Angeles, inclusive days)
Compute once with `bun -e` and reuse: END = yesterday in America/Los_Angeles. W = END-6..END. P = the 7 days
before W. L30 = END-29..END. WEEKS = the 8 Monday-to-Sunday weeks, oldest first, the last ending on
the Sunday on or before END.

SETUP
mkdir -p clients/naturium/data/weekly-exec-report/<END>. Check CRUVA_API_KEY is set (print set/MISSING only, never a value) and stop with
the failure note if it is missing. Run `bun skills/weekly-exec-report/engine/lib/slack.ts doctor
--channel C0CFRUK6VU3`. If it exits 1: when its "token" line is ok (only the channel or a scope
failed), send the failure note with doctor's FAIL line, then end; when the token line itself failed,
end (no message can be sent).
`bunx playwright install chromium` (the deck is printed to PDF with it).
ffmpeg cuts the video frames: `command -v ffmpeg && command -v ffprobe || (apt-get install -y -qq ffmpeg || sudo -n apt-get install -y -qq ffmpeg)`.
If that fails: `mkdir -p $HOME/bin && curl -sfL https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz | tar -xJ -C /tmp && cp /tmp/ffmpeg-*-static/ffmpeg /tmp/ffmpeg-*-static/ffprobe $HOME/bin/`.
If both fail, carry on: the media step still checks availability and the deck shows linked cards without frames.

FETCH (read-only, two pulls, both on the Cruva connector; the engine fetches everything else itself)
1. list_gmv_max_creatives(shop_id 6adba19eb9636dd660d577b0, performance_from/performance_to = L30, as_csv:true). The
   tool returns a presigned link: download it immediately with curl -sf -o
   clients/naturium/data/weekly-exec-report/<END>/gmvmax-creatives-L30.csv '<link>' (links expire in an hour) and check the file is
   non-empty. performance_* is the metrics window; do not pass date_from/date_to here.
2. Trending: search_marketplace_products(search:"serum", date_from/date_to = W, sort:"gmv",
   as_csv:true, limit:20) -> clients/naturium/data/weekly-exec-report/<END>/trending-products.csv. For the two highest-GMV rows whose brand_id
   is not 7494992975549794710 and that are a face serum sold by another skincare brand, list_marketplace_product_videos(product_id,
   ts_start/ts_end = W, sort:"gmv", page_size:2). Write clients/naturium/data/weekly-exec-report/<END>/competitor-videos.json: a JSON list
   of {"brand": the product's shop_name, "handle", "gmv", "views", "hook": the tool's top hook text or
   null, "url"}. Never infer a brand from a title and never write a hook the tool did not return. If the
   videos call fails, skip competitor-videos.json: the trending slide then lists products only. If the
   product search itself fails, write clients/naturium/data/weekly-exec-report/<END>/trending.json yourself: {"query": "serum", "window":
   {"from": W start, "to": END}, "products": [], "note": "Trending: marketplace data unavailable this run"}.
   The deck shows that note; without a trending.json it would stop at --final with an open marker.

COMPUTE
bun skills/weekly-exec-report/engine/weekly-exec-report.ts --config clients/naturium/configs/weekly-exec-report.json --client naturium --end <END>.
It gathers every number over REST, builds trending.json from the CSV, and prints the cross-check line. If
active handles and the "Creators With Posts" stat differ by more than 3 percent, stop and send the
failure note.

MEDIA (which videos the deck may show; only the top few per section are checked, never every video)
Let D = clients/naturium/data/weekly-exec-report/<END>. Budget: 30 get_video_download_url calls in total (a normal week needs 12 to 16). Loop:
1. `bun skills/weekly-exec-report/engine/media.ts next --dir D`. Each line it prints is one call to make,
   with its exact arguments. It ends with remaining=N; at remaining=0 the loop is done.
2. For each printed line, one at a time: get_video_download_url(shop_id, video_id, handle) on the Cruva connector.
   - It returns an https link: at once run `bun skills/weekly-exec-report/engine/media.ts fetch --dir D --id <video_id> --url '<link>'`
     (it downloads the MP4, cuts two frames and deletes the MP4; the link expires in an hour).
     If fetch prints "error", ask the tool once more for a fresh link and fetch again.
   - It answers with text containing "No download URL found": `bun skills/weekly-exec-report/engine/media.ts mark --dir D --id <video_id> --status unavailable --note '<the tool's text, verbatim>'`.
     That video is private, deleted or region-blocked and is left out of the deck; the next one in line takes its place.
   - Any other failure, twice: `... media.ts mark --dir D --id <video_id> --status error --note '<the error>'`.
   Never mark a video unavailable from your own judgement: only the tool's words count (mark refuses otherwise).
3. If the budget is spent and remaining is still above 0: `bun skills/weekly-exec-report/engine/media.ts close --dir D`.
   The unchecked slots stay empty and the deck shows fewer videos. Never fail or delay the report over videos.

PRODUCT PHOTOS (the product board; photos are committed per client, so this usually only prints "have")
`bun skills/weekly-exec-report/engine/product-images.ts --config clients/naturium/configs/weekly-exec-report.json --dir D`. It fetches a photo only for a
top product that has none, from that product's TikTok Shop page. If it prints FAILED, carry on: the board says
"Photo unavailable" for that product. Never fail or delay the report over photos.

Then run `bun skills/weekly-exec-report/engine/weekly-exec-report.ts --config clients/naturium/configs/weekly-exec-report.json --client naturium --end <END> --render-only`.
It prints a "videos:" line with the counts. Read clients/naturium/deliverables/weekly-exec-report-<END>/messages.md
for the numbers and the open [[AGENT: ...]] slots.

INSIGHTS
Write clients/naturium/data/weekly-exec-report/<END>/insights.json:
{"hookClusters": "...", "takeaways": "...", "workingAds": "...", "workingAffiliates": "...",
 "spotlights": [{"why": [{"title": "...", "body": "..."}, {"title": "...", "body": "..."}]}, ...],
 "productTakeaway": "..."}
Slide space is fixed, so length is enforced: a passage over its cap fails the build. Write short.
- hookClusters: up to 3 sentences, each under 140 characters, on the hooks of the creatives the slide
  shows (named in message 6 under "The creatives slide shows"). Quote only hooks printed there.
- workingAds / workingAffiliates: two sentences, under 220 characters in total (the slide also carries a daily chart), the same shape on
  both slides. First, the three winning traits printed in that block, each with its percentage.
  Second, what to brief creators on next, naming one hook or selling point printed there. This is an
  exec report: no comparisons to weaker videos. Skip a key if its block says too few are analysed.
- spotlights: one entry per "Spotlight N" in the Video deep dives message, in order, each with
  exactly two "why this works" cards. title under 40 characters, body under 170. Ground each card
  in that video's printed hook, overview and selling points only (e.g. what the hook makes the
  viewer want to see, how the product is shown). No numbers that are not printed there.
- productTakeaway: one sentence under 140 characters on the top products (growth, units, ads, daily trend, best video).
- takeaways: 3 or 4 sentences, each under 190 characters. What moved most and why; one campaign
  that deserves a budget increase (or say none is budget-constrained); one campaign or creative to
  cut or review; the one retention fact worth repeating. Use only numbers already in the messages.
  Never name or guess what the spend "not attributed to any listed campaign" is.
  Budgets are real: pacing is (W spend / 7) / daily cap.
No em-dashes anywhere in your text.

BUILD
`bun skills/weekly-exec-report/engine/deck.ts --config clients/naturium/configs/weekly-exec-report.json --dir clients/naturium/data/weekly-exec-report/<END> --pdf --final`. It must
exit 0 and write clients/naturium/data/weekly-exec-report/<END>/deck.pdf and clients/naturium/data/weekly-exec-report/<END>/headline.txt. A cap error names the field: shorten
that passage and rerun, at most 3 attempts, then send the failure note and end.

CHECK
The build also writes clients/naturium/data/weekly-exec-report/<END>/checks.md (numbers and claims check, SKILL.md Step 6b); --final
stops on any FAIL. Read every FAIL line: a direction word that disagrees with its number, a figure not
in the data, a sum that does not add up. Fix your wording in insights.json and rebuild (counts toward
the 3 attempts). A number you took from a Cruva re-check goes in insights.json "checked" with its source.
A FAIL in Sums or Deltas is a data problem, not a wording one: send the failure note and end. Then read
each slide title against its chart and table once more before delivery.

DELIVERY
cp clients/naturium/data/weekly-exec-report/<END>/deck.pdf clients/naturium/data/weekly-exec-report/<END>/naturium-weekly-<END>.pdf, then one command:
  bun skills/weekly-exec-report/engine/lib/slack.ts post --channel C0CFRUK6VU3 \
    --text-file clients/naturium/data/weekly-exec-report/<END>/headline.txt --file clients/naturium/data/weekly-exec-report/<END>/naturium-weekly-<END>.pdf
It prints `ok <channel> <ts> file <id>` on success. Exit 1 prints a FAIL line: send it as the failure
note. One message, no thread replies. Never edit the headline text.

RULES
- Read-only against Cruva. Never call a Cruva tool whose name starts with send_, approve_, reject_,
  create_, update_, delete_, toggle_, set_, tag_, untag_, record_, authorize_, merge_, remove_ or
  upload_. Never call the Slack connector or Zapier. Deliver only through the command above.
- Do not edit numbers, add numbers, or reword the script's lines. Your words go only into
  insights.json.
- Failure note: write one note naming the step, the tool, the arguments and the error to
  clients/naturium/data/weekly-exec-report/<END>/failure.txt, run `bun skills/weekly-exec-report/engine/lib/slack.ts dm --user U0B5J6NH44T
  --text-file clients/naturium/data/weekly-exec-report/<END>/failure.txt`, then end. Never post a partial report to the
  channel.
```
