---
name: cruva-probe
description: Probe a TikTok-Shop client's live Cruva REST API and MCP tool list to confirm the per-shop data quirks and the shared reference docs every downstream automation depends on — verify the key, resolve the internal shop_id, hit the documented read endpoints, run the pagination / filter-honor / page_size-cap anomaly detectors, census the live MCP tool list, emit a per-shop quirk report, and write confirmed drift back into reference/cruva/, all strictly read-only. Invoke as /cruva-probe <client> whenever you onboard a new Cruva client, before building or trusting any Cruva-backed audit/forecast for a shop, when a shop's numbers look wrong, or whenever FRESHNESS.md's Step-0 gate says a dependency doc is stale.
---

# Cruva Per-Shop Probe (/cruva-probe)

> **This repo ships the route census as a script.** `bun scripts/cruva-probe.ts --shop <slug>
> --candidates` walks every documented route plus a candidate list, throttles under Cruva's ~3 r/s
> burst limit, retries a 429, and prints the findings already diffed against `reference/cruva/`.
> Run it first — it does Step 2 and most of Step 4 for you. The rest of this file is the per-shop
> quirk work the script cannot do: reading a row and deciding whether a rate is a percent or a
> ratio, whether `gross_revenue` is capped, and whether a filter was actually honoured.

## Freshness (rules: [`../../reference/FRESHNESS.md`](../../reference/FRESHNESS.md))

This skill **is** the refresh mechanism other skills' Step-0 gate calls — it doesn't have a
dependency-doc staleness check of its own, but every run should end by writing what it found back
into `reference/cruva/` (Step 6) so the *next* skill's Step-0 gate reads current information. Known
drift surface: the fixed endpoint list in Step 2 and the fixed tool inventory in
`cruva-mcp-reference.md` both go stale the moment Cruva ships something new — treat both as floors,
not ceilings.

Probe a client's live Cruva REST API and produce a **per-shop quirk report**: which ad
statuses return rows, whether rates come back as percent or ratio, whether `gross_revenue` is
capped, and which endpoints honor pagination / filters / `page_size`. This is the standalone,
generalized version of the "RE-PROBE the client" step that every Cruva automation (e.g.
[`gmv-max-weekly-audit`](../gmv-max-weekly-audit/SKILL.md)) assumes has already been run — never
assume a shop's behavior, probe it, then hardcode what you find.

Read-only against Cruva. This skill never DMs creators, approves/rejects samples, or mutates
anything — it only reads.

## What it produces

A per-shop quirk report (markdown under the client's deliverables) that pins down, for THIS shop:

1. **Which ad statuses return rows.** The `statuses` enum on `/ads/creatives` lists ~11 values;
   usually only a few are populated per shop. **Known quirk:** the benched status is often the
   *misspelled* `NOT_DELIVERYING` (the correctly-spelled `NOT_DELIVERING` returns 0); `REVIEWING`
   may be empty, `LEARNING` may be populated — confirm per shop and drive off the API's echoed
   `available_statuses`, not your own enum.
2. **Rate scale — percent (0–100) vs ratio (0–1).** `view_rate_2s/6s`, `click_rate`,
   `conversion_rate` on `/ads/creatives`, and `ctr` on `/timeseries/videos`, may arrive in either
   scale (and can be **mixed within one row** — `/timeseries/videos` returns `ctr` as a percent
   while `conversion_rate`/`engagement_rate` on the same row are ratios). Record which, per field.
3. **`gross_revenue` cap.** Some (demo) shops cap `gross_revenue`, which corrupts ROI — flag it so
   downstream ranks on `cost_per_order` instead. On uncapped production shops, revenue/ROI are
   trustworthy.
4. **Pagination / filter / page_size behavior per endpoint** — the three anomaly-detector verdicts
   below, one row per probed endpoint.

Secondary rows, when present: sample-status strings (`/affiliate/samples/list` returns
human-readable `To Review` / `Approved` / … not slugs), response-envelope shape (bare array vs
wrapped under `data`/`results`/…), and any endpoints that 403 for this key. On this account nothing 403s: all ten `/intelligence/*`-family routes answer (2026-09-04), so a 403 there is a REGRESSION to report, not a normal state.

## Prerequisites

- The client's Cruva API key in `clients/<client>/.env` as `<CLIENT>_CRUVA_API_KEY` (gitignored).
- The client's Cruva internal `shop_id` — Step 1 resolves it from `GET /v1/account/shops` (the only
  call that needs just the api-key). This is the **Cruva internal** shop id, **not** the TikTok shop
  code. Store the resolved shop id as `<CLIENT>_CRUVA_SHOP_ID` in `clients/<client>/.env`, or as a
  `SHOP_ID` constant in the client config — this matches the per-client key model in this repo's
  `.env.example` and `CLAUDE.md`.
- Runtime: Bun + TypeScript. Build as a script under `clients/<client>/configs/` (e.g.
  `cruva-probe.ts`), Bun auto-loads `.env` so the key is `Bun.env["<CLIENT>_CRUVA_API_KEY"]`.
- Cruva behavior reference: [`reference/cruva/cruva-api-notes.md`](../../reference/cruva/cruva-api-notes.md)
  — the known-quirks catalog this probe **confirms per-shop**. Read it first; the report says which
  of those quirks hold for this specific shop.

Base URL `https://api.cruva.com/v1`. Every call except `GET /account/shops` sends headers
`x-api-key: <client key>`, `x-shop-id: <cruva shop id>`, `Content-Type: application/json`.

## Step 1 — Verify the key & resolve the internal shop_id

Call `GET /v1/account/shops` with only the `x-api-key` header (no `x-shop-id`). A `200` proves the
key is valid; the response lists the shops the key can access. Pick the client's shop and record its
Cruva internal `shop_id` — that value is the `x-shop-id` header for every later call. A non-2xx here
is a hard stop: bad/missing key, and nothing else can run.
(Backs: `clients/<client>/configs/cruva-key-check.ts`.)

## Step 1a — MCP tool census (free, always run)

Diff the live Cruva MCP tool list visible in your own session context against the inventory in
[`reference/cruva/cruva-mcp-reference.md`](../../reference/cruva/cruva-mcp-reference.md). This
costs zero API calls — the tool list is either already in context or one `ToolSearch` away.

- **New tools not in the doc** → note their names and best-guess grouping (READ vs ACTION from the
  `list_`/`get_`/`search_` vs `create_`/`update_`/`delete_`/`toggle_`/`set_` naming convention).
- **Documented tools no longer present** → note the removal; downstream skills using them need a
  DRIFT NOTICE.
- **No drift** → still refresh the doc's Freshness stamp date (a clean census is information too).

Carry the result into Step 6 (write-back) — this step's whole point is that the doc reflects the
inventory you can currently see, not the inventory from whenever it was last touched.

## Step 2 — Probe the documented read endpoints

Hit each documented read endpoint once with a realistic 30-day query
(`{ date_from, date_to, page_size, page_number, sort_by, sort_direction }`; the empty-body scalars
`/shop/sps` and `/shop/stats` excepted). For each: pass if it returns a recognizable rows array (or a
populated object for scalars), fail on non-2xx / empty / unrecognizable envelope. Rows arrive under
varying keys — try `data` / `results` / `affiliates` / `videos` / `items` / `list` and one nested
level (`{ data: { results: [...] } }`) rather than assuming one shape.

The documented read surface:

| Endpoint | Method | Notes |
|---|---|---|
| `/account/shops` | GET | key check (Step 1); no `x-shop-id` |
| `/shop/sps` | GET | scalar — seller performance score |
| `/shop/stats` | POST | scalar — body `{ date_range: { from, to } }` (or `{ date_from, date_to }`) |
| `/shop/products` | POST | list — pagination **no-op** (page 1 only) |
| `/timeseries/products` | POST | list — channel-split GMV |
| `/timeseries/affiliates` | POST | list — window is silently ignored (fixed-recall snapshot) |
| `/timeseries/videos` | POST | list — `ctr` in **percent**; pagination **no-op** |
| `/affiliate/crm/list` | POST | list — pagination **honored** (`page_number`) |
| `/affiliate/videos/list` | POST | list |
| `/affiliate/lives/list` | POST | list — pagination via **`page_offset`**, not `page_number` |
| `/affiliate/samples/list` | POST | list — status is human-readable strings; empty is OK |
| `/affiliate/message/list` | POST | list — needs a `handle`; empty is OK |
| `/affiliate/marketplace/search` | POST | list — creator due-diligence profile |
| `/intelligence/*/search`, `/intelligence/*/list` | POST | Access is per KEY, not per plan — this account's key reads them on a `scale` shop (200, 2026-09-04) while another account's key 403s on the same plan. Probe; on a 403 fail fast, don't degrade. Body is `{region, params:{…}}` — a flat `{query}` returns 200 and silently ignores the filter |

Harvest an id from early rows (`product_id`, `handle`, `creator_oecuid`, `brand_id`) to feed the
endpoints that require one; skip (don't fail) a probe whose upstream id never materialized.

Also probe the **GMV Max ads endpoints** — `/ads/campaigns` (windowed) and `/ads/creatives`
(lifetime) — since three of the four quirk-report items live there. Use the request shapes from
[`gmv-max-weekly-audit`](../gmv-max-weekly-audit/SKILL.md) Step 2 rather than re-deriving them here;
this skill only reads them to source Step 4's status / rate-scale / `gross_revenue` findings.

**Secondary — undocumented-endpoint discovery.** Optionally sweep candidate paths not yet in the
catalog and classify each by status: `2xx` → **LIVE** (returns data), `400/401/403/405/500` →
**EXISTS** (auth-gated / wrong-body / wrong-method / server-bug), `404` → **NOT_FOUND**. This is a
side capability, not part of the core quirk report.
(Backs: `clients/<client>/configs/cruva-api-smoke-test.ts` PROBES; `cruva-endpoint-probe.ts` for the
LIVE/EXISTS/NOT_FOUND classification.)

## Step 3 — Run the three anomaly detectors

For each list endpoint that passed Step 2, run the three probes that catch Cruva's silent
mis-honoring of request params. Each re-issues the same query with one tweak and diffs the result:

1. **Pagination not honored.** Re-request the deep page — `page_number: 50` (or, for `page_offset`
   endpoints like `/affiliate/lives/list`, `page_offset: 50 × page_size`). If page 50's **first-row
   id equals page 1's first-row id** (compare on `brand_id` / `product_id` / `video_id` /
   `creator_oecuid` / `handle` / `id`), pagination is a no-op → treat `page_size` as the row cap.
   An empty deep page is legit exhaustion, not an anomaly.
2. **Filter silently ignored.** Re-request with `max_gmv: 50000`. If the top row still has
   `gmv > 50000`, the filter was silently dropped.
3. **`page_size` silently capped.** Re-request with `page_size: 100`. If **fewer than 11** rows come
   back, the endpoint is silently capping `page_size` below what was asked.

Throttle to ~2.5 req/s (≈400 ms between calls) to stay under Cruva's ~3 req/s cap.
(Backs: `paginationCheck` / `filterHonorCheck` / `pageSizeCapCheck` in `cruva-api-smoke-test.ts`.)

## Step 4 — Confirm the per-shop data quirks

Resolve the four quirk-report items for THIS shop from the rows Step 2 pulled:

- **Statuses.** From `/ads/creatives`, record which of the ~11 `statuses` return rows and which are
  empty, mapping **both** `NOT_DELIVERYING` (misspelled) and `NOT_DELIVERING` to "benched." Drive off
  the response's echoed `available_statuses`.
- **Rate scale.** Inspect one row: is `click_rate` ~1.2 (percent) or ~0.012 (ratio)? Apply a
  divide-by-100-if->1 heuristic per field, and record the verdict per field — remember a single
  `/timeseries/videos` row can mix scales (`ctr` percent, `conversion_rate` ratio).
- **`gross_revenue` cap.** If `gross_revenue` looks pinned to a round ceiling (demo shops), flag it
  so ROI is untrusted and ranking falls back to `cost_per_order`; otherwise mark revenue/ROI
  trustworthy.
- **Pagination behavior** — carry the Step 3 verdicts through, one line per endpoint.

(Backs: [`gmv-max-weekly-audit`](../gmv-max-weekly-audit/SKILL.md) Step 1; the gotchas in
[`reference/cruva/cruva-api-notes.md`](../../reference/cruva/cruva-api-notes.md).)

## Step 5 — Emit the per-shop quirk report

Write a markdown report to `clients/<client>/deliverables/cruva-probe-<client>-<YYYY-MM-DD>.md`:

- A summary table (endpoints probed: pass / anomaly / fail / skipped / 403).
- The four quirk items from Step 4 as a per-shop cheat-sheet the downstream skills read.
- One row per anomaly with its **evidence** (e.g. "page 1 first-row id = X; page 50 first-row id = X"
  or "requested `max_gmv=50000`; first row `gmv=…`"), so a reader can reproduce it.
- A `curl` repro per endpoint with the key **redacted** (`x-api-key: $<CLIENT>_CRUVA_API_KEY`).

Re-run this whenever a shop's numbers look off, or before trusting any new Cruva-backed automation
for that shop. (Backs: `renderReport` in `cruva-api-smoke-test.ts`;
`reference/cruva/cruva-api-notes.md` quirk catalog.)

## Step 6 — Write back confirmed drift into the shared reference

A per-client report that stays in `clients/<client>/deliverables/` never helps the *next* client or
skill — this step is what closes the loop per [`FRESHNESS.md`](../../reference/FRESHNESS.md) §6.
Distinguish per-shop quirks (Step 4's four items — those belong only in the client report, they vary
shop to shop) from **shared-API drift** (anything from Step 1a's census, or a Step 2/3 finding that
contradicts a documented *general* behavior, not just this shop's data):

1. **Shared-API drift found** → edit the affected `reference/cruva/*.md` doc in place, correcting
   the claim; bump its Freshness stamp (date + method: `mcp-census` or `live-probe`); append one
   entry to [`reference/cruva/CHANGELOG.md`](../../reference/cruva/CHANGELOG.md) (what changed, the
   evidence from this run, which docs you touched, which skills likely depend on it), and add a
   corresponding entry to `reference/cruva/cruva-mcp-probes.json` (MCP finding) or
   `cruva-capability-map.json` (REST finding) so future claims can cite it.
2. **No drift found** → still bump the touched docs' Freshness stamp dates — a clean re-verification
   is worth recording so the next Step-0 gate doesn't re-trigger unnecessarily.
3. **Can't write back** (read-only session) → put a `DRIFT NOTICE` block at the top of the
   per-client report instead, naming exactly what to change and where, and say so in the run's
   final summary line.

## Operating constraints

- **Per-client, generic.** Everything is keyed to `<client>` — key from `clients/<client>/.env`,
  script under `clients/<client>/configs/`, report under `clients/<client>/deliverables/`. Never
  hardcode a real client name, shop id, or seed handle in the skill or a reusable script.
- **Rate limit** ~3 req/s, 50,000 req/day — throttle to ~2.5 r/s. No webhooks, streaming, or bulk
  export; everything is polled.
- **Envelopes vary; be defensive.** Try multiple wrapper keys and one nested level; a `2xx` with an
  unrecognizable body is a finding, not a crash.
- **A 403 fails fast, and on this account it is a regression.** Report it, don't
  silently degrade or retry.
- **No fabrication.** Every quirk in the report comes from an actual response on this shop. If a
  detail can't be observed (an endpoint returned no rows), say "unconfirmed," don't guess. If a
  needed threshold or endpoint isn't in the source, mark it `[VERIFY: …]` — never invent it.

## Posture

Read-only by default; hard deny-list on all write/ACTION endpoints, plus a `--confirm-readonly` gate.
Two independent guards, both from the source scripts: (1) the HTTP layer **refuses** any path on the
write deny-list — the known write endpoints (`/affiliate/message/dm`, `/affiliate/samples/approve`,
`/affiliate/samples/reject`, and the `automations/*` / `groups/*` mutators) plus a **last-segment**
check that rejects a `POST` whose final path segment is a write verb (`dm`, `send`, `approve`,
`reject`, `invite`, `start`, `stop`, `delete`, `update`, `patch`, `create`, …); and (2) the CLI
**refuses to run without `--confirm-readonly`** — a safety belt so a misconfigured env can never fire
a write by accident. Any future ACTION surface stays gated behind explicit human confirmation, never
default-on.
