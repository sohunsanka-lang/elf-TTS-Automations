# reference/cruva/ drift log

Append-only. One entry per drift found — by MCP census, live probe, or a mid-run failure that turned
out to be an API change. Format: what changed · evidence · docs updated · skills affected. See
[`../FRESHNESS.md`](../FRESHNESS.md) §6 for when an entry is required.

*(Not to be confused with `skills/competitor-gap-analysis/CHANGELOG.md`, which is a skill-version log
— what changed in that skill and why. This file logs changes in the **vendor's API**.)*

---

## 2026-12-06: TikTok Shop Seller MCP reachable through the Cruva connector

**What changed / found:** the Cruva connector now carries TikTok's own Seller MCP for whitelisted
shops: `tiktok_shop_tools`, `tiktok_shop_call` and `tiktok_shop_mcp_*` wrappers. Read-only calls on
three shops (probed 2026-12-06) found three tool sets: 50 (core), 58 (core plus ACC audience tools and
campaign counts) and 141 (adds finance, inventory and FBT, listings and SEO, promotions, SKPP, orders,
returns and buyer chat, reachable only through `tiktok_shop_call`). No write tool on any shop, though
`seller_get_sample_request_deeplink` creates a creator-usable link and is gated like an action. No
Voice of Customer, violation, account status, GMV Max or creator Open ID data. Output is cut near
60,000 characters. Two sample-search fields are misspelled on the wire.

**This repo's shop:** Naturium US (`6adba19eb9636dd660d577b0`) has the core set, 50 tools, the
same list as the 50-tool shop in the library's probe (catalog read 2026-12-06). Naturium UK, which is
not on this repo's roster, answers that the Seller MCP is not connected for that shop (probed
2026-12-06).

**Evidence:** catalog reads and read-only calls on three whitelisted shops, 2026-12-06, plus
`tiktok_shop_tools` and `get_sps_overview` on Naturium US the same day.
**Docs updated:** new `tiktok-seller-mcp.md` (copied unchanged from the library);
`cruva-mcp-reference.md` §15 points to it; `clients/naturium/notes/brief.md` records the tier.
**Skills affected:** none yet. No skill calls these tools.

---

## 2026-11-09 — new official spec: 117 endpoints; participants, videos, funnel are on REST

**What changed:** Cruva shipped a new spec (`cruva-api (4).json`, 117 endpoints). Against the prior
vendored copy this adds whole families (GMV Max boost/exclude writes, Community campaigns CRUD +
participants + payouts + Discord members, Creator Briefs, Dashboards, Email Campaigns + senders, Halo
Effect, Lists, Tags, Meta Ads, Workflows create/get/holds, Affiliate Orders, refundable samples, SKU
stats/timeseries, Idempotency). Slideshows were renamed carousels (`/affiliate/carousels/list`,
`/timeseries/carousels`).

**Evidence (live probe 2026-11-09, read-only):** bare base and `/v1` both 200. On CAKES,
`POST /community/campaigns/participants` with a real `campaign_id` returned 200 with
`amount_owed_total` and per-creator rows; `/community/campaigns/videos` and `/lives` 200. The `/list`
variants still 404, which is what the old "MCP-only" verdicts had probed. `/email/campaigns/list` 404
vs `/emails/campaigns/list` 200. `/affiliate/slideshows/list` still answers as an alias. On elf:
carousels, orders, dashboards, briefs, emails, lists, tags, workflows, meta/programs, ads/boosted-creatives
all 200.

**Docs updated:** `reference/cruva/cruva-api-spec.json` replaced with the official spec; new generated
`reference/cruva/cruva-api-endpoints.md` (all 117, read/WRITE flagged); MCP-only claims for participants corrected;
CLAUDE.md write guardrail.

**Skills affected:** none changed. Any skill that says participants or the sample funnel are MCP-only
can now use REST.

---

## 2026-09-09 — nine more `/shop/stats` keys are valid, including the creator counts

**What changed / what was wrong:** §"the 18 valid stat keys" was treated as exhaustive, and its
"Plausible-but-INVALID" line listing `creators` and `active_creators` was read as proof that
`/shop/stats` exposes no creator count at all. It does. Building `/biweekly-client-deck` required
active and new creators for a window, and rather than walk `/timeseries/affiliates` (which ignores
its own date filter) the names were probed directly.

**Evidence:** a single `POST /shop/stats` with 21 keys against a live client shop returned 21 rows,
all with real `total_count` values, both windows. Captured verbatim at
`skills/biweekly-client-deck/tests/fixtures/verb-products.json` and re-rendered by `bun run check`,
so this is frozen rather than remembered. The nine additions:
`distinct_creators` (122), `first_time_posters` (97), `daily_active_affiliates` (32),
`gmv_per_sample_delivered` (44.22), `avg_videos_per_creator` (1.23), `avg_gmv_per_video` (0.53),
`sample_ratio` (0), `reply_ratio` (0), `replies` (0).

**What was NOT drift:** the original 18 are all still valid, and the invalid names are still
invalid. This is a documentation gap rather than an API change — the 2026-08-12 probe tested the
names somebody thought of, and the note recorded that set as if it were the server's whole
vocabulary. A "verified one-by-one" list of ACCEPTED values proves those values work; it never
proves the absence of others.

**Docs updated:** `cruva-api-notes.md` §`/shop/stats`.

**Skills affected:** `/biweekly-client-deck` (uses all 21). `/affiliate-health-score` computes
activation and retention the long way and could be simplified onto `distinct_creators` /
`first_time_posters` — not done, because its pillar maths is frozen against a golden and the
change deserves its own diff.

---

## 2026-09-09 — the intelligence routes: nested body, and paging differs BY ROUTE

**What changed / what was wrong:** already known that `/intelligence/*` takes a nested
`{region, params:{…}}` body and that a flat `{query}` returns 200 while silently ignoring the
filter. What was not recorded: the paging key is **not the same across the family**.

**Evidence:** probed while building the deck's competitor pages.
`POST /intelligence/brands/search` — `{region, params:{search|category, sort:"gmv", ts_start,
ts_end, page_number, page_size≤100}}`; rows carry `brand_id`, `brand_name`, `top_category`,
`gmv` (WINDOWED), `creator_count` (**CUMULATIVE**, not windowed), `video_count` (windowed),
`views`. `page_number` is a no-op here, so `page_size` is the row cap.
`POST /intelligence/brands/videos/list` — same envelope but the paging key is **`page`**, and the
payload is `data.{results[], has_more, page, total}` rather than a bare array. Rows carry
`handle`, `gmv`, `views`, `likes`, `description`, `time_posted`, `is_ad`, `video_link`, and
`product_data{name, img_url, price_value}`.

**The trap worth naming:** `creator_count` being cumulative while `gmv` and `video_count` are
windowed means a naive "videos per creator" across two windows shows a fall that did not happen.
The deck tags that lever LIFE and shows no window-over-window delta on it.

**Docs updated:** this entry; `cruva-api-notes.md` already carried the nested-body rule.

**Skills affected:** `/biweekly-client-deck`, `/competitor-gap-analysis`.

---

## 2026-09-08 — the workflows surface has a WRITE API; this reference said list/get only

**What changed / what was wrong:** §17 listed `/workflows/list` and `/workflows/get` and nothing
else, and the first draft of `/client-onboarding` was designed around a dashboard import on that
basis. Probed with the AP key and deliberately invalid bodies: `POST /workflows/create` → 400
"name is required"; `POST /workflows/toggle` → 400 "Missing workflow_id"; `/workflows/import`,
`/update` → 404; `/delete` → 405 on POST (DELETE verb). The MCP `create_workflow` tool schema
(loaded in-session) states the body contract and the condition vocabulary; the library's
`skills/cruva-workflow-builder` had all of this since 2026-08-28 and was never synced here.

**Evidence:** four curl probes 2026-09-08 (no workflow created or toggled — every body was empty
on purpose); `mcp__…__create_workflow` schema text; library
`skills/cruva-workflow-builder/reference/cruva-workflow-condition-vocabulary.md` (live-probed
2026-08-28 on a demo shop).

**Docs updated:** `cruva-api-reference.md` §17 (three write routes, ACTION-tagged);
`cruva-api-notes.md` (new Workflows section: vocabulary, confirmed statuses, the `is`-means-any-of
rule, the wait_until timeout caveat, image item shape [VERIFY], token dialect);
`scripts/cruva-probe.ts` (create/toggle as documented routes with invalid bodies).

**Skills affected:** `/client-onboarding` creates the workflow PAUSED over REST and reads it back
instead of emitting a file for manual import. Its validator is a TS port of the library's.

---

## 2026-09-04 — three doc claims were wrong on this account: `/intelligence/*` is key-gated not plan-gated, the sample funnel has a REST route, and three route families were undocumented

**What changed / what was wrong:** first REST probe of this account, run with the new
`scripts/cruva-probe.ts` against VERB Products (plan `scale`). Thirty-three read-only routes,
eight findings, three of them corrections to claims this reference stated as settled.

1. **This account has the FULL enterprise intelligence family, and gating is per KEY, not per plan
   tier.** `cruva-api-notes.md` §Tier said these endpoints "403 on a standard key," and the
   2026-09-03 entry below concluded from a 403 that "`scale` is not enterprise." That inference was
   wrong. Re-probed exhaustively: **all ten** endpoints the vendor spec tags `enterprise` return
   **200** on this key — the nine `/intelligence/*` routes (brand/product search, and the six
   relationship listers slicing by brand, creator and product) plus `/affiliate/marketplace/search`
   ("Creator Data"). Confirmed on five different shops (Verb, Chella, Amazfit, Benchmark Abrasives,
   Willertime), all on plan `scale` — the same plan that 403'd a day earlier on a different
   account's key. Two accounts, same plan, opposite results: the plan name predicts nothing.

   **Consequence:** `/competitor-gap-analysis` is not blocked here and should run on **REST rather
   than the MCP connector** — several MCP twins (`get_shop_stats` among them) return formatted prose
   where REST returns structured JSON.

   **Two call-shape traps, both worse than an error because they return 200:**
   - The nine `/intelligence/*` routes take a **nested** `{region, params:{…}}` body. A flat
     `{query:"hair care"}` returns 200 and **silently ignores the filter**, handing back the global
     top brands (medicube, Halara, Micro Ingredients). With the nested form the filter works:
     `search:"Verb"` returns EverBrite / Foreverbeaute, `search:"dry shampoo"` returns real dry
     shampoos. Inside `params` the filter key is `search`, not `query`; paging is `page_number` on
     the `*/search` and `*/creators/list` routes but `page` on the `*/videos/list` routes.
   - `/affiliate/marketplace/search` is a single-creator **lookup**, not a browse: without `handle`
     it 400s `"handle is required"`. With one it returns a full profile (age band, bio, categories,
     `avg_commission_rate`, `brand_collaborations`).

   `scripts/cruva-probe.ts` now covers all ten and prints an "Intelligence access N/10 reachable"
   line, counting a 403 — not a 400 for a missing argument — as loss of access.

2. **`POST /affiliate/samples/funnel` returns 200.** Both this file and `cruva-api-notes.md`
   recorded it as a confirmed 404 and told readers the funnel was MCP-only and not reconstructible
   over REST. The route works and returns more than the MCP tool does: `funnel[]` with per-stage
   drop-off, `by_status[]`, `timing[]` median days per step, and a pre-computed
   `biggest_bottleneck`. `/shop/sample-funnel` is still 404 — only the `/affiliate/` path was ever
   right. The rest of the old note stands: it is still not derivable from `/shop/stats`, whose
   sample keys count events, not distinct creators.

3. **`/workflows/list`, `/tags/list`, `/lists/list` exist and were in no file here.** Plus
   `/workflows/get` (400 `"Missing workflow_id"`) and `/lists/get` (400 `"list_id is required and
   must be an integer"` — an integer id, unlike every other id in this API). Every shop on this
   account returns `total_count: 0` for all three, so this is a **Tier-1 result**: the envelope is
   confirmed, the `results[]` row shape is not. Marked `[VERIFY: row shape]` rather than guessed.

4. **Daily rate cap corrected to 1,000,000.** The 2026-09-03 entry measured it and deliberately left
   `cruva-api-notes.md` alone pending a second account. This is that second account, so the
   correction is now applied in the notes, the reference and the spec.

**Re-confirmed 404** (do not build fetchers): `/email/campaigns/list`,
`/community/campaigns/participants/list`, `/shop/sample-funnel`.

**Not drift:** `POST /timeseries/products` 400s with `"date_range.from and date_range.to are
required"` — that is the probe sending a bare body, not the endpoint being broken as an earlier
note in another repo suspected. `/affiliate/message/list` 400s without a `handle` or
`conversation_id`, which is correct.

**Evidence:** `bun scripts/cruva-probe.ts --shop <slug> --candidates` against five shops, 2026-09-04.
Raw statuses and envelopes recorded in `cruva-capability-map.json` (series p).
**Docs updated:** `cruva-api-notes.md` (§Tier rewritten, §Rate limit, funnel correction, new
workflows/tags/lists section, endpoint table), `cruva-api-reference.md` (setup notes, MCP↔REST
mapping ×2, new §17), `cruva-api-spec.json` (10 endpoints added — the 4 new routes, the 2 get
routes, and the 4 `/community/*` routes that were documented in the notes but never in the spec;
`rate_limits.per_day`; a `_tier_note`), `cruva-capability-map.json` (seeded from empty).
**Skills affected:** `competitor-gap-analysis` (its "no target-brand key required / enterprise
403" access caveat is wrong on this account — REST works).

---

## 2026-09-03 (2) — `creator_count` on the marketplace brand search is a cumulative ROSTER, not a windowed activity count

**What changed / what was wrong:** `cruva-tools-reference.md` §9–§10 and
`cruva-mcp-reference.md`'s `search_marketplace_brands` / `search_marketplace_products` entries carry an
imported 2026-08-19 finding that `creator_count` is **windowed** to the search's date range, "confirmed
by the tool's own description and by the response echoing its date window." That claim was flagged
"not yet re-verified against this repo's own shops." It has now been re-verified, and it is **wrong**
for `creator_count`.

`search_marketplace_brands` for a reference shop, same region, two windows:

| Window | GMV | Videos | **Creators** |
|---|---|---|---|
| 2026-08-04 → 09-03 (30d) | $45,578.96 | 283 | **2,934** |
| 2026-08-28 → 09-03 (7d)  | $7,103.88  | 48  | **2,934** |

`gmv` and `video_count` move with the window exactly as documented. `creator_count` does not move at
all. It is the brand's **cumulative attached creator roster**, and the tool's date window has no
effect on it.

**Why it matters:** `/competitor-gap-analysis` derives two of its four levers from this field.
Recruitment = `creator_count` and Retention = `video_count ÷ creator_count`. Under the old reading,
Retention was "what share of creators active this month posted," which is nonsense (it would be
100% by construction). Under the corrected reading it is "what share of the attached roster produced
in-window," which is a real and much more useful diagnostic — and it is the reading the 2026-09-03
that report ships. The ranking math is unaffected because every brand in a cohort is measured the
same way; only the *label* and the caveat text change.

**Not drift (recorded so the next person doesn't re-chase it):** `video_count` and `gmv` genuinely
are windowed. The 2026-08-19 finding was right about those two and over-generalised to the third.

**Evidence:** two live `search_marketplace_brands` calls on 2026-09-03 through the
the Cruva MCP connector, windows above.
**Docs updated:** this entry; `cruva-tools-reference.md` §9 and §10 corrected in place.
**Skills affected:** `competitor-gap-analysis` — its Freshness block and Data-basis rules both assert
the windowed reading and now contradict a live probe. Corrected in `SKILL.md`.

## 2026-09-03 — live probe on a `scale`-plan shop: daily cap is 1,000,000 not 50,000; per-second burst limit is real and unhandled

**What changed / what was wrong:** three findings from the first live REST runs in this repo, against
a reference shop on a `scale` plan.

1. **Daily rate cap.** `cruva-api-notes.md` §Rate limit says "~3 req/sec, 50,000 req/day." A live 429
   body reported `{"daily_limit":1000000,"daily_used":21}` — the daily cap on this plan is
   **1,000,000**, twenty times the documented figure. The ~3 r/s per-second limit still holds; the
   429s here were all burst, never daily exhaustion. Recorded as observed on a `scale` shop, not
   asserted as universal.
2. **"The clients here throttle to ~2.5 r/s" is not true of every engine.** `/gmv-max-weekly-audit`'s
   `fetchRosterCounts()` fanned out one call per status through an unbounded `Promise.all`, tripping
   429 and aborting the entire run on three consecutive attempts, with 60s of idle in between. Its
   `post()` had no 429 retry at all, so a transient burst limit read as a fatal error. Patched
   locally in this repo (serialized roster counts + Retry-After-aware backoff) — see the skill's
   provenance line. **Backport candidate for the library engine.**
3. **Enterprise gating, confirmed by status code.** `POST /intelligence/brands/search` returns
   **403** `"This API is only available for enterprise clients"` on a `scale` plan. The
   standard-vs-enterprise split in `cruva-api-reference.md` §14–16 is accurate, and `scale` is not
   enterprise. This blocks `/competitor-gap-analysis` on a REST-only `scale` account.

**Not drift (recorded so the next person doesn't re-chase it):** `POST /ads/campaigns` rejecting
`start_date`/`end_date` with `"Missing date_range (from/to)"` is correct — the field names are
`from`/`to`, which is what the engine already sends. `/ads/campaigns` and `/ads/creatives` are
**POST**; a GET returns 405.

**Evidence:** direct `fetch` probes and three engine runs on 2026-09-03 against a reference shop.
**Docs updated:** this entry. `cruva-api-notes.md` §Rate limit left as-is pending a second shop on a
different plan — one shop is not enough to rewrite a documented universal.
**Skills affected:** `gmv-max-weekly-audit` (patched), `competitor-gap-analysis` (blocked on tier).

## 2026-08-28 — MCP census: 58 → 101 tools; 30 were undocumented here, 20 of them known to a sibling repo since 2026-08-19

**What changed:** the live Cruva MCP connector exposes **101 tools**. Every
tool from the 2026-07-22 census (58) is still present and none is renamed, so no skill citation
broke. Thirty were missing from `cruva-mcp-reference.md` (mcp-census 2026-08-28, `comm` diff of the
live tool list against the file), now added as §14 with docs-only detail:
email campaigns (`list_email_campaigns`, `create_email_campaign`, `update_email_campaign`,
`toggle_email_campaign`, `delete_email_campaign`); sender identity (`list_sender_emails`,
`create_custom_sender_email`, `update_sender_name`); Meta ads (`list_meta_programs`,
`list_meta_program_creators`, `list_meta_ad_campaigns`, `list_meta_ad_sets`, `list_meta_ads`);
lookalike search (`lookalike_search_creators`, `create_list_from_lookalike`); five reads
(`find_list`, `list_outreach_logs`, `search_brand_skus`, `search_refundable_sample_requests`,
`search_slideshows`); and two families new since 2026-08-19 — workflows (`list_workflows`,
`get_workflow`, `create_workflow`, `toggle_workflow`, `delete_workflow`) and creator tags
(`list_tags`, `get_creator_tags`, `tag_creators`, `untag_creators`, `delete_tag`). Community tools
and `list_spark_codes` were already documented in §11–§12 with live-probed detail and were not
duplicated.

**Evidence:** the connector's tool list read from an agent session on 2026-08-28 (101 names) and
each added tool's input schema and description; `comm`-diffed against every backticked name in
`cruva-mcp-reference.md`. Tier-1 existence evidence only — no added tool was executed, so their
response shapes are unverified. The 2026-08-19 census recorded in a sibling repo's copy of this
folder (91 tools, its §13) was never backported here; deploy direction is library → client, and
that write-back stayed local. That copy still lacks the workflow and tag families and is not
updated by this entry.

**Docs updated:** `cruva-mcp-reference.md` — Freshness stamp bumped to 2026-08-28 (mcp-census, 101
tools), header history rewritten, canonical-inventory paragraph added, §14 (14a–14g) appended.
`cruva-tools-reference.md` — SUPERSEDED-for-inventory banner; §7 and §7.1 no longer claim the MCP
lacks a toggle tool (`toggle_automation` has existed since 2026-07-22); the API-only gaps table
dropped `/automations/toggle` and the three `/intelligence/*/videos/list` rows, which the MCP
covers. Stale `search_affiliates` (renamed `search_crm_affiliates` on 2026-07-22, fixed in this
folder then) finally propagated to `skills/creator-coaching/SKILL.md`, `RUBRIC.md`, and
`playbooks/cruva-api-catalog-prompt.md`.

**Skills affected:** none functionally — no skill cites a removed or renamed tool once the
`creator-coaching` name is fixed. Candidate surfaces for a future Tier-2 probe, recorded so the next
`/cruva-probe` run can exercise them rather than a skill guessing: workflows for
`outreach-learning-loop` (a different product from the `create_automation` / `toggle_automation`
A/B loop it runs today, not a drop-in), and tags for `community-sync` / `applicant-review` (marking
reviewed creators). Neither is wired; FRESHNESS §9 forbids recipe claims off census evidence.

---

## 2026-08-19 — Our own guard coverage was the drift: enforcement moved into the primitives

**Not a vendor change.** An engineering review found the schema-drift guard shipped earlier today
was wired into ~12 of ~24 fetch functions while the docs read as if coverage were structural.
`unwrapRows()` — named in this skill's own Freshness block as the highest-value guard site — still
ended in a bare `return []` on an unrecognized envelope, so 12 of its 13 call sites were unprotected;
`readTotalCount()` was never touched; and `skills/diagnostic/SKILL.md` still said "until the guard
lands" about work reported as done.

**Why it shipped green:** the 96 guard unit tests exercised `api-guard.ts` in isolation. They proved
the primitive worked. Nothing proved a fetcher *called* it. A mutation check confirms the gap was
invisible to that layer — reintroducing the original `return []` fails 6 of the new integration
tests and 0 of the old unit tests.

**What changed:** enforcement moved inside the primitives, so callers inherit it instead of each
having to remember. `unwrapRows()` throws `UnrecognizedEnvelopeError` on a no-recognized-key
envelope and still returns `[]` for a recognized-but-empty one (a blanket throw would break every
paginating fetcher on its last page). `readTotalCount()` throws when given a context.

**Evidence for the readTotalCount decision:** live-checked against a reference demo shop before making it
throw — `/automations/list` returned 145 and `/groups/list` returned 213, both over the documented
100-row cap, both carrying a total. So a missing `total_count` on those two endpoints is drift, not
a shape a healthy server produces. Recorded because the alternative (warn, don't throw) would have
been the right call if either endpoint legitimately omitted it.

**Also closed, same class, that no envelope guard could reach:** L2.8 printed a fabricated
`GPM 0.00 vs 0.00 (+0%)` into a client-facing line when `/shop/stats` simply didn't report `gpm`;
L2.5 said "No LIVE GMV in window" whenever a renamed `duration_seconds` zeroed the denominator — a
factually false sentence about a shop with real LIVE GMV. Both now report the absence honestly.

**Docs updated:** `skills/diagnostic/SKILL.md` (the stale "until the guard lands" sentence now
describes the shipped behavior). **Skills affected:** all 8 engines with a vendored guard;
`competitor-scout`'s `fetchers.ts` was additionally re-synced from the canonical copy, retiring a
stale 2026-05-21 fork whose `fetchTopProducts` still sent the `sort_by:"gmv"` that 400s every call.

---

## 2026-08-19 — Freshness convention adopted; five corrections imported from a live Cruva probe

**What changed:** this library adopted [`../FRESHNESS.md`](../FRESHNESS.md) (stamps, the Step-0 gate,
the Tier-1/Tier-2 rule, wrong-shape-is-failure, the self-correction loop, the write-back duty). All
six docs in this folder gained a Freshness stamp reflecting their real provenance.

**Five findings imported from a sibling repo's live probe (2026-08-19, Cruva demo-account
connector).** These are facts about the shared Cruva surface, not about that repo, so they belong
here — but they were **not** re-verified against this library's own shops. Each is recorded as an
`m`-series probe in `cruva-mcp-probes.json` with that provenance noted; re-confirm on the next
`/cruva-probe` run against a real client shop.

1. **`list_marketplace_*_videos` carry no video `title` and no caption/`hook_text` field.** The field
   that reads like a title is the featured **product's name**. Six rows sampled across two tools.
2. **`get_creator_data` has no `engagement`, no GMV-range, and no `tone` field.** `Gender` / `Age` /
   `Language` keys exist but return `N/A` per creator; only a cohort-level "Top audience" line is
   populated.
3. **`search_marketplace_brands` / `search_marketplace_products` return WINDOWED counts, not lifetime
   ones.** `creator_count` and `video_count` reflect activity inside the search window (30-day
   default), confirmed both by the tools' own descriptions and by the response echoing its date
   window. Any "lifetime roster" reading of these is wrong, and a period-over-period comparison of
   them is comparing two different windows, not two states of the same roster.
4. **MCP `get_shop_stats` and REST `POST /shop/stats` do not share a response shape** (confirmed
   live 2026-08-19, see `m6` in `cruva-mcp-probes.json`). The MCP tool
   returns formatted prose per stat (`"Sample Requests: 3,025.00 (up 384.0%)"`) [m6]. The REST
   endpoint's own structured `total_count` / `daily_counts[]` / `percent_change` shape is documented
   separately in `cruva-api-notes.md` [m4] — not re-probed here, this entry is about the MCP side.
   Stat-key *coverage*
   matched across 18 sampled keys — the divergence is shape, not content. Any "same data" claim
   between an MCP tool and its REST sibling is about subject matter, not payload.
5. **`search_categories` fails silently-wrong, not silently-empty.** A near-exact term resolves
   cleanly ("beauty" → "Beauty & Personal Care"), but an off-taxonomy term fuzzy-matches to an
   unrelated category with no low-confidence signal ("candy" → "Bedding and Linens"). Code that
   branches on "empty result ⇒ bad term" is broken; a wrong cohort and a missing cohort look
   identical downstream.

**Clean confirmation (no fix needed):** GMV Max MCP↔REST field parity holds — every field the
`gmv-max-weekly-audit` engine expects was present on both `list_gmv_max_campaigns` /
`list_gmv_max_creatives` and their REST equivalents. Note `title` **does** exist on GMV Max creative
rows, unlike the marketplace-video surface in finding 1; the two video surfaces are not
interchangeable in shape.

**Why the imports are labeled rather than merged silently:** three of that repo's five findings were
errors *introduced by its own correction pass*, which treated a census (tool exists) as if it had
verified response shape. That is now FRESHNESS.md §9. Importing the findings without importing that
caveat would repeat the mistake one level up.

**Docs updated:** all six `reference/cruva/*.md` stamped; `cruva-mcp-reference.md` and
`cruva-tools-reference.md` corrected per findings 3, 4, 5 (findings 1 and 2 were checked against
this repo and found not present — `cruva-mcp-reference.md` already correctly avoids claiming a video
`title` field or `get_creator_data` engagement/GMV-range/tone fields; grepped every SKILL.md for the
same claims and found none).
**Skills affected:** `competitor-gap-analysis` (finding 3 — including its client-facing
`template.html`), `weekly-goal-pacing` (finding 4), any skill resolving a category string (finding 5).

**Also found and fixed while cross-checking docs against engines:** `cruva-api-reference.md`'s base
URL was missing `/v1` — every proven-live engine (`cruva-gmvmax.ts`, `cruva-stats.ts`,
`cruva-affiliates.ts`, the creative-brief/trend-analysis `cruva*.ts` files, `cruva-launch.ts`) and
`cruva-api-notes.md` all use `https://api.cruva.com/v1`. Not a vendor change — a pre-existing doc
error caught by the same cross-check discipline this convention exists to encourage.

---

## 2026-08-19 — `get_shop_stats` (MCP) first-party re-confirmed: flat args, prose response

**What changed:** called `get_shop_stats` live against a reference demo shop
to re-verify finding 4 above (imported, unverified) as first-party evidence for this repo. Confirmed
and extended it: the MCP tool 400s on a nested `date_range` argument ("Field required: date_from,
date_to") — it wants **flat** `date_from`/`date_to`, which `weekly-goal-pacing/SKILL.md` Step 3 had
never specified. The corrected flat call returned formatted prose per stat for all 9 requested keys,
with no `total_count`/`daily_counts[]`/`include_charts` — confirming finding 4's shape claim.

**Evidence:** `reference/cruva/cruva-mcp-probes.json` `m6` (this repo, live) supersedes `m4`
(imported) for this specific claim.

**Docs updated:** `skills/weekly-goal-pacing/SKILL.md` Step 3 rewritten with the corrected request
shape and the prose-parsing consequence; its Freshness block updated from "imported, unverified" to
live-verified.

**Skills affected:** `weekly-goal-pacing` only — no other skill in this repo calls `get_shop_stats`
via MCP with a `date_range` argument.

---

## 2026-08-19 — `creator-community-newsletter`'s field mappings were both wrong, first-party confirmed

**What changed:** live-called `list_brand_creators`, `search_brand_products`, and
`list_community_campaigns` against a reference demo shop to verify Steps B and D of
`creator-community-newsletter/SKILL.md`, which had `[VERIFY]` markers on both. Both guessed
mappings were wrong: `list_brand_creators` has no `views`/`CVR`/`AOV` field (only GMV/followers),
and `list_community_campaigns` — guessed as the boosted-commission source — is a contests/retainers
system (`campaign_type`, `budget`, payout terms, join counts), structurally unrelated to per-product
commission boosts.

**Evidence:** `reference/cruva/cruva-mcp-probes.json` `m10` — first-party, this repo, not imported.

**Docs updated:** `skills/creator-community-newsletter/SKILL.md` Steps B and D corrected, both
`[VERIFY]` markers resolved and deleted. `reference/cruva/cruva-mcp-reference.md` §12's own
community-campaigns entry needed no fix — it was already accurate; the wrong claim existed only in
the skill's speculative mapping onto it.

**Skills affected:** `creator-community-newsletter` only.

---

## 2026-08-19 — `cruva-api-reference.md` self-contradicted `cruva-mcp-reference.md` on automations/groups

**What changed:** building the CI claims-gate (`scripts/check-claims.ts`) surfaced two stale claims
in `cruva-api-reference.md` that directly contradicted the canonical, live-verified
`cruva-mcp-reference.md`: it said "the MCP can `list_automations` but has no create/delete/toggle/
categories tools" and "groups have no MCP equivalents today." Both are false — `cruva-mcp-reference.md`
§6–7 documents `create_group`, `list_groups`, `delete_group`, `create_automation`,
`update_automation`, `toggle_automation`, `delete_automation`, and `list_automation_categories` as
live MCP tools (verified 2026-07-22). Also fixed the same file's stale `search_affiliates` name
(renamed `search_crm_affiliates`) it still carried in its scope list and mapping notes.

**Evidence:** cross-reference between `cruva-api-reference.md` and `cruva-mcp-reference.md`, not a
new live call — this is the "grep for the wrong phrase, and the wrong doc" version of the discipline
FRESHNESS.md §6 asks for, caught by building tooling that reads every doc rather than by a live probe.

**Docs updated:** `cruva-api-reference.md` (both claims corrected in place, quoted-for-retraction
text wrapped in `<!-- claims-check: off/on -->` so the gate doesn't re-flag the correction itself).

**Skills affected:** none directly — this doc is `docs-only` stamped and not cited as a Freshness
dependency by any skill's block, but any future skill reading it for automations/groups tooling
would have inherited the error.
