# Getting brand-book pages out of a view-only Figma Slides deck

The Figma MCP `get_screenshot` errors with "you don't have edit access" on a deck shared
view-only, and `get_metadata` does not support `/slides/` at all. Two ways out.

## A. Export (best quality, needs a download approval)

File menu (top-left icon) → File → **Export slides to…** → PDF. Ask the user in chat
before the download (name, source, size). Then `pdftoppm -r 150 deck.pdf slides/NN` and
name the pages.

## B. Chrome capture (no permissions, 1456×820, proven)

1. Open the deck in Chrome (logged into Figma). Single-slide view (left toolbar icon).
2. Click a filmstrip thumbnail so the filmstrip has focus; `Up` ×70 goes to slide 1.
3. Per slide: `Down`, `wait 2`, then `zoom` on region `(230,60)→(1226,620)` with
   `save_to_disk: true` and no `scale` (scale shrinks the saved file too). The slide
   canvas sits in that region at the default 58% zoom on a 1455×840 viewport; check one
   screenshot first if the window size differs.
4. Collect node ids if you need them:
   `new URL(location.href).searchParams.get('node-id')` via `javascript_tool` after each
   `Down` with a 1s wait (without the wait it reads the previous slide's id).
5. Saved files land in `/var/folders/.../claude-chrome-screenshots-*/screenshot-<ts>-<n>.png`;
   `<n>` increments per capture. Copy and crop the 10px grey frame:
   `sips -c 800 1436 --cropOffset 10 10 file.png`.

Text on the captures is legible at Discord's embed size; product cards with small type
are the limit, which is why they go one per message.

## Reading the deck for facts

Zoom captures are readable enough to transcribe. Take manifesto, story, mission, values,
vision, purpose pages, voice/grammar tables, audience, and every product card
(tagline, hero use-case, features, SKUs). Note what the brand book does NOT have
(retail, reviews, commission) so research covers it.
