/**
 * logo-ink — is the client's logo drawn in LIGHT ink or DARK ink?
 *
 * Skin D is a dark-panel deck, so the answer decides the mark's ground:
 *   light ink (VERB's white wordmark)  → sits bare on the dark panel
 *   dark ink  (a normal black wordmark) → needs a light chip behind it
 * Get it wrong and the mark vanishes. Shipping a white logo on the near-white
 * chip is exactly the bug this file exists to prevent.
 *
 * SVG is inspected: the declared paint is parsed and averaged. Raster logos
 * cannot be decoded without a dependency, so they report "unknown" and the
 * caller falls back to "dark" — the common case, and the behaviour the deck
 * had before this file existed. A client whose raster logo is light sets
 * `logo_ink: "light"` in its deck config.
 *
 * Pure and offline: it reads the bytes it is handed and returns a verdict.
 */

export type LogoInk = "light" | "dark";
export type InkVerdict = LogoInk | "unknown";

/** sRGB relative luminance, 0 (black) to 1 (white). */
export function luminance(hex: string): number {
  const c = expand(hex);
  if (!c) return 0.5;
  const f = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
}

/** #rgb / #rrggbb → [r,g,b]. Null for anything else. */
function expand(hex: string): [number, number, number] | null {
  const h = hex.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(h)) {
    return [parseInt(h[0]! + h[0], 16), parseInt(h[1]! + h[1], 16), parseInt(h[2]! + h[2], 16)];
  }
  if (/^[0-9a-f]{6}$/i.test(h)) {
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  return null;
}

/** The handful of colour keywords a logo export actually uses. */
const KEYWORDS: Record<string, string> = {
  white: "#ffffff",
  black: "#000000",
  currentcolor: "#000000",
};

/** Paint values that are not a colour: they tell us nothing about the ink. */
const NOT_PAINT = /^(none|transparent|inherit|url\(|context-)/i;

/**
 * Average the paint declared on an SVG's shapes. Returns null when the file
 * declares no usable colour (a pattern fill, or paint left to the host).
 */
export function svgInk(svg: string): InkVerdict {
  const paints: string[] = [];
  const push = (v: string | undefined) => {
    if (!v) return;
    const val = v.trim();
    if (!val || NOT_PAINT.test(val)) return;
    const kw = KEYWORDS[val.toLowerCase()];
    if (kw) { paints.push(kw); return; }
    if (expand(val)) paints.push(val);
  };
  // fill="…" / stroke="…" attributes
  for (const m of svg.matchAll(/\b(?:fill|stroke)\s*=\s*"([^"]*)"/gi)) push(m[1]);
  for (const m of svg.matchAll(/\b(?:fill|stroke)\s*=\s*'([^']*)'/gi)) push(m[1]);
  // fill: … / stroke: … inside style attributes and <style> blocks
  for (const m of svg.matchAll(/\b(?:fill|stroke)\s*:\s*([^;"'}\s]+)/gi)) push(m[1]);

  if (!paints.length) return "unknown";
  const mean = paints.reduce((a, p) => a + luminance(p), 0) / paints.length;
  return mean >= 0.5 ? "light" : "dark";
}

/**
 * The verdict the deck renders with.
 * `override` is the config's `logo_ink` and always wins; "auto" defers to the
 * asset. A raster logo, or an SVG that declares no paint, falls back to "dark".
 */
export function resolveLogoInk(
  bytes: Uint8Array | null,
  mime: string | null,
  override?: LogoInk | "auto" | null,
): LogoInk {
  if (override === "light" || override === "dark") return override;
  if (!bytes || mime !== "image/svg+xml") return "dark";
  const verdict = svgInk(new TextDecoder().decode(bytes));
  return verdict === "unknown" ? "dark" : verdict;
}
