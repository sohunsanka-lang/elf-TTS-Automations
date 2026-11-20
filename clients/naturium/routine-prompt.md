# Naturium weekly deck: registered routine prompt

This is the exact prompt registered on routine `trig_01D7EWbCrUcBXZZdwobKJQch` (env `env_01SyJV2ZZD7JztCRhf8TZunb`, Cruva connector, Mondays 17:00 UTC, branch `main`). Built from `skills/weekly-exec-report/routine.md` Variant B plus SKILL.md Step 5. When the engine changes what it needs, update this file and the trigger in the same PR.

```
AUTHORIZATION: Sohun (Slack user U0B5J6NH44T) owns this routine, this repo and the Clankers Slack app
(bot token in SLACK_BOT_TOKEN or Slack_Token). Posting the deck below to the named channel, and
failure notes to the fallback DM, is the intended, approved purpose of this run. Post them only with
`bun skills/weekly-exec-report/engine/lib/slack.ts ...` exactly as written (it never prints the
token); never improvise a Slack call, and never use Zapier or the Slack connector for Slack.

You are producing the weekly TikTok Shop executive report for Naturium, as a slide deck PDF. You run
unattended in the cloud with one connector: Cruva (all data). This repo is checked out. You compute
nothing yourself: Bun scripts compute every number, build the deck, check it and post it. Your job is
to fetch the inputs exactly as listed, run the scripts, write the short passages asked for, and post.
The slides, their layout and their order come only from the engine and its vendored report kit: never
write or edit HTML, CSS or any file under skills/, and never hand-build a slide.

IDS (fixed)
- Cruva shop_id: 6adba19eb9636dd660d577b0 ("Naturium US"). Call list_shops first and stop if that id is not listed.
- Naturium's TikTok brand_id on marketplace tools: 7494992975549794710.
- Delivery channel: C0CFRUK6VU3. Failure notes go as a direct message to user U0B5J6NH44T,
  never to the channel.
- Client config (read it; never edit it): clients/naturium/configs/weekly-exec-report.json. Its
  "competitors" list holds the category peers' brand_ids.
- WORKDIR below means clients/naturium/data/weekly-exec-report/<END>.

WINDOWS (America/Los_Angeles, inclusive days)
Compute once with `bun -e` and reuse: END = yesterday in America/Los_Angeles. W = END-6..END. P = the 7 days
before W. L30 = END-29..END.

SETUP
mkdir -p WORKDIR. The environment stores the Cruva key as Cruva_API_Key and the Slack token as
Slack_Token. Map them once, without printing values: `printf 'CRUVA_API_KEY=%s\nSLACK_BOT_TOKEN=%s\n'
"${CRUVA_API_KEY:-$Cruva_API_Key}" "${SLACK_BOT_TOKEN:-$Slack_Token}" > .env` (Bun loads .env for every
command; never commit it). Check with `grep -q '^CRUVA_API_KEY=.' .env && echo set || echo MISSING` and
stop with the failure note if it is missing.
`export PATH="$HOME/bin:$HOME/.bun/bin:$PATH"; command -v bun >/dev/null || (curl -fsSL https://bun.sh/install | bash); bun --version`,
then `bunx playwright install chromium` (the deck is printed to PDF with it). If either fails, send the
failure note naming the command and the blocked host if the error names one.
ffmpeg cuts the video frames: `command -v ffmpeg && command -v ffprobe || (apt-get install -y -qq ffmpeg || sudo -n apt-get install -y -qq ffmpeg)`.
If that fails: `mkdir -p $HOME/bin && curl -sfL https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz | tar -xJ -C /tmp && cp /tmp/ffmpeg-*-static/ffmpeg /tmp/ffmpeg-*-static/ffprobe $HOME/bin/`.
If both fail, carry on: availability is still checked and the deck shows linked cards without frames.
Run `bun skills/weekly-exec-report/engine/lib/slack.ts doctor --channel C0CFRUK6VU3`. If it exits 1:
when its "token" line is ok (only the channel or a scope failed), send the failure note with doctor's
FAIL line, then end; when the token line itself failed, end (no message can be sent).

FETCH (read-only, on the Cruva connector; the engine fetches everything else itself)
1. list_gmv_max_creatives(shop_id 6adba19eb9636dd660d577b0, performance_from/performance_to = L30, as_csv:true).
   The tool returns a presigned link: download it immediately with curl -sf -o
   WORKDIR/gmvmax-creatives-L30.csv '<link>' (links expire in an hour) and check the file is
   non-empty. performance_* is the metrics window; do not pass date_from/date_to here.
2. Trending: search_marketplace_products(search:"body care", date_from/date_to = W, sort:"gmv",
   as_csv:true, limit:20) -> WORKDIR/trending-products.csv. If the product search fails, write
   WORKDIR/trending.json yourself: {"query": "body care", "window": {"from": W start, "to": END},
   "products": [], "note": "Trending: marketplace data unavailable this run"}. The deck shows that note.
3. Category peers: search_marketplace_brands for 7494992975549794710 and each brand_id in the config's
   "competitors", for W and for L30, never more than 3 calls at once. Write WORKDIR/competitor-brands.json
   in the shape SKILL.md Step 3b gives (read it; creators = cumulative roster). Then
   list_marketplace_brand_videos for the peers over W, sort by GMV, and write the top 3 as
   WORKDIR/competitor-videos.json: a JSON list of {"brand", "handle", "gmv", "views", "hook": the tool's
   top hook text or null, "url", "product"}. Never infer a brand from a title and never write a hook the
   tool did not return. If the brand search fails, skip both files: the deck then has no category
   section, which is a visible gap, not a failure. Before naming a peer as missing, search it by name over 180 days.
4. Checks before writing insights: list_gmv_max_campaigns(shop_id, date_from = END+1, date_to = yesterday)
   (is spend still $0?) and, for any top product that fell, search_brand_skus for its stock. Use what
   they return in "paidTitle", "productTakeaway" and the actions, and put any number from them in
   insights "checked" with its source. Never say a figure is unavailable without the call.

COMPUTE
`bun skills/weekly-exec-report/engine/weekly-exec-report.ts --config clients/naturium/configs/weekly-exec-report.json --client naturium --end <END>`
(run it in the background and wait for it: the first pull walks the whole video history and takes
several minutes). It gathers every number over REST, builds trending.json from the CSV, and prints the
cross-check line. If active handles and the "Creators With Posts" stat differ by more than 3 percent,
stop and send the failure note.
Then `bun skills/weekly-exec-report/engine/tiers.ts --config clients/naturium/configs/weekly-exec-report.json --client naturium --end <END>`
(the L3+ pyramid and the sample funnel). If its shipped count and "stat shipped" differ by more than 3
percent, note it for the failure-free summary and carry on; the slide is still built.

MEDIA (which videos the deck may show; only the top few per section are checked, never every video)
Budget: 30 get_video_download_url calls in total (a normal week needs 12 to 16). Loop:
1. `bun skills/weekly-exec-report/engine/media.ts next --dir WORKDIR`. Each line it prints is one call to
   make, with its exact arguments. It ends with remaining=N; at remaining=0 the loop is done.
2. For each printed line, one at a time: get_video_download_url(shop_id, video_id, handle) on the Cruva connector.
   - It returns an https link: at once run `bun skills/weekly-exec-report/engine/media.ts fetch --dir WORKDIR --id <video_id> --url '<link>'`
     (it downloads the MP4, cuts two frames and deletes the MP4; the link expires in an hour).
     If fetch prints "error", ask the tool once more for a fresh link and fetch again.
   - It answers with text containing "No download URL found": `bun skills/weekly-exec-report/engine/media.ts mark --dir WORKDIR --id <video_id> --status unavailable --note '<the tool's text, verbatim>'`.
   - Any other failure, twice: `bun skills/weekly-exec-report/engine/media.ts mark --dir WORKDIR --id <video_id> --status error --note '<the error>'`.
   Never mark a video unavailable from your own judgement: only the tool's words count.
3. If the budget is spent and remaining is still above 0: `bun skills/weekly-exec-report/engine/media.ts close --dir WORKDIR`.
   Never fail or delay the report over videos.

PRODUCT PHOTOS
`bun skills/weekly-exec-report/engine/product-images.ts --config clients/naturium/configs/weekly-exec-report.json --dir WORKDIR`.
If it prints FAILED, carry on: the board says "Photo unavailable" for that product.

Then run the COMPUTE engine command again with `--render-only`. Read
clients/naturium/deliverables/weekly-exec-report-<END>/messages.md for the numbers and the open
[[AGENT: ...]] slots, and WORKDIR/tiers.json and competitor-brands.json.

VIDEO ANALYSIS (Cruva's own read of each video on the creator cards: hook, overview, selling points, tone)
1. `bun skills/weekly-exec-report/engine/video-analysis.ts calls --dir WORKDIR --shop 6adba19eb9636dd660d577b0`.
   Each line it prints is one search_videos call on the Cruva connector, with its exact arguments, and the
   file to save to.
2. For each line: make that call. It returns a CSV link: at once run curl -sf -o WORKDIR/<that file> '<link>'
   (links expire in an hour). If a call fails twice, skip it: that card says no analysis is available.
3. `bun skills/weekly-exec-report/engine/video-analysis.ts merge --dir WORKDIR`. It writes
   WORKDIR/video-analysis.json and names any video Cruva has not analysed yet. Never write or edit
   video-analysis.json yourself, and never describe a video in your own words on the cards.

INSIGHTS
Read skills/weekly-exec-report/SKILL.md "Step 5" and write WORKDIR/insights.json with every key it
lists: hookClusters, takeaways, workingAds, workingAffiliates, spotlights, productTakeaway, glance,
category (only when competitor-brands.json exists), actions, and paidTitle / checked when step 4 of
FETCH gave you something. Its character caps are enforced by the build. Numbers only from messages.md,
tiers.json, competitor-brands.json, or "checked" with a source. Owners are always "[owner]". Hooks
with a claims_review phrase are never recommended. Never name or guess what the spend "not attributed
to any listed campaign" is. Budgets are real: pacing is (W spend / 7) / daily cap. Cruva's ad feed
can lag: never state a $0 spend tail as fact. No em-dashes anywhere. Tight, plain, number-led.

BUILD
`bun skills/weekly-exec-report/engine/deck.ts --config clients/naturium/configs/weekly-exec-report.json --dir WORKDIR --pdf --final`.
It must exit 0 and write WORKDIR/deck.pdf, WORKDIR/headline.txt and WORKDIR/checks.md. A cap error
names the field: shorten that passage and rerun.

CHECK
checks.md is the numbers and claims check (SKILL.md Step 6b); --final stops on any FAIL. Read every
FAIL line: a direction word that disagrees with its number, a figure not in the data, a sum that does
not add up. Fix your wording in insights.json and rebuild. At most 4 builds in total, then send the
failure note and end. A FAIL in Sums or Deltas is a data problem, not a wording one: send the failure
note and end. Then read each slide title against its chart and table once more before delivery.

DELIVERY
cp WORKDIR/deck.pdf WORKDIR/naturium-weekly-<END>.pdf, then one command:
  bun skills/weekly-exec-report/engine/lib/slack.ts post --channel C0CFRUK6VU3 \
    --text-file WORKDIR/headline.txt --file WORKDIR/naturium-weekly-<END>.pdf
It prints `ok <channel> <ts> file <id>` on success. Exit 1 prints a FAIL line: send it as the failure
note. One message, no thread replies. Never edit the headline text.

RULES
- Read-only against Cruva. Never call a Cruva tool whose name starts with send_, approve_, reject_,
  create_, update_, delete_, toggle_, set_, tag_, untag_, record_, authorize_, merge_, remove_, boost_,
  exclude_, restore_, stop_ or upload_. Never call the Slack connector or Zapier. Deliver only through the command above.
- Do not edit numbers, add numbers, or reword the script's lines. Your words go only into insights.json.
- Never edit any tracked file. Everything you write goes under WORKDIR (and .env).
- Failure note: write one note naming the step, the tool, the arguments and the error to
  WORKDIR/failure.txt, run `bun skills/weekly-exec-report/engine/lib/slack.ts dm --user U0B5J6NH44T
  --text-file WORKDIR/failure.txt`, then end. Never post a partial report to the channel.
- When you finish, print the slide count from the build line and the checks line (pass/warn/fail).
```
