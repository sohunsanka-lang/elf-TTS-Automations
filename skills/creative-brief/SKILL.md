---
name: creative-brief
description: Produce the creator-facing creative brief for one brand+product end to end — tear down the shop's own winning videos (Cruva top products/videos, mp4 download via direct URL or yt-dlp, Gemini per-video visual analysis, Claude Winning-DNA rollup), gather cited market context with web search, merge both into a brief-data.json where the measured teardown outranks the researched context, then render the single-column brief to a self-contained HTML file with a real product photo, cited hook and selling points, a numbered shot list, and a study-the-winners section with linked creator cover frames. Invoke as /creative-brief <client> <product> whenever a creator needs a brief, or when asked for a winning-DNA teardown, a video/creative teardown, or a brief render for a client's shop.
---

# Creative brief (/creative-brief)

## Freshness (rules: [`../../reference/FRESHNESS.md`](../../reference/FRESHNESS.md))

- Vendor: cruva. Depends on: `cruva-api-notes.md` (`/timeseries/videos` behavior: filters go
  inside `search_params`, `ctr` in percent), `cruva-tools-reference.md` §4.
- Step 0: check those docs' stamps — stale per FRESHNESS.md §2 → run `/cruva-probe <client>` first.
- Any failed call, or success with an unexpected shape, is a FAILURE → `normalizeVideo()` in
  `engine/lib/cruva.ts` is the mapping layer where a rename becomes a silent undefined — guard it
  (see S3).
- **Known drift surface — could not be live-verified this session, no REST key available.** This
  engine's `POST /timeseries/videos` client (`engine/lib/cruva.ts` — **byte-identical** to
  `trend-analysis/engine/lib/cruva.ts`, edit both together) claims the endpoint returns a `title`
  field as part of Cruva's AI content analysis. **This is a different endpoint from the
  `list_marketplace_*_videos` MCP tools** documented in `cruva-mcp-probes.json` `m1` (which
  confirmed NO video title exists there) — do not assume `m1`'s finding applies here; `/timeseries/
  videos` is own-shop/standard-tier, the marketplace tools are cross-shop and separately gated, and they
  have not been shown to share a response shape. The engine's own header already says "field names
  are defensively extracted... may shift over time" — that caution stands; re-probe via
  `/cruva-probe <client>` (REST, not MCP) before trusting the `title`/`hooks[]`/`transcript` fields
  on a real client run.

The one skill that takes a brand + product from "we sell this" to the one-page brief a creator
actually receives. It is a single pipeline, not a set of hand-offs: the shop's own winners are
torn down frame by frame, that teardown becomes the spine of the brief, and the render prints it
with a citation under every claim.

**This skill absorbed the former `/brief`, `/dna`, `/brand-snapshot`, and `/brief-render`.** There
is no separate winning-DNA skill and no separate render skill — the teardown *is* how the brief
gets its evidence, so splitting them only ever produced briefs that cited nothing. If you are
looking for a DNA/video teardown, it is leg 1 here. For the period-over-period *trend* read (rising
vs fading attributes across two windows), that is still
`/trend-analysis` (not transplanted into this repo — it lives in the source library).

**There is no research API — you are the research leg.** The library carries no EXA/search key.
Market context comes from **your own web search, run in-session** (step 3, documented as
[`/research`](../research/SKILL.md)), written to a cited `research-notes.md` that the engine consumes. Three input tiers, in strict order:

1. **Measured** — the shop's own winners (Cruva metrics, transcripts, the Gemini teardown). Wins
   every disagreement; it is this shop's reality.
2. **Researched** — your web-search notes, where **every claim carries its source inline**. Fills
   what the shop's own data cannot see: positioning, objections, competitor context. A note's
   source is carried through into the brief's evidence line and printed as a citation.
3. **Declared** — `positioning_hypothesis` and `calibration.brand_context` from the config. Stated
   intent, not evidence: shapes tone and framing, never becomes a cited claim.

If you skip step 3, the brief has **no** market context and must not carry competitor comparisons,
category statistics, or review counts — the merge prompt forbids producing them from memory, and
inventing one is a defect, not a shortcut.

Read-only against Cruva. The only writes are files inside the deliverable folder.

## What it produces

In `clients/<client>/deliverables/<product_slug>-<DATE>/`:

- `research-notes.md` — your cited web-search notes (step 3), if gathered.
- `dna/<product-slug>/` — the teardown (leg 1): `videos.json` (raw Cruva rows), `analyses.json`
  (per-video Cruva enrichment + Gemini visual analysis), `dna.json` (`winning_hooks`,
  `hero_claims`, `format_recipe`, `creator_archetype`, `what_is_working`, `what_is_not_working`,
  `outliers`, `risk_flags`), `report.md`.
- `baseline.json` — only when `cruva_brand_id` is set (leg 1b, the optional cross-shop baseline).
- `brief-data.json` — the merge (leg 2). Carries the `brief` object *and* a `winners[]` array
  built from real Cruva rows, plus provenance flags (`dna_present`, `visual_analysis_present`,
  `research_present`, `baseline_present`) that tell the render what it is allowed to assert. `/outreach` reads this
  file to draft the DM copy — it no longer builds a brief of its own.
- `brief.html` — the rendered brief (leg 3), self-contained and offline-safe, ready to send.
- `thumbs/<videoId>.jpg` — the winners' cover frames, fetched at build time and inlined by the render.

## The engine (vendored, ships with this skill)

The runnable pipeline lives at `engine/` — see [`engine/README.md`](engine/README.md) for the file
map and the degradation table. Legs 1–2 are the engine; **leg 3 is `scripts/render-brief.ts`**,
which fills the checked template from `brief-data.json` and needs a product photo on disk
access. Interpret the engine's output; don't re-derive its math.

## Prerequisites

- **Flat client layout.** Working dir `clients/<client>/`, config at
  `clients/<client>/configs/creative-brief.json`, output under `clients/<client>/deliverables/`.
- **Env keys** in the client's gitignored `.env` (Bun auto-loads it) — or namespaced vars via the
  `--*-key-env` flags:
  - `CRUVA_API_KEY` — the teardown. A **standard-tier** key runs the whole thing (`/timeseries/*`).
    Required: the teardown is the brief's measured spine, and nothing else can stand in for it.
  - `GEMINI_API_KEY` — the per-video visual pass. **This is the key the brief used to be missing**;
    without it the brief cannot honestly describe lighting, framing, or pacing. Absent → the run
    proceeds `--no-visual` and those fields stay generic.
  - `ANTHROPIC_API_KEY` — **optional.** With it, the engine runs the rollup and merge itself
    (unattended/CI-able). Without it the run is **keyless**: the engine still fetches and analyses
    everything, then writes `merge-request.md` for you to answer in-session (step 4b). Same brief,
    no API key, no spend.
- **The Cruva internal `shop_id`** — `cruva.com/dashboard/my-shops` → the shop → View Info → "Shop
  ID". The Cruva internal id, **not** the TikTok shop code (the engine hard-fails on a placeholder).
- **Bun** on PATH. **`yt-dlp`** on PATH for the download fallback when Cruva returns no direct mp4.
  Before yt-dlp, `downloadVideo()` reads the TikTok page (`engine/lib/tiktok-page.ts`, 2026-11-13). A post the page calls gone (deleted, private) fails at once as restricted, because yt-dlp mislabels deleted posts "IP address is blocked". When yt-dlp fails on a live page, the page's `playAddr` is downloaded instead (`via page`). A cloud run needs `*.tiktok.com` on its allowlist for that backup.
- **Nothing extra for the render** — `scripts/render-brief.ts` is offline and needs only
  `brief-data.json`, a logo, a product photo, and the client's `configs/brand-tokens.json`.
- **Endpoints & quirks:** don't re-document them — the Cruva base URL, paths, and workarounds live
  in `../../reference/cruva/`.

## Step 1 — ASK which product and how many videos (required gate)

**Never run this skill without confirming both with the user.** Not a formality — the whole
pipeline is per-SKU, and guessing either value produces a brief that looks finished and is wrong.

First read the shop's actual catalogue so you are offering real options, not asking the user to
recall SKU names:

```bash
# from clients/<client>/ — read-only, instant, no spend
curl -s https://api.cruva.com/v1/shop/products \
  -H "x-api-key: $CRUVA_API_KEY" -H "X-Shop-Id: <cruva_shop_id>" | jq .
```

Then **ask the user** (AskUserQuestion is the right tool — one question per decision):

1. **Which product?** Offer the catalogue's actual `product_name` values. One SKU per brief.
2. **How many videos to analyze?** The teardown's depth. 5 is a quick read, 10 is the default,
   15–20 for a hero SKU worth real spend. Every extra video is another mp4 download and another
   Gemini call, so this is a cost decision as much as a quality one.

Only then write `clients/<client>/configs/creative-brief.json` with `product_slug`,
`product_name`, `product.name_match`, and `calibration.top_videos_per_product` set to what they
chose.

**Why the gate exists.** Two Cruva behaviours make silent guessing dangerous:

- `POST /timeseries/products` is **broken server-side** (400s on every body shape). Product
  resolution goes through `GET /shop/products` instead, which is why you can list real names.
- The videos endpoint filters by one `product_id` when it is sent inside `search_params` (the
  documented body, re-probed 2026-11-09; top-level filters are silently ignored). The engine also
  filters client-side as a guard. A wrong product name still means a confident brief about the
  wrong SKU.

The engine refuses to guess on your behalf: an ambiguous `name_match` is a hard error that prints
every candidate, and a short pull is reported into `errors[]` and `videos.json` (`short: true`)
rather than passed off as a full teardown.

## Step 2 — write the client config

One JSON at `clients/<client>/configs/creative-brief.json`. Required: `brand`, `product_slug`,
`product_name`, `cruva_shop_id`. Everything else falls back to engine defaults (30d window, top 10
videos, `gemini-3.5-flash`, `claude-sonnet-5`).

**Write `positioning_hypothesis` and `calibration.brand_context` properly** — they steer both the
Gemini pass and the rollup, though (unlike your research notes) they are never cited as evidence.

```json
{
  "brand": "<client>",
  "cruva_shop_id": "<CRUVA_INTERNAL_SHOP_ID>",
  "product_slug": "example-product",
  "product_name": "Example Product",
  "product_url": "https://shop.tiktok.com/view/product/<product_id>",
  "calibration": {
    "brand_context": "[VERIFY per shop] what the brand sells, hero categories, claims to avoid"
  }
}
```

Set a real `brand_context` — it grounds both the Gemini visual pass and the Claude rollup. See
`engine/config.example.json` for the full shape — it ships with placeholders; fill in the client's
brand and Cruva internal shop id.

**The teardown is scoped to the SKU you confirmed in step 1, never auto-picked.** A creative brief
is per-product; the engine name-matches against the shop's catalogue and hard-errors rather than
choosing for you.

## Step 3 — gather market context with web search (you do this, not the engine)

**This step is [`/research`](../research/SKILL.md)** — the full procedure, the five search axes, and
the sourcing rules live there. Run it for this product, or follow it inline; either way it writes
`clients/<client>/deliverables/<product_slug>-<DATE>/research-notes.md`, which the engine picks up
automatically. Skip only when the brief genuinely needs no market context, and say so — don't skip
silently.

The short version: search what the shop's own videos cannot show you — how the product is positioned
and priced against near peers; the objections real buyers raise (the 1–3 star reviews are the useful
ones); claims competitors make that this brand should counter or avoid; category-specific compliance
landmines (health, beauty, and supplement claims especially).

**Every line carries its source inline.** The engine passes these notes to the merge, which is
instructed to carry a note's source through into the brief's evidence — so an uncited note either
gets dropped or, worse, becomes an uncited claim on a creator-facing asset. Keep it short and
decision-useful; this is not a research report.

```markdown
# Research notes — <brand> · <product> · <DATE>

## Positioning & price
- Sits ~$12 above the category median for a 30-day supply — source: <url>

## Objections buyers actually raise
- "Breaks me out in week 2" recurs across 1-star reviews — source: <url>

## Claims to avoid
- Competitors were warned by the FTC for "clinically proven" on this ingredient — source: <url>
```

Then continue to step 4 — the engine picks the file up automatically.

## Step 4 — run the pipeline

```bash
# from clients/<client>/ — --env-file loads the SHARED root key; passing it disables
# Bun's automatic cwd .env load, so name the client's .env explicitly too (missing = fine)
E="bun --env-file=../../.env --env-file=.env ../../skills/creative-brief/engine/creative-brief.ts"
$E --config configs/creative-brief.json
$E --config configs/creative-brief.json --no-visual    # no Gemini key yet
$E --config configs/creative-brief.json --no-research  # ignore any notes file
$E --config configs/creative-brief.json --dry-run      # fetch legs only
# From the repo root, add: --deliverables clients/<client>/deliverables
```

Default to a **full run** only when `GEMINI_API_KEY` is confirmed present; otherwise propose
`--no-visual` and say why the resulting brief will be thinner.

The run banner reports every leg up front — `dna` · `visual` · `research` · `merge` — so a missing
Gemini key, an absent research file, or a keyless merge is visible before the long fetch, not after.

## Step 4b — answer the merge in-session (keyless runs only)

Skip this when `ANTHROPIC_API_KEY` is set — the engine already did the merge.

Without that key the engine stops after the teardown and writes
`deliverables/<product_slug>-<DATE>/merge-request.md`. It contains the system prompt, the user
prompt with every input inlined (the winners with real GMV and transcripts, your research notes,
the baseline), and a `brief-data.json` scaffold. **You answer it**, exactly as the API would:

1. Read `merge-request.md` and produce the JSON object the prompt specifies.
2. Write `brief-data.json` using the scaffold — your object goes into `brief` verbatim, and
   **`winners` is copied across exactly as given**. Those cards are built from real Cruva rows in
   code; regenerating them from memory would put invented handles and GMV figures on a
   creator-facing asset.
3. Stamp `generated_at` and leave `model: "in-session (no API key)"` so the provenance is honest.

The prompt's rules bind you the same way they bind the API call: the teardown outranks the notes,
uncited market claims are forbidden, and if the visual pass did not run you cannot assert
lighting/framing/pacing. In a keyless run the DNA rollup is also deferred to you — the prompt says
so and hands you the raw winners to derive it from.

## Step 5 — read the output before rendering

Read `dna/<product>/dna.json`'s "what's working / what's not" and `brief-data.json`'s provenance
flags. Flag a thin pull (few videos, empty transcripts) or a `--no-visual` run to the user *before*
building the frame — a brief rendered on thin data looks identical to one rendered on good data,
which is exactly the failure this skill exists to prevent.

## Step 6 — render the brief (Presentation — house format, canonical)

**The render is a script, not a hand-build.** Everything below is filled by
`scripts/render-brief.ts` from `brief-data.json` into `skills/creative-brief/template.html`:

```bash
bun scripts/render-brief.ts <deliverable-dir> \
  --logo clients/<client>/brand/<logo>.png \
  --photo <deliverable-dir>/product.png
```

It writes `<deliverable-dir>/brief.html`. Do not hand-write brief HTML per run — that is how an
off-canon palette gets in, and the template is the checked renderer.

**Layout — Skin C, "field brief".** The brief is the one renderer off Skin B. It is a working
document a creator reads on a phone before a shoot, so it ships white, cool-neutral and flat, with a
dark cover block and no offset shadows — Skin B's hard borders read as a ledger at phone width. The
anatomy lives in `lib/report-chassis/components.ts` under Skin C and is pasted into the template
verbatim; the client kit recolors the ACCENT only, and **Skin C's type is house-locked** so a kit's
`heading_font` cannot undo the sans-only pairing.

Order is deliberate — the cover is read once, the shot list is read repeatedly on set:

1. **COVER** (ink, white type) — brand mark, `Brief · <DATE>`, eyebrow `SAY THIS FIRST`, H1 =
   `winning_hook`, the evidence line beneath it, then the product photo, name and
   `price · rating` on one line.
2. **SHOT LIST** — leads, and carries the largest body type in the document. One card per shot from
   `shot_list`, each with a filled circular step badge. Never a comma-run paragraph.
3. **SETUP** — `LOCATION · LIGHTING · ANGLE · CTA SHOT · LENGTH · PACING` from `format_recipe` as
   label chips; a row whose key is absent is omitted, never rendered empty. A `↳` note carries the
   structure and flags category defaults when `visual_analysis_present` is false.
4. **WHY IT SELLS** — every `hero_selling_points` entry: claim, then `↳ evidence`. One leading `↳`
   per line; internal source markers demote to `·`.
5. **IF THEY PUSH BACK** — `objection_handlers`, same claim/evidence shape.
6. **WATCH THESE FIRST** — the winner cards, each led by the creator's **cover frame** linked to the
   video with a `WATCH` chip, then `@handle` linked to the **creator profile** (a different
   destination from the video), GMV, views and `why_it_won`.
7. **MATCH THE LOOK** — `tips.light / .frame / .cut`, plus a `↳` footnote naming their basis.
8. **DO NOT SAY** — `what_to_avoid` in a red band. Loud on purpose: it is the compliance surface.
9. **DATA BASIS + FOOTER** — `notes_for_copywriter`, then
   `<brand> · per-creator brief · not for distribution` and the data-basis flags. **No model id, no
   build machinery, no vendor name** — this is a client-facing document.

### Cover frames

Cruva's video objects carry a `thumbnailUrl` and it is **null on every row** (verified 2026-09-04:
0/10 on a live shop, same for `mp4Url`); `tiktokUrl` is 10/10. So the engine fetches cover frames
from TikTok's public oEmbed endpoint —
`skills/creative-brief/engine/lib/video-thumbs.ts`, which writes `<dir>/thumbs/<videoId>.jpg` and is
also runnable standalone to backfill an existing brief:

```bash
bun skills/creative-brief/engine/lib/video-thumbs.ts <deliverable-dir>
```

The renderer inlines them as base64 and makes **no network calls**, so the deliverable is offline-safe
and the golden render is deterministic. A fetch failure leaves the card text-only — never a broken
image, never a substitute picture.

## Before you finish — run the gate

```bash
bun run check    # from the repo root
```

The presentation canon, the runtime rule (Bun only), the golden renders, and every engine's types and
tests. The brief has a committed golden at `skills/creative-brief/tests/golden/`; if you changed the
report's shape on purpose, `bun run sync-golden` and commit the new golden with your change.

## Operating constraints / Data-basis rules

- **Measured beats researched beats declared.** The teardown is measured and wins every
  disagreement — a web-sourced claim never overrides a pattern in the shop's own winners. Research
  notes must be **cited**, and their source rides through into the brief's evidence line. The
  config's `positioning_hypothesis` / `brand_context` shape framing only and are never cited.
- **No market context without the research step.** If `research_present` is false, the brief carries
  no competitor comparisons, category statistics, or review counts — producing them from memory is
  a defect. An honest generic line is correct where an invented specific one is not.
- **The visual layer is only asserted when Gemini actually ran.** If `visual_analysis_present` is
  false, lighting/framing/overlay/pacing stay generic — in the JSON *and* on the frame. Silently
  rendering a confident `LIGHTING` row off a `--no-visual` run is the same class of bug as a wrong
  formula.
- **The REAL product photo is part of the format.** Source it from the live TikTok Shop PDP
  (`https://shop.tiktok.com/view/product/<product_id>` → og:image / product cover). Save it into the
  deliverable folder and pass it as `--photo`; the render inlines it and cover-crops it to a square.
  Only if no live image can be sourced does the slot stay empty — never stock imagery, never another
  product.
- **Every claim carries a `↳` citation** naming its source (Cruva metric, DNA finding, review
  count). Video-level metrics you cannot source (2-sec view rate, hook-hold %) are labeled
  illustrative — never fabricated.
- **Winners come from `winners[]`, not from the model.** Every handle, GMV figure, and watch link
  on the frame is a real Cruva row. Never invent an outlier.
- **Skimmable in 5 seconds.** Big hook, short lines, generous whitespace.
- **Scoped writes.** Everything the render produces lands inside the deliverable folder: `brief.html`
  and `thumbs/`. Touch nothing else.
- **Don't invent copy.** If a `brief-data.json` field is missing, leave its zone empty or labeled.
- **No vendor names reach the page.** Every `evidence` string, and the `price` and `rating` strings,
  are printed verbatim to the creator. Writing "scored 8/10 by Gemini" or "$36 (Cruva catalogue)"
  puts your tooling in the client's deliverable. Cite the BASIS instead — "scored 8/10 on hook
  strength", "$36 (shop catalogue, YYYY-MM-DD)". Caught on the first real run; grep the render for
  vendor names before shipping it.
- **The teardown runs on `/timeseries/videos` alone.** `/timeseries/products` 400s on every
  documented date shape on this account, so rank products with `/shop/products` (or pass
  `--product`) instead. The `/intelligence/*` baseline is optional; this key can reach it, but its
  absence is still not a gap.
- **Keyless is a mode, not a degradation.** A run without `ANTHROPIC_API_KEY` produces the same
  brief — the merge just moves from the API into this session. What it does NOT license is
  freelancing: answer `merge-request.md`'s prompt as written, and never regenerate `winners[]`.
- **Interpret, don't rebuild.** `engine/lib/pipeline.ts` is the source of truth for the pull, the
  Gemini upload/analyze/schema, and the rollup; `engine/lib/brief-data.ts` for the merge. Change
  behavior there, not in a per-client fork. (Upstream source of truth is the AI-CMO `winning-dna.ts`
  + `build-brief-data.ts`; re-vendor from there if they advance.)
- **Secrets from `.env`.** Never commit a real key, shop id, or the raw `data/`/`deliverables/`.

## Posture

Read-only against Cruva — every path this pipeline touches is a READ, on standard-tier endpoints.
The ACTION surfaces in the wider Cruva toolset (DMs, sample approve/reject, automation toggles) are
out of scope and stay gated behind explicit human confirmation elsewhere. The only writes are files
inside the deliverable folder. The one outbound call the render path makes is to TikTok's public
oEmbed endpoint for the winners' cover frames, which is an unauthenticated read of public videos.
