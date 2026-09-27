/**
 * render — wrap the slides in a standalone document.
 *
 * The <style> head is the house chassis for the resolved skin plus the deck
 * sheet for that skin, both generated (chassisCss + deckCss). Nothing is
 * hand-written here, which is what lets scripts/check-presentation.ts treat this
 * renderer like the others: resolved palette, embedded type, no off-canon hex.
 *
 * The deck ships in Skin D ("panel deck") by default.
 */

import { resolveSkin, type HouseSkin } from "../lib/house-skin/index.ts";
import { chassisCss, deckCss, esc } from "../lib/report-chassis/index.ts";
import { buildSlides, type SlideContext } from "./slides.ts";

export function renderDeck(ctx: SlideContext, skin: HouseSkin = resolveSkin(null, "D")): string {
  const d = ctx.d;
  const slides = buildSlides(ctx);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=1280">
<title>${esc(d.brand)} · TikTok Shop biweekly review · ${esc(d.windows.current.to)}</title>
<style>${chassisCss(skin)}
${deckCss(skin)}</style></head><body><div class="deck">
${slides.join("\n")}
</div></body></html>`;
}

/** Strip the standalone wrapper so the deck can be hosted as a fragment. */
export function toFragment(doc: string): string {
  const start = doc.indexOf("<title>");
  return doc.slice(start).replace("</style></head><body>", "</style>\n").replace(/<\/body><\/html>\s*$/, "").trim() + "\n";
}
