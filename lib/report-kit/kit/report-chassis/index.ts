/**
 * report-chassis: the house SHAPE, applied automatically.
 *
 * `lib/house-skin/` answers "what colour and what type". This module answers
 * "what shape": one stylesheet of component rules that every client-facing
 * renderer emits verbatim, so two reports from two skills are the same document
 * with different numbers in it.
 *
 *   Engines emit `${chassisCss(skin)}` as the whole <style> head, or call
 *   `houseDocument()` below, which does that and wraps the page.
 *
 * Adding a component? Add it to ./components.ts, not to a renderer. A rule that
 * lives in one skill is a rule the other skills will re-invent slightly
 * differently. scripts/check-presentation.ts fails the build when a renderer
 * types its own colours, fonts or anatomy.
 */
import {
  houseFontFace,
  houseRootCss,
  houseFontCss,
  esc,
  type HouseSkin,
} from "../house-skin/index.ts";
import { componentCss } from "./components.ts";
import { chartCss } from "./charts.ts";
import { brandbar, foot } from "./sections.ts";

export * from "./components.ts";
export * from "./sections.ts";
export * from "./charts.ts";

/** An embedded webface a brand kit supplies (an open-licence font file). */
export interface ExtraFace {
  family: string;
  base64: string;
  /** CSS format() keyword: woff2, woff, truetype or opentype. */
  format: "woff2" | "woff" | "truetype" | "opentype";
  /** CSS font-weight for a static face, e.g. "700" (or a range "100 900"). Default: the full range, right for a variable face. */
  weight?: string;
}

/**
 * The complete <style> body for a client-facing document: embedded faces, the
 * client-resolved token block, the font bindings, then the component anatomy.
 * Order matters: @font-face must precede any rule that uses the family, and
 * the token block must precede every `var(--...)` reference.
 */
export function chassisCss(skin: HouseSkin, extraFaces: ExtraFace[] = []): string {
  return [
    houseFontFace(extraFaces),
    houseRootCss(skin),
    houseFontCss(skin),
    componentCss(skin.name),
    skin.name === "C" ? "" : chartCss(),
  ].join("\n");
}

/** The skin-independent half, for tests that compare anatomy by skin. */
export function chassisComponentCss(skin: "A" | "B" | "C" = "B"): string {
  return componentCss(skin);
}

/** What a renderer knows about the client whose document this is. */
export interface DocumentBrand {
  /** Display name, always present. */
  name: string;
  /** Data URI of the client's mark, when the brand kit holds one. */
  logoSrc?: string;
  /** Rendered height of the header mark, in px. */
  logoHeight?: number;
  /** Open-licence faces from the brand kit, embedded alongside the house faces. */
  faces?: ExtraFace[];
}

/**
 * Wrap body HTML into a full offline-safe document on the chassis.
 *
 * Skin B and A documents get the brand bar first and the footer mark last.
 * Skin C (the field brief) draws its own cover with the brand bar inside it,
 * so the wrapper adds nothing around the body there.
 */
export function houseDocument(opts: {
  title: string;
  body: string;
  skin: HouseSkin;
  brand: DocumentBrand;
  /** Right-hand stamp in the brand bar, e.g. the report name. */
  stamp?: string;
  /** Footer label and basis line. Skin B and A only. */
  footer?: { label: string; basis: string };
  /** Extra CSS specific to this renderer. Tokens and geometry only. */
  extraCss?: string;
  /** The body draws its own brand bar (the brief's header carries the product name). */
  ownBrandbar?: boolean;
}): string {
  const field = opts.skin.name === "C" || opts.ownBrandbar === true;
  const head = field ? "" : brandbar({ brand: opts.brand.name, logoSrc: opts.brand.logoSrc, height: opts.brand.logoHeight, stamp: opts.stamp });
  const tail = !field && opts.footer ? foot({ brand: opts.brand.name, logoSrc: opts.brand.logoSrc, label: opts.footer.label, basis: opts.footer.basis }) : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(opts.title)}</title>
<style>${chassisCss(opts.skin, opts.brand.faces ?? [])}${opts.extraCss ?? ""}</style></head><body>
<div class="wrap">${head}${opts.body}${tail}</div>
</body></html>`;
}
