---
name: anti-ai-design
description: Check any HTML design this repo makes for a client (a deck, a creative brief, a newsletter, a report page, a template) against the 20 tells of AI-generated design from the video Alexandra shared, ruled against the client's own brand guide, with a lint script for the tells a machine can see and a render pass for the ones it cannot; it reports, then fixes what is ours to fix. Invoke as /anti-ai-design <client> <file.html> before any designed asset goes to the client, or whenever someone says a design "looks AI" or asks to unslop it.
---

# Anti-AI design check (/anti-ai-design)

Generic AI design has a look: a serif headline with one italic word, a pill above it, tight
tracking, a faded second sentence, a grid of bordered cards, a gradient banner. Clients can spot it
in a second, and it says nobody chose anything. This skill catches it before the client does.

It is built from the video Alexandra Tanner shared on 2026-11-19, Charles Liu's "20 AI Design Slop
Indicators" ([source notes](reference/source-video.md), with the example design the video shows for
each item). The video's own method has three moves, and
this skill keeps all three:

1. **Show it a reference.** For a client that is their brand guide and the creative team's templates,
   never a site the model likes.
2. **Turn the list into a skill.** This file.
3. **Choose the fonts and colours yourself.** They are already chosen: they live in
   `clients/<client>/brand/BRAND.md` and `clients/<client>/configs/anti-ai-design.json`. The model
   never picks a face or a hex.

## What it produces

- A **findings table** for one HTML file: the video's 20 indicators plus two house copy rules
  (em-dashes, "X, not Y" headlines), each marked `fail`, `review`, `judgment` or `clear`, with
  examples. Printed to stdout; `--out` writes it to a file, `--json` gives the same as data.
- **Fixes**, made by you, to whatever this repo authored: copy, titles, the data passed to a
  renderer, a hand-built template. See "What is ours to fix" for what is not.
- One line per review and judgment item saying what you decided and why, for the PR or the note
  that goes with the asset.

## Prerequisites

- Bun (as for every engine here). No key, no network, no Cruva call.
- The client's config at `clients/<client>/configs/anti-ai-design.json`. Naturium's exists. For a new
  client, copy its shape and fill every value from that client's brand guide with a `_source` note;
  without a config the lint still runs but skips the font and palette checks.
- The asset as an HTML file, and a way to look at it rendered (open it in a browser, or rasterise the
  PDF the way `reference/design-system.md` describes). Several rows can only be judged on the render.

## Steps

1. **Find what governs the asset.** In order: the creative team's own template for this kind of asset
   (if they sent one), the client's `BRAND.md`, then the house kit (`reference/design-system.md`).
   A higher source overrides this checklist: if Naturium's creative team puts a pill label on a slide,
   that pill stays.
2. **Run the lint.**
   ```bash
   bun skills/anti-ai-design/engine/anti-ai-design.ts <file.html> \
     --config clients/<client>/configs/anti-ai-design.json
   ```
   It exits 1 if anything fails.
3. **Look at the render** with the table beside you. Settle every `judgment` row (5, 8, 9, 10, 16 at
   least) and every `review` row against the ruling below. A count over budget is a question, not a
   verdict: twelve verdict chips on a creative table may all carry meaning.
4. **Fix what is ours** (next section), then run the lint again until nothing fails.
5. **Write down the calls.** One line per review or judgment row you kept, with the reason ("pills
   kept: they are the SCALE / CUT verdicts"). Put it in the PR body or the delivery note.

## What is ours to fix

- **Fix in place:** copy we wrote, titles, headings, labels, the JSON a renderer takes, a template or
  page built by hand for this client, a skill's config.
- **Do not hand-edit kit output.** `lib/report-kit`, `lib/house-skin` and every vendored copy are
  generated (`CLAUDE.md`). A finding that lives in a kit component, such as the negative tracking on
  every house heading, is reported as a kit change for `clankers-report-kit`, then re-synced. List it
  under "kit findings" in your note.
- **Do not edit the creative team's template** to satisfy this list. If their template trips a row,
  note it and leave it.

## The 20 indicators, ruled for Naturium

Rulings come from `clients/naturium/brand/BRAND.md` (Naturium Brand Guide 2026). "Lint" says what the
script checks; the rest is yours to judge.

| # | Indicator (video) | Naturium ruling | Lint |
|---|---|---|---|
| 1 | Tags & pills | A pill must carry a state the reader acts on: a verdict (SCALE, CUT), a data basis (L30D), or a label the creative team's template places. No decorative "New", "AI-powered" or category tags on every card. The video's example: a row of outlined mono caps tags under every service description. | fully rounded rules and pill/tag/chip/badge classes over budget: review |
| 2 | Excessive italics | Naturium has two italic devices and only two: *one* / *where* / *day* in the brand line, and ingredient callouts (*0.5% Salicylic Acid*). The serif headline with one italic word for flair ("Small studio. *Wide-open* thinking.") is the video's example of slop. | italics outside the config's words and patterns: review |
| 3 | Instrument Serif | Never. Headlines and product names are Canela (web fallback Playfair Display). No other display serif. The video's example pairs it with an italic coloured product name and a "New" pill, all three tells at once. | Instrument Serif: fail; a face the config does not name: review |
| 4 | Negative kerning | Never. The guide tracks headers at 5pt or 0%, body at 4%, caps at 10%: zero or wider. | any negative letter-spacing: fail |
| 5 | Over-the-top detailed UI | No fake dashboards, status dots, timestamps, version strings or micro-labels. The video's example is a dashboard with a micro-stat under every KPI and a "Synced" badge on every row. A chart only when it carries a number from the data. | fake telemetry: review; otherwise judge |
| 6 | Overusing dividers | Separate with space; the guide asks for generous clear space. Tables keep their row rules; nothing else stacks hairlines. | rules over budget: review |
| 7 | Color shades & opacities | Text is black or white, full strength. Coral, yellow and the world colours are fills, never text. No faded second sentence, no rgba greys, only palette hexes. | translucency over budget, any off-palette hex: review |
| 8 | Containers with borders | Content sits on a fill (coral, bone, yellow) or on white space. A box needs a reason. House report tables and tiles keep their kit borders. | border rules over budget: review; otherwise judge |
| 9 | Overly detailed diagrams | One idea a sentence cannot carry, or use a product photo. No many-node flow charts: the video's example is nested boxes, numbered nodes and dashed connectors. | judge |
| 10 | Verbose, redundant text | The voice is "facts, not fluff": simple, accurate, one idea per block. Cut anything that restates the headline. No single-word lines. | paragraphs over the word budget: review; otherwise judge |
| 11 | Code breadcrumbs | Never: no `// labels`, paths, prompts or `<code>` styling in a beauty brand asset. | breadcrumb: fail; a code element: review |
| 12 | Section numbering | Number only a real sequence, like the steps of a routine. No 01 / 02 / 03 or "02 · PLAN" on sections, and no italic roman numerals (i. ii. iii.) over columns, which is the video's example. | 01-style and roman-numeral labels: review |
| 13 | Eyebrows | Allowed by the guide (Averta Bold caps at 10%, or small Calling Code), so at most one per page or slide, and only when it adds a fact the heading does not, such as the franchise (MULTI-PEPTIDE). Never the video's version: a mono caps label with a leading dash that names the company above every headline. | uppercase rules over budget: review |
| 14 | Dithering | Never. Imagery is real product and creator photography (BRAND.md, Photo & video). | fail |
| 15 | ASCII images | Never. | fail |
| 16 | Squircles | No rounded-square icon tiles. The letter-in-circle ingredient badge is the brand's own pack mark; use it only next to the product it belongs to. | soft corners over budget: review; otherwise judge |
| 17 | Excessive mono fonts | Calling Code only, and only small: CTAs, eyebrows, infographic labels. Never body, numbers or headings, and never one mono word inside a headline (the video's example: "lives in your `terminal`" with a cursor block). | mono rules over budget: review |
| 18 | ALL CAPS subtitles | Subtitles and deks are sentence case. Caps belong to eyebrows of four words or fewer. Canela is never set in caps. | 5+ words typed in caps: review |
| 19 | Gradient backgrounds | Never a CSS gradient. Flat brand fills; gradation belongs in the photography's lighting. | fail (the config can allow, Naturium's does not) |
| 20 | Periods in titles | Headers and product names take no punctuation. Only a single full-sentence headline ends in a period. The video's example is the staccato pair ("Plans first. Acts second.", "Any model. Even offline."): never write a title as two clipped fragments. The approved lines keep their own ("Every one. Every where. Every day."). | short or two-fragment title with a period: fail; a longer single sentence: review. Reads h1 to h6 and any element with a title, heading or headline class |
| + | House copy rules | No em-dashes. No "X, not Y" headlines (`CLAUDE.md`). | fail |

### Before and after, in Naturium's terms

| Don't | Do |
|---|---|
| `NEW` pill + `// skincare` label + "A better kind of *glow*." | "Multi-Peptide Advanced Serum" in Canela, title case, no period |
| Grey 45% second sentence under the headline | One black sentence, or cut it |
| Four bordered cards with an icon square each | One coral block with the claim and the product shot |
| Purple-to-blue gradient banner for the CTA | Bone ground, black type, a small Calling Code "SHOP NOW" |
| "SKINCARE THAT WORKS FOR EVERYONE, EVERYWHERE" as a subtitle | The approved line as written, "Consistency is the Key to Skin You Love", or one sentence-case line in Averta |
| 01 / 02 / 03 on the sections of a newsletter | Plain section heads; numbers only for "Step 1: cleanse" |

## Operating constraints

- **The brand outranks the video.** The video is a list of defaults to avoid, not a style. Where
  `BRAND.md` or the creative team prescribes a device the video lists (eyebrows, mono CTAs, the italic
  one / where / day), the brand wins and the row is a budget, not a ban.
- **The lint is a floor.** Zero fails does not mean the design is good; rows 5, 8, 9, 10 and 16 are
  mostly judged on the render.
- **Budgets are ours, not the client's.** The starting numbers in the config were set by Clankers on
  2026-11-20 and are marked `[VERIFY]` until Alexandra or the creative team confirms them. Change them
  in the config, with a note, never in the engine.
- **No new faces or colours.** A fix uses what the config lists. If the creative team's template uses
  something it does not list, add it to the config with a `_source` note before using it.
- **Look at the deliverable, not the source.** A PDF is checked as a PDF (`reference/design-system.md`,
  "PDF exports get verified as PDFs").

## Posture

Read-only by default: the lint reads one file and writes nothing unless `--out` is given. Fixes
happen in this repo's own files, under review in a pull request. Nothing is sent, posted or written
to Cruva, and the creative team's templates and the generated kit are never edited here.
