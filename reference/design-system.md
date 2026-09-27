# Design system — the house presentation canon

Every client-facing render this repo produces uses ONE of the house skins below. This file is the **visual source of truth** for all skills — the same way
`reference/cruva/` is the source of truth for API behavior. A render that follows a skill's data
logic but not this chassis is a **presentation sync-drift bug**, exactly like a formula mismatch.

Provenance: extracted from the rendered deliverables of the source library. **Those paths do
not exist in this repo** — they are upstream history, not files you can open here.

> **THIS FILE IS PROSE. `lib/house-skin/tokens.json` IS TRUTH.**
> Renderers read the JSON, never this document. Never retype a hex from here into a render — that is
> exactly how a near-house palette gets born. To change a token: edit `tokens.json`, run
> `bun run sync-house-skin`, then `bun run check`.
>
> Hand-written renders paste the generated `:root` from `reference/house-skin.css` verbatim.
> Engine renders call `resolveSkin()` + `houseRootCss()`. `bun run check` fails the build on either
> a hardcoded off-canon colour or a hand-written `:root` in a registered renderer.
>
> **Skin B is this repo's default.** The table below describes both skins; B is what ships unless a
> client explicitly asks for calm.
>
> *Local addition 2026-09-03:* `red` / `redTint` status tones, house-locked — see `tokens.json`
> `_statusColours`.

## Which skin, when

| Skin | Character | Use for |
|---|---|---|
| **A — paper & clay** | Calm, editorial | Opt-in only, when a client explicitly asks for a quieter report |
| **B — neo-brutalist** | Loud, hard-edged, demo-ready | **THE DEFAULT.** Every REPORT ships B unless the client asks for calm |
| **C — field brief** | White, cool, flat; a dark cover block | **Creator-facing working documents** read on a phone — `/creative-brief`. Chosen 2026-09-04: B's hard borders and offset shadows read as a ledger at phone width |
| **D — panel deck** | Dark panels on a light canvas, one grotesk, enormous light-weight numbers | **Projected 16:9 decks** — `/biweekly-client-deck`. Chosen 2026-09-09: a deck is read at throw distance, where B's borders and C's hairlines both disappear |

Client brand tokens may **recolor the accent** (swap clay for the brand accent) but the chassis —
type pairing, borders/shadows, section anatomy, chip semantics — stays fixed so every report reads
as one system. Never invent a third skin per client.

## Skin A — paper & clay

```css
:root{
  --paper:#FAF9F5; --card:#FFFFFF; --ink:#1F1E1B; --slate:#4A4843; --muted:#7C776E;
  --clay:#D97757; --clay-deep:#BD5D42; --clay-tint:#F6E7DF;
  --line:#E7E2D6; --green:#3F7A54; --green-tint:#E4EFE7; --amber:#9A6B12;
  --blue:#3E5C79; --blue-tint:#E7EDF3;
}
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;
     background:var(--paper);color:var(--ink);line-height:1.55}
/* display: h1/h2, KPI values, big numbers */
.serif{font-family:Georgia,"Times New Roman",serif;font-weight:800;letter-spacing:-.01em}
.hero h1{font-size:52px;line-height:1.02}
```

Soft 1px `--line` borders, subtle radii, generous whitespace. Georgia serif for display, system
sans for body.

## Skin B — neo-brutalist

```css
:root{
  --paper:#FBF3E9; --card:#FFFDF9; --ink:#181310; --slate:#3A322C; --muted:#7A6E63;
  --clay:#D97757; --clay-deep:#BD5D42; --clay-tint:#FBE4D8;
  --line:#181310; --green:#2E7D4E; --green-tint:#D7EFDD; --amber:#8A5A00;
  --blue:#2E5A82; --blue-tint:#DCE8F3;
}
body{font-family:'Space Grotesk',Helvetica,Arial,sans-serif;background:var(--paper);color:var(--ink)}
.serif,h1,h2{font-family:'Playfair Display',Georgia,serif;font-weight:900}
```

Signature moves (all load-bearing — skipping any one breaks the look):
- **Hard ink borders**: 3px on cards/tables/chips-2px, 4px on hero/CTA.
- **Offset hard shadows** (no blur): `box-shadow:5px 5px 0 var(--ink)` on tiles/cards,
  `6px 6px 0 var(--clay)` on h2/banners, `12px 12px 0 var(--ink)` on the hero,
  `12px 12px 0 var(--clay)` on the CTA.
- **h2 = white Playfair 900 (24px) on an ink box**, `padding:8px 16px`, clay shadow, with a white
  26×26 numbered square (`h2 .n`) inline.
- **Hero = clay box**, 4px ink border, 12px ink shadow; eyebrow 12px uppercase tracked `.18em` in
  `#2a130a`; h1 Playfair 900 52px white; dek `#fbe9e0`; metaline `#f4dbd0`.
- **CTA footer = ink box** (“Want this run on your shop every Monday?” pattern), clay pill button
  with a `--paper` border.

## Skin D — panel deck

```css
:root{
  --paper:#DBDBDB; --card:#1E1F22; --ink:#141517; --slate:#A6A8AE; --muted:#6F7176;
  --clay:#2B3FA8; --clay-deep:#1F2F84; --clay-tint:#C9CFEA;
  --line:#3A3B40; --gray:#55575D;
  --green:#6FCF97; --green-tint:#1F3A2A; --amber:#E0B454; --amber-tint:#3D3218;
  --red:#F07178; --red-tint:#3E1F24; --blue:#7A8CE0; --blue-tint:#23295A;
}
body{font-family:'Space Grotesk',Helvetica,Arial,sans-serif;background:var(--paper);color:var(--ink)}
```

The palette is **inverted on purpose**: `--card` is the DARK panel and `--paper` is the light
canvas behind it. The status tones are re-pitched for a dark ground — a Skin B green on a near-black
panel is unreadable — but they remain house-locked, so a Critical still reads as the house red.

Signature moves (all load-bearing):
- **Dark panels on a light canvas.** `--card` at `border-radius:20px`, **no border and no shadow**.
  Separation comes from the value gap between panel and canvas, nothing else. A border added here
  reads as a bug at projection size.
- **One grotesk, one weight for display.** Space Grotesk 300 from 44px to 160px, letter-spacing
  `-.04em`, `font-variant-numeric:tabular-nums`. Numbers are the loudest thing on every page.
- **Breadcrumb pill** top-left: `Biweekly | <Section>`, 12px, 1px `--slate` border, fully rounded.
- **Full-bleed divider pages**: a giant two-digit section number, the section word beneath it,
  hairline rows along the bottom, and progress dots. Display type on these pages prints `#fff` to
  match a white client mark rather than the dimmer `--paper`.
- **Outline versus filled bars** for prior versus current, joined by a dotted connector carrying
  the delta. Prior is `--gray` outline; current is filled.
- **Exactly one accent page.** `--clay` is a single blue, and it may cover exactly one page in the
  deck (the "what we are doing" page). A second accent page and the emphasis is gone.

**Skin D locks its accent AND its type.** A client brand kit is inert against it by design: this is
a report about the client's own numbers, and rendering it in the client's palette makes the status
tones meaningless. `--brand-tokens` is accepted and ignored.

## A skin is a palette AND a shape

`lib/report-chassis/components.ts` holds one anatomy per skin and `chassisCss(skin)` picks it from
the skin you already hold — B is neo-brutalist (3px ink borders, offset hard shadows, square), C is
flat (1px hairlines, 6px radii, no shadows, a dark cover), D is panelled (20px radii, no borders, no
shadows, dark on light). You cannot mix them: `bun run check`
verifies a template's pasted `:root` and its pasted anatomy come from the same skin. Adding a skin
means adding its anatomy there too.

**Skin C's and Skin D's type is house-locked**, like the status tones. C is deliberately sans-only because it is
read at arm's length; a client kit carrying `heading_font` for the B reports must not leak into the
brief and undo the skin.

## Component anatomy (skins A and B)

- **KPI tile**: label (10.5px uppercase, muted, tracked) → value (display font, 30–32px) → delta
  (`▲ +7.6%` green / `▼ −11.6%` clay-deep, bold) → note (10.5px muted). Four-up hero scorecard.
- **Basis tags**: any metric that is not the report's native window carries a bordered mini-tag —
  `LIFE`, `WEEKLY`, `L30D` — next to its label. Never present a lifetime KPI beside a weekly one
  untagged.
- **Verdict chips**: uppercase 10px bold, 2px ink border (Skin B) / tinted bg (both):
  `SCALE`=green-tint/green · `MAINTAIN`/`HOLD`=blue-tint/blue · `REPLACE`/`PAUSE`=clay-tint/clay-deep ·
  `CUT`=neutral. Same semantics in every skill — green means fund it, clay means stop it.
- **Tables**: header row = ink bg, white 10px uppercase tracked; 2px ink row rules (Skin B) or 1px
  `--line` (Skin A); the client's own row highlighted (clay bg, white text) in benchmark tables. A
  per-video/per-unit efficiency column (e.g. `$/Video`) belongs on any benchmark table that has the
  raw inputs to compute it — don't show scale columns (sales, creators) without the efficiency one.
- **Peer/competitor snapshot card**: name (bold, no number badge — distinguishes it from numbered
  step/action cards) → an inline stat row (mono, muted, 3–4 key metrics) → one line reading that
  peer's *own* performance standalone, not vs the report's target. Two-up grid. Used in
  `/competitor-gap-analysis`'s Competitor snapshot section; reusable anywhere a report benchmarks
  against a named cohort.
- **Data citations**: `↳  <claim source>` — small (12.5–15px), muted, one per grounded claim.
  In briefs every hook/selling-point/setup claim carries one.
- **Banner/caveat box**: tint bg (`--clay-tint`/amber tint), ink border, bold uppercase lead-in.
- **Numbered step/action cards**: colored square/badge + title + tag (`free · this week`) + body.

## Hard rules

- **Offline-safe HTML**: inline CSS only, no CDN/webfont `<link>`s. Skin B's Playfair/Space Grotesk
  may be referenced with local fallbacks (`Georgia,serif` / `Helvetica,Arial,sans-serif`) — the
  render must survive with zero network.
- **Charts are markup, never `<canvas>`**: CSS bars and inline SVG only — no Chart.js or any JS chart
  library. Canvas paints once at render time and races the webfont load during headless PDF export,
  garbling or dropping axis labels; markup text always renders.
- **PDF exports get verified as PDFs**: export via viewport-first sizing (set the viewport to the page
  width *before* `page.pdf()` — paper size doesn't drive layout), `document.fonts.ready` + networkidle,
  `emulateMedia('screen')`, one continuous page at `scrollHeight`; then rasterize the PDF itself
  (`pdftoppm`) and eyeball it — the browser preview is not the deliverable. Full procedure:
  `skills/competitor-gap-analysis/SKILL.md` → "PDF render guardrails".
- **Deltas need a basis**: every `▲/▼` states its comparison (`WoW`, `vs prior window`) — computed
  from real data (e.g. `totals.prev`), never eyeballed.
- **No fabrication**: the chassis never gets filled with invented numbers; if a slot has no sourced
  value, the slot says so (`pending warehouse`, `unconfirmed`) rather than faking one.
- **`.artifact.html`** variants (Claude-artifact-wrapped copies) share the exact same body — wrap,
  don't restyle.
