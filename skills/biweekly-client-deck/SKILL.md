---
name: biweekly-client-deck
description: Build the biweekly TikTok Shop account review an agency sends a client — a 13-page 16:9 PDF covering the performance overview, how the two weeks trended, the highlights, the top three creator videos, the moves we are making to lift GMV, what category competitors are doing, how the client paces against a peer cohort on four levers, and the strategies the account manager is running next week. Windows are the last two complete Sun–Sat weeks against the two before. Every client runs the same engine, the same spine and the same skin; nothing about the design is per-client. Invoke as /biweekly-client-deck <client> whenever asked to build, refresh or schedule a biweekly client deck, account review or client-facing performance deck.
---

# Biweekly client deck — the account review (/biweekly-client-deck)

## Freshness (rules: [`../../reference/FRESHNESS.md`](../../reference/FRESHNESS.md))

- Vendor: cruva. Depends on: `cruva-api-notes.md` — the 21 valid `/shop/stats` keys, the
  required-`stats[]`-array quirk, and the NESTED `{region, params:{…}}` body every
  `/intelligence/*` route takes.
- Step 0: check that doc's stamp. Stale per FRESHNESS.md §2 → run `/cruva-probe <client>` first.
- Any failed call, or a success with an unexpected shape, is a FAILURE. The engine degrades one
  surface at a time and records it: a dead intelligence route drops the competitor pages to an
  "unavailable" panel and names the reason on the method page. It never invents a peer.
- **Paging differs by route.** `page_number` on `/intelligence/brands/search`, `page` on
  `/intelligence/brands/videos/list`. Getting it wrong returns 200 and the wrong page.

## What it produces

`clients/<client>/deliverables/biweekly-client-deck-<lastSaturday>.{html,artifact.html,pdf}`

Thirteen pages, fixed, in this order. The spine is not configurable — a client who gets a
different set of pages is getting a different report.

| # | Page | What it answers |
|---|---|---|
| 1 | Cover | Which brand, which two weeks, against which two |
| 2 | Divider 01 | Performance |
| 3 | Performance overview | Six KPIs against the prior window, GMV as the hero |
| 4 | How things are trending | GMV and videos across four weekly buckets |
| 5 | Highlights | The five or six things to know, each with its number |
| 6 | Top 3 creator videos | Who sold, with the cover frame and a link to the video |
| 7 | What we are doing to lift GMV | The moves, each with an owner and a due date |
| 8 | Divider 02 | Competitors |
| 9 | What competitors are doing | Category leaders, the peer cohort, the leader's top videos |
| 10 | How we pace against them | Four levers vs the peer median, with the gap to close |
| 11 | Divider 03 | Next week |
| 12 | Top strategies for next week | The account manager's plan |
| 13 | Method | Windows, definitions, sources, the resolved cohort, caveats |

The `.artifact.html` twin is the same deck without the standalone wrapper, for hosting.

## The engine (vendored, ships with this skill)

`engine/biweekly-client-deck.ts` — Cruva REST + intelligence → `RawPulls` → `derive` → `rules` →
`slides` → Chrome `--print-to-pdf`. Zero runtime dependencies. Read-only: it makes no writes to
Cruva.

```bash
# from the repo root
bun skills/biweekly-client-deck/engine/biweekly-client-deck.ts \
  --config clients/<slug>/configs/biweekly-client-deck.json \
  --out clients/<slug>/deliverables/biweekly-client-deck-<lastSaturday>.html \
  --logo clients/<slug>/logo.svg   # optional
```

`bun skills/biweekly-client-deck/engine/biweekly-client-deck.ts --help` is the flag list; the
header comment in the entry file is canonical. The ones that matter day to day:

- `--skip-off-week` — exit 0 without writing when the last complete Saturday is not on the
  client's cadence. This is what lets the job run WEEKLY on cron and still produce a deck
  fortnightly.
- `--fixture <json>` / `--dump-fixture <json>` — render offline from a capture, or capture this
  run. A fixture render needs no key and no network.
- `--dry-run` — resolve the window, the headline and the cohort, write nothing.
- `--logo-ink light|dark` — override the mark's ink when the asset cannot be read.
- `--force-lint` — ship despite a copy-rule violation. Last resort; see "The rules are enforced".

## Prerequisites

- `CRUVA_API_KEY` at the repo root. Run from the repo root and Bun loads it.
- `pdftoppm` on PATH (the engine verifies the PDF's page count rather than trusting Chrome).
- Optional: a client logo (`.svg` or `.png`) passed with `--logo` for the cover mark.
- Google Chrome at the default macOS path, or `CHROME_BIN`, for the PDF.

## Every client gets the SAME deck

This is the point of the skill, and the thing to protect.

1. **One engine, one spine, one skin.** Every client renders through
   `engine/lib/slides.ts` in Skin D. There is no per-client template, no per-client stylesheet
   and no per-client page list. If a client needs something the deck does not say, change the
   engine for everyone or put it in `standing_asks`.
2. **The config carries facts, never design.** `configs/biweekly-client-deck.json` holds the
   brand, the shop id, the owner, standing asks, caveats and threshold overrides. It cannot
   change a colour, a font, a page or an order. Generate it with
   `bun run scaffold-client --slug <slug>`; never hand-copy another client's.
3. **A brand kit recolours nothing here.** Skin D locks its accent AND its type, so
   `--brand-tokens` is inert for this deck by design. A client's Critical-red must never render
   in the client's own brand colour, and their headline must never render in their own font.
4. **The reference deck is Alpine USA, window ending 2026-09-19.** It is frozen at
   `tests/golden/alpine-usa.html` and re-rendered by `bun run check`. That file IS the design
   spec. If you want to know what a page should look like, open it.
5. **Never hand-write deck HTML.** Not for a one-off, not for a pitch. A hand-made deck is how an
   off-canon palette gets in front of a client, and it is invisible to every check in this repo.

## The rules are enforced, not documented

`bun run check` fails the build on all of this:

- **The renderer** (`engine/lib/render.ts`) must resolve its `:root`, its type and its component
  anatomy through the canon. `engine/lib/slides.ts` is listed as MARKUP_ONLY: it is still scanned
  for off-canon colours and font stacks, it just does not emit the style head.
- **The golden** re-renders the frozen Alpine USA fixture and diffs the output. Changed the deck on
  purpose? `bun run sync-golden` and commit the new golden WITH the change, so the diff shows a
  reviewer exactly what moved on the page.
- **The shop id** must appear in `clients/account-map.json`. A wrong id returns a clean 200 with
  another brand's numbers; there is no runtime symptom.
- **Types and unit tests** for the engine run in `check:engines`.

And the engine refuses to write a deck that breaks the house copy rules. These are hard failures
at run time, not warnings, because this runs unattended and reaches a client:

- an em-dash anywhere in the rendered text;
- the `"X, not Y"` construction;
- a vendor or product name (ours or our tooling's) in client-facing text;
- an action title over fifteen words;
- a page count that is not thirteen.

Nothing is written to disk when one fires. `--force-lint` overrides it for the single run where a
client's own name legitimately trips a rule; it prints what it forced past.

## Data-basis rules

- **Two bases, never mixed on a page.** `WINDOW` is measured inside the dates on the page. `LIFE`
  is program-to-date, used where the source ignores a date window. Every figure carries its tag,
  and the method page defines both.
- **Affiliate GMV and marketplace GMV are different numbers.** The scorecard's GMV comes from
  `/shop/stats` (the shop's own affiliate program). The competitor pages come from the
  marketplace intelligence routes. They will not agree, and they are never put side by side. The
  competitor pages compare marketplace to marketplace, which is the only fair comparison.
- **`creator_count` is cumulative.** It is tagged LIFE on the pacing page and shows no
  window-over-window delta, because a cumulative count cannot fall.
- **The peer cohort.** `competitors[]` in `configs/competitor-gap-analysis.json` wins when filled.
  Otherwise the cohort is the six brands NEAREST the client in two-week marketplace GMV, in
  EITHER direction, within 10x. Nearest in both directions is deliberate: taking the nearest
  brands *above* the client puts them last on sales by construction and makes the median a bar
  they cannot clear. Category leaders are shown separately and never enter the median.
- **The resolved cohort is printed to stderr as a paste-ready config hint, and rendered on the
  method page.** An unrecorded cohort is an unreproducible report.
- **Sample-to-post is caveated while the cohort is young.** The funnel binds on request date and
  creators take roughly twelve days to post, so a fresh window always looks like a collapse. The
  tile reads "maturing" rather than showing a red delta.

## Scheduling

Run it weekly and let the engine decide whether this is a deck week:

```cron
# 07:00 every Sunday. --skip-off-week exits 0 on the off weeks.
0 7 * * 0 cd /path/to/Employee-Sandbox && bun skills/biweekly-client-deck/engine/biweekly-client-deck.ts --config clients/<slug>/configs/biweekly-client-deck.json --out clients/<slug>/deliverables/biweekly-client-deck-$(date -v-1d +\%Y-\%m-\%d).html --skip-off-week
```

The cadence anchor is `calibration.cadence_anchor` (a Saturday). Every anchor + 14n days is a
deck week. Change the anchor to move a client's cadence; never change it to fix a missed run.

## Page 12: the account manager's strategies

The chain is `narrative.json` next to the deliverable, then rule-generated. A generated strategy is
badged **"Account manager to fill"** on the page, so an unfilled plan is visible rather than
silently passing as one. (The upstream version also read a Notion Brands row; this sandbox has no
Notion, so that path was removed.)

## Posture

Read-only. The deck reports; it does not act. No DM, no sample approval, no automation toggle and
no write of any kind happens here. The one thing it asks a human for is page 12, and it asks by
badging the page rather than by inventing a plan.

## Before you finish — run the gate

```bash
bun run check
```

Green means the shop id is on the roster, the renderer resolves through the canon, the golden
still matches, and the engine's types and tests pass. Then open the PDF and look at it. The
checks prove the deck is in the house system; only your eyes prove it is worth sending.
