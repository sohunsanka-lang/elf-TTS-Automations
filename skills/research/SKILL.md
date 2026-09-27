---
name: research
description: Run a source-grounded market-research pass on one brand+product using your own web search — no API and no key — and write both a cited research-notes.md (the markdown /creative-brief consumes) and a schema-stable research.json (positioning, selling points, hook angles, objections, competitors, creator archetypes), with every claim carrying its source URLs and gaps marked rather than filled. Invoke as /research <client> <product> whenever a brief, launch plan, or competitive read needs market context the shop's own Cruva data cannot see.
---

# Market research — your own web search (/research)

Produce the market context a shop's own data cannot show you: how a product is positioned, what
buyers actually complain about, which claims are legally dangerous, who the real competitors are.

<!-- claims-check: off — this skill deliberately has no vendor API by design, not a discovered API gap -->
**There is no engine and no API key.** This skill is a procedure *you* execute with web search.
It replaced an EXA-powered engine — the capability stayed, the paid dependency and its opaque
result blob went away. What you gain is verifiable sourcing: every line traces to a URL a human
can open.

Most often this runs as **step 2 of [`/creative-brief`](../creative-brief/SKILL.md)**, which reads
the `research-notes.md` this skill writes. Run it standalone when a launch plan, forecast, or
competitive read needs the same grounding.

## What it produces

In `clients/<client>/deliverables/<product_slug>-<DATE>/`:

- **`research-notes.md`** — the primary artifact, and the exact file `/creative-brief` picks up.
  Short, decision-useful, **every claim carrying its source inline**. This is not a research report.
- **`research.json`** — the same findings structured, for skills that want fields rather than prose
  (`positioning`, `selling_points[]{claim,evidence,source_urls}`, `hook_angles[]{angle,why_it_works,
  example_video_url}`, `objections[]{objection,rebuttal,source_urls}`,
  `competitors[]{brand_name,why_relevant,source_url}`,
  `creator_archetypes[]{label,description,follower_band}`). Schema-stable with the retired EXA
  engine's output, so anything that consumed the old `research.json` still works.

Write the markdown always. Write the JSON when a downstream skill needs it or the user asks —
don't produce a JSON nobody reads.

## Prerequisites

- **Web search available** in this session. That is the whole toolchain — no key, no config, no
  engine, no `.env` entry.
- **Flat client layout.** Output under `clients/<client>/deliverables/<product_slug>-<DATE>/`.
- **The product identified well enough to search for it** — brand, product name, and ideally the
  live PDP URL. A guess at the product is a guess at every finding downstream.

## Steps

1. **Fix the target.** Confirm brand + product + region, and get the live PDP URL if there is one.
   Read it — the listing itself is a primary source for price, claims, and ingredients.
2. **Search along the five axes below.** Prefer primary and recent sources; a 2023 review of a
   reformulated product is worse than no source.
3. **Write `research-notes.md`**, every line carrying its source. Keep it tight — this feeds a
   one-page creative brief, not a slide deck.
4. **Write `research.json`** if a downstream skill needs the structured shape.
5. **Report what you could NOT find.** An explicit gap is a finding; a filled-in guess is a defect.

### The five axes

| Axis | What you are actually looking for |
|---|---|
| **Positioning & price** | Where this sits against near peers — price band, format, who it's for. Compare like to like. |
| **Objections buyers raise** | Real complaints in reviews, forums, comment threads. The 1–3 star reviews are the useful ones. |
| **Competitor claims** | What rivals assert, so the brief can counter or deliberately avoid it. |
| **Compliance landmines** | Category-specific claim risk — health, beauty, supplements especially. Warning letters and enforcement actions are gold. |
| **Creator archetypes** | Who credibly sells this category, and at what follower band. |

## Format — `research-notes.md`

```markdown
# Research notes — <brand> · <product> · <DATE>

## Positioning & price
- Sits ~$12 above the category median for a 30-day supply — source: <url>

## Objections buyers actually raise
- "Breaks me out in week 2" recurs across 1-star reviews — source: <url>

## Competitor claims to counter
- <Rival> leads on "dermatologist-tested"; this brand has no equivalent proof — source: <url>

## Claims to AVOID
- Competitors received FTC warning letters for "clinically proven" on this ingredient — source: <url>

## Creator archetypes
- Micro-tier (10–50k) skincare-routine creators; before/after is the working format — source: <url>

## Gaps — could not source
- No independent testing of the 90-day retention claim. [VERIFY with the client]
```

## Data-basis rules (non-negotiable)

- **Every claim carries its source URL.** A line without one is not a finding — delete it or move it
  to the Gaps section. Downstream, `/creative-brief` carries a note's source through into the
  brief's `evidence` field and prints it as a citation on an asset a creator receives, so an uncited
  note becomes an uncited public claim.
- **No fabrication, and no filling from memory.** If search does not surface it, it goes under
  **Gaps** with a `[VERIFY]`. Plausible-sounding invented statistics are the specific failure this
  skill exists to prevent — they survive review precisely because they sound right.
- **Never cite a source you did not open.** No reconstructing a URL that looks plausible.
- **Date-stamp volatile facts.** Prices, review counts, and rankings move; say when you saw them.
- **Own-shop data beats anything here.** These notes are the wider market, not this shop's reality.
  `/creative-brief` enforces that hierarchy — a note never overrides a pattern measured in the
  shop's own winners.
- **Don't ship another client's research.** Notes live in that client's deliverables folder; the
  competitor set comes from this engagement's brief, never a hardcoded brand list.

## Posture

Read-only, and lighter than any other skill here: web reads plus local file writes. No API key, no
Cruva call, no client account touched, nothing sent anywhere.
