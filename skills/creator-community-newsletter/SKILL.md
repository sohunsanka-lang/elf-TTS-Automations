---
name: creator-community-newsletter
description: Design creator-community newsletters for a brand's TikTok Shop affiliates in two modes: Mode 2 (the default whenever someone asks for newsletter templates or designs) builds a six-artboard email template canvas (Announcement 600 and 375, Holiday announcement, Biweekly issue 600 and 375, brand kit) as a Claude Design artifact in the brand's own tokens, using block-editor-safe layouts and [BRACKET] placeholders, with saving to beehiiv as a separate later phase; Mode 1 renders a single 1080x1920 Figma newsletter frame (masthead, top-creator spotlight, winning-content deep dive, brand deals, personalized brief, pro tip) from Cruva data or masked demo content for a deck. Invoke as /creator-community-newsletter <client> [templates|figma] whenever asked to produce newsletter templates, an email newsletter design, a weekly creator newsletter, a community newsletter, or a newsletter mockup for a brand.
---

# Creator-community newsletter (/creator-community-newsletter)

## Freshness (rules: [`../../reference/FRESHNESS.md`](../../reference/FRESHNESS.md))

- Vendor: cruva. Depends on: `cruva-mcp-reference.md` §12 (community campaigns), §9 (creator/brand
  data).
- Step 0: check that doc's stamp — stale per FRESHNESS.md §2 → run the MCP census / `/cruva-probe
  <client>` first.
- Any failed call, or success with an unexpected shape, is a FAILURE → self-correct via live
  introspection, then write back.
- **Known drift surface, live-verified 2026-08-19 — `list_community_campaigns` is NOT the
  boosted-commission field** (it's a contests/retainers system; see Step D). No confirmed Cruva
  field exposes boosted-commission/open-offer state — source from the client's brief. Also
  live-verified: Step B's creator-stat pills were over-documented — `views`/`CVR`/`AOV` don't exist
  on `list_brand_creators` or `search_brand_products`, only GMV/followers. Demo mode is the default
  fallback, which makes a broken Cruva path invisible — if real-data mode is requested and a call
  fails, say so rather than silently rendering masked content.

Produce a polished, single-frame **weekly creator newsletter** for a brand's affiliate community — the kind
sent to the creators who sell for the shop. It renders via the **Figma MCP** in the brand's visual tokens
and is skimmable in 5 seconds at thumbnail size. Output is a newsletter mockup PNG (for a deck or a preview);
the same structure can back a real send once a list is wired.

This is the reusable structure generalized from a real newsletter build (a six-zone layout modeled on strong
creator newsletters — editorial deep-dive + numbered job cards + "what this means for you" framing). It is a
**design/render** skill — it does **not** email anyone.

## Modes

| Mode | When | Output |
|---|---|---|
| **Mode 2: email template canvas** (default) | Asked for newsletter templates, email designs, beehiiv/Klaviyo templates, or "a newsletter" with no other cue | One Claude Design canvas with six artboards, in the brand's tokens, every unknown a `[BRACKET]` |
| **Mode 1: Figma frame** | Asked for a newsletter mockup for a deck, a Figma frame, or a filled weekly issue from Cruva data | One 1080x1920 Figma frame plus PNG exports |

Mode 2 is documented first below; Mode 1 keeps its original steps unchanged after it.

## Mode 2: email template canvas

Reusable creator-email templates a brand fills at send time. Reference build: the Clean Skin Club
canvas (Nov 2026), which this section generalizes. Use the reference for **structure only**: never
copy another client's colors, logo, badges, copy or uploaded images.

### Mode 2 prerequisites

- The Artifact tool (Claude Design type). Start with `Artifact` `action: "quickstart"`,
  `intent: "design"`, then create the canvas with the returned `type_url` and follow the type's
  instructions exactly (index file first, then one artboard per publish).
- Brand tokens, in this order: `clients/<client>/configs/brand-tokens.json` or
  `clients/<client>/configs/brand.json`, plus `clients/<client>/brand/BRAND.md` for roles, type rules
  and logo rules. Missing both: stop and build tokens first (read the brand guide or site). Never fill
  a gap with another client's hexes or a house default.
- Fonts: the brand's licensed faces are rarely loadable. Use the fallbacks the client's token file
  names; where it names none, pick the closest Google Font and say so in the report.
- Logo: an uploaded asset (`publish` with `asset: true`) when the client folder has the file.
  None on file: a labelled `[LOGO]` placeholder or a live-text stand-in, flagged in the brand kit.

### Mode 2 artboards (canvas.json `boards` + `order`)

| File | Size | Content |
|---|---|---|
| `Main.dc.html` | 600 wide | **Announcement.** Loud brand ground with a centered logo and large headline; one-line subhead with the opportunity; primary pill CTA; hero image slot; three repeated units alternating photo side (photo, title, label, short text, pill or text link); dashed dividers between units; creator spotlight; key takeaway with the CTA repeated once; contrasting closing section; footer (reply line, brand standards row, social, logo band, unsubscribe, `[MAILING ADDRESS]`). |
| `AnnounceMobile.dc.html` | 375 wide | The announcement stacked to one column. |
| `HolidayAnnounce.dc.html` | 600 wide | Seasonal variant of the announcement: event or call invite, "what we'll cover" cards, special guest, key takeaway, date and time line. |
| `Issue.dc.html` | 600 wide | **Biweekly issue**, four blocks: (1) Earning opportunity headline block; (2) What's working: 2-3 videos, each thumbnail + `@[handle]` + the hook word for word + one line on why it works; (3) Product focus: one product, one tip, links to the other collections (a `collection` color tweak is fine); (4) Next step: where full briefs live (Discord or the brand's hub). Footer as above. |
| `IssueMobile.dc.html` | 375 wide | The issue stacked to one column. |
| `BrandKit.dc.html` | 640 wide | Tokens with roles, type scale halved for a 600 email, buttons, font fallbacks, placeholder and image rules. |

Add two sticky notes with default subject and preview lines per template, and a `title1` note per row.

### Mode 2 rules (non-negotiable)

- **The client's tokens only.** Grep every `.dc.html` for the reference build's hexes and name
  (and any other client's) before publishing; zero hits.
- **Respect the brand's own type and color rules** from BRAND.md over the reference layout (e.g. a
  serif that is never all caps loses the reference's uppercase headings; a fill-only color never
  carries text).
- **Email-safe, block-editor layouts only:** single column or a simple two-column row, solid fills,
  pill buttons, dashed or solid rules. No absolutely positioned stickers, overlaps, gradients,
  background images behind text, or anything a beehiiv/Klaviyo block editor cannot rebuild.
- **Live text, never baked images.** Headlines, numbers and CTAs stay text; images are labelled
  placeholders with their export size (`[PRODUCT PHOTO · 500 × 640]`).
- **`[BRACKET]` every unknown.** No invented stats, GMV, prizes, dates, handles, product names or
  community links. Footer badges come only from the brand's documented product standards.
- **Copy hygiene:** no em-dashes, no aphoristic "X, not Y" headings, one primary CTA per email
  repeated once at most.
- **Audience is the brand's TikTok Shop creators**, not shoppers: drop shopper promos (referral
  credits, discount codes).

### Mode 2 phase 2: save to the ESP (separate, later, human-started)

The canvas is the deliverable. Saving to beehiiv is its own phase, run only when asked:
1. Confirm the workspace plan allows writes (`get_workspace`; beehiiv Free is read-only via MCP).
2. Run `learn_post_authoring` (table of contents, then the nodes you need, including `theme`) and
   map each canvas section to real nodes. **Never guess the HTML or node format.**
3. Upload images with `save_image`, then `save_post_template` per template and
   `save_post_template_theme` for fonts, colors and buttons.

### Mode 2 return

The canvas URL (private until the user shares it), font substitutions, any `[VERIFY]` items (logo,
community link), and what differed from the reference layout and why.

## Mode 1: Figma frame

## What it produces

One single-frame Figma newsletter (default 1080×1920, 9:16 — inserts into a deck at any size), exported as PNG
@2x and @3x to `clients/<client>/deliverables/newsletter-<DATE>/`, with these zones top-to-bottom:

- **A · Masthead** — "<BRAND> WEEKLY" eyebrow + issue/date, an H1 hook line, a one-line subhead teasing the issue.
- **B · Top-creator spotlight** — the week's standout creator + their stat pills (GMV, views, CVR, AOV) and what they did.
- **C · The deep dive** — a winning-content teardown: 3 numbered "what changed" steps + a "what this means for you →" footer.
- **D · This week's brand deals** — 1–3 product/offer cards (boosted-commission badge, sample-available, apply-by, brief CTA).
- **E · Your personalized brief** — a per-creator "your next angle" card (optional; personalized variant per recipient).
- **F · Pro tip + sign-off** — one tactical tip + a signed sign-off ("Made with <agency> AI").

## Prerequisites

- **Figma MCP server** enabled and authenticated (`whoami` returns an account) with edit access to the target file.
- **Brand tokens**, in the same order as Mode 2: `clients/<client>/configs/brand-tokens.json` or
  `clients/<client>/configs/brand.json` (colors, typography, `figma_style_names` when present), plus
  `clients/<client>/brand/BRAND.md`. Never hardcode a palette; read it from the config.
- **Cruva MCP connector**, for real-data mode only. Check it is connected and `list_shops` shows the
  client's shop. If it is not, stop and say so; do not fall back to masked demo content unless the
  user asked for demo mode.
- **Content**: either real Cruva data (Steps 2–5 below) or **masked-but-realistic** demo content for a deck. Which one is
  a decision up front (see Step 0).

## Step 0 — decide up front

- **Target file:** append a page to an existing brand/deck Figma file (paste the `file_key`) or create a fresh file.
  **Never call `create_new_file` if a file key is provided.**
- **Data mode:** *real* (pull from Cruva) or *masked demo* (plausible, anonymized handles/numbers for a deck — label it
  "structure real, numbers masked"). Default to masked demo unless asked for a live newsletter, since real handles/earnings
  are sensitive.
- **Brand palette:** load `configs/brand-tokens.json`, else `configs/brand.json`; only if neither exists, sample the
  deck/brand site and build tokens first.

## Step 1 — layout the frame in brand tokens

Open the file (by `file_key`, else create), add one auto-layout frame `newsletter-<DATE>` (vertical, ~32px gap, ~56px
horizontal padding). Treat the token file's colors / typography (and `figma_style_names` when present) as the source of truth for every
fill and text style (headings = the brand's display face; body/UI = its sans). Chips/pills = 999 radius; cards = ~16–20
radius, ~24–28 padding, 1px hairline border on white. Keep generous whitespace — this is a presentation asset, not a wall
of text.

## Steps 2–5 — fill the content (real-data mode; skip/mask for demo mode)

- **B · Top creator** — the shop's top affiliate for the window by GMV (`list_brand_creators`) →
  handle + GMV pill + one line on what worked. *(Corrected 2026-08-19, live-verified against Alpine
  USA: `list_brand_creators` returns `handle`, `Brand GMV`, `Platform GMV (30d)`, `Followers` — no
  `views`, `CVR`, or `AOV` field exists on this tool. Drop those pills; use only GMV + followers/
  platform-GMV as context. `search_brand_products` (the shop's own catalog) has no GMV field either
  — `price`/`units_sold`/`stock` only — so views/CVR/AOV for this card aren't sourceable from either
  tool; drop them rather than fabricate them.)*
- **C · Deep dive** — the winning-content teardown. **Reuse the `/creative-brief` engine** (top winning videos → Cruva structured
  hook/format insights + Gemini visual analysis) to derive the 3 "what changed" steps and the recommended next angle —
  don't re-derive the analysis here; run `/creative-brief` (or read its latest `dna.json`) and translate the winning pattern into
  the three creator-facing steps.
- **D · Brand deals** — 1–3 current offers: products with an active/boosted commission or open sample program.
  *(Corrected 2026-08-19, live-verified: `list_community_campaigns` was called live against Alpine
  USA (24 real campaigns) — it is a **contests/retainers system** (`campaign_type`: contest/retainer/
  bingo/leaderboard/sweepstakes, plus `status`/`budget`/payout terms/`Joined`/`Applied`/`Videos`
  counts/`share_link`), structurally unrelated to "boosted commission on product X." This was a
  guessed mapping and it was wrong. No confirmed Cruva field currently exposes per-product
  boosted-commission / open-offer state.)* Default to sourcing deal rows from the client's brief
  instead — that was always the documented fallback and is now the primary path until a real field
  is found.
- **E · Personalized brief** — optional per-creator variant: their next angle, derived from `/content-feedback`'s
  per-creator read (their last videos vs the `/creative-brief` winning pattern). Only include when producing personalized copies.

## Step 6 — export & return

Export the frame @2x and @3x PNG to `clients/<client>/deliverables/newsletter-<DATE>/`. Return the Figma node URL + the
PNG paths + one line on anything that didn't render cleanly. To fix a single zone, select it and re-run just that zone.

## Operating constraints (non-negotiable)

- **Render only — never send.** This produces a mockup/preview PNG. It does not wire to a subscriber list or email
  anyone; a real send is a separate, human-gated step.
- **No fabrication of real numbers.** In real-data mode every figure comes from a Cruva read. In demo mode, numbers are
  **masked and labeled** as illustrative ("structure real, numbers masked") — never present masked demo numbers as real.
- **Brand-token-driven, house chassis.** All fills/type come from the brand token file (`configs/brand-tokens.json` or `configs/brand.json`), never
  hardcoded colors — applied over a house skin from
  [`reference/design-system.md`](../../reference/design-system.md) (brand tokens recolor the
  accent; the chassis, chip semantics, and `↳` citation style stay house).
- **One frame, scoped writes.** Add a single frame on the configured page; never `create_new_file` when a key is given,
  never touch the rest of the canvas.

## Posture

Read-only against Cruva (data pulls only); the one write is a single Figma frame on the configured page. Sending the
newsletter to real creators is out of scope and must stay a separate, explicitly-confirmed action.
