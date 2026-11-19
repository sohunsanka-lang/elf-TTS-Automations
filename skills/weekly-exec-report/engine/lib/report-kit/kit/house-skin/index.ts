/**
 * house-skin: the presentation canon, applied automatically.
 *
 * Every client-facing renderer in this repo resolves its palette through
 * `resolveSkin()` instead of typing hexes or reading a brand kit directly.
 * That is what makes the canon a rule rather than a reminder:
 *
 *   - house neutrals (paper/card/ink/slate/muted/line) are FIXED per skin, so
 *     every report reads as one system regardless of client;
 *   - the brand kit recolors the ACCENT ONLY (clay becomes the brand's accent),
 *     which is the one thing the canon says a client may change;
 *   - anything the brand kit does not supply falls back to house, so a brand
 *     with no kit still renders on-canon.
 *
 * `lib/report-chassis/` owns the SHAPE (borders, shadows, headings, tables) and
 * is what renderers actually import; this module is the colour and type half.
 * reference/design-system.md is the prose companion; tokens.json is the data.
 */
import tokensJson from "./tokens.json" with { type: "json" };

export type SkinName = "A" | "B" | "C";

export interface HouseSkin {
  /** Which skin this is. Carried so the chassis picks the matching anatomy. */
  name: SkinName;
  paper: string;
  card: string;
  ink: string;
  slate: string;
  muted: string;
  clay: string;
  clayDeep: string;
  clayTint: string;
  line: string;
  green: string;
  greenTint: string;
  amber: string;
  amberTint: string;
  /** Status red and its band. House-locked: a status tone never follows the brand accent. */
  red: string;
  redTint: string;
  blue: string;
  blueTint: string;
  /** Neutral non-data gray (unattributed segments, disabled states). */
  gray: string;
  headingFont: string;
  bodyFont: string;
  monoFont: string;
  /** Derived highlight band. See tokens.json `_derived`. */
  surfaceAlt: string;
}

/** Shape of a client's brand-tokens.json. All fields optional; junk is ignored. */
export interface BrandTokens {
  brand?: string;
  accent?: string;
  accent2?: string;
  heading_font?: string;
  body_font?: string;
  [k: string]: unknown;
}

const SKINS = tokensJson.skins as Record<SkinName, Record<string, string>>;

function clamp255(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function parseHex(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const v = parseInt(m[1]!, 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function toHex(rgb: [number, number, number]): string {
  return "#" + rgb.map((c) => clamp255(c).toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** Linear blend. t=0 gives a, t=1 gives b. */
export function mix(a: string, b: string, t: number): string {
  const A = parseHex(a), B = parseHex(b);
  if (!A || !B) return a;
  return toHex([0, 1, 2].map((i) => A[i]! + (B[i]! - A[i]!) * t) as [number, number, number]);
}

/** True for a well-formed 6-digit hex. Used to reject junk in a brand kit. */
export function isHex(v: unknown): v is string {
  return typeof v === "string" && parseHex(v) !== null;
}

/** Relative luminance, for the contrast check below. */
function luminance(hex: string): number {
  const rgb = parseHex(hex);
  if (!rgb) return 0;
  const lin = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
}

/** WCAG contrast ratio between two hexes. */
export function contrast(a: string, b: string): number {
  const la = luminance(a), lb = luminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** House default: Skin B. Every report ships B; the creative brief ships C. */
export const DEFAULT_SKIN: SkinName = "B";

/**
 * Resolve the palette a renderer should use.
 *
 * House neutrals always win. The brand kit may supply `accent` (to clay) and
 * `accent2` (to clayDeep); the accent tint is derived so it stays in family.
 * A malformed value is IGNORED rather than rendered: shipping a client report in
 * a guessed colour is worse than shipping it in house clay. An accent that
 * cannot carry white text (the hero and h2 boxes are white on accent) is
 * darkened until it can, so a pastel brand colour never produces unreadable type.
 */
export function resolveSkin(brand: BrandTokens | null | undefined, skin: SkinName = DEFAULT_SKIN): HouseSkin {
  const base = SKINS[skin];
  if (!base) throw new Error(`Unknown skin "${skin}": the canon defines ${Object.keys(SKINS).join(", ")}.`);

  let accent = isHex(brand?.accent) ? brand!.accent!.toUpperCase() : base.clay!;
  // white type sits on the accent in Skin B; 3:1 is the floor for large bold type
  let guard = 0;
  while (accent !== base.clay && contrast(accent, "#FFFFFF") < 3 && guard++ < 12) accent = mix(accent, "#000000", 0.12);
  const accentDeep = isHex(brand?.accent2) ? brand!.accent2!.toUpperCase() : (accent === base.clay ? base.clayDeep! : mix(accent, "#000000", 0.22));
  const accentTint = accent === base.clay ? base.clayTint! : mix(accent, base.card!, 0.82);

  const fontsLocked = skin === "C";
  return {
    name: skin,
    paper: base.paper!,
    card: base.card!,
    ink: base.ink!,
    slate: base.slate!,
    muted: base.muted!,
    clay: accent,
    clayDeep: accentDeep,
    clayTint: accentTint,
    line: base.line!,
    green: base.green!,
    greenTint: base.greenTint!,
    amber: base.amber!,
    amberTint: base.amberTint!,
    red: base.red!,
    redTint: base.redTint!,
    blue: base.blue!,
    blueTint: base.blueTint!,
    gray: base.gray!,
    headingFont: !fontsLocked && typeof brand?.heading_font === "string" && brand.heading_font ? brand.heading_font : base.headingFont!,
    bodyFont: !fontsLocked && typeof brand?.body_font === "string" && brand.body_font ? brand.body_font : base.bodyFont!,
    monoFont: base.monoFont!,
    surfaceAlt:
      skin === "B" ? accentTint
      : skin === "C" ? mix(base.paper!, base.line!, 0.45)
      : mix(base.paper!, base.line!, 0.5),
  };
}

/**
 * The canonical `:root{...}` block. Emit this verbatim: every renderer exposing
 * the same variable names is what lets one stylesheet idea travel between them.
 */
export function houseRootCss(s: HouseSkin): string {
  return `:root{` +
    `--paper:${s.paper};--card:${s.card};--ink:${s.ink};--slate:${s.slate};--muted:${s.muted};` +
    `--clay:${s.clay};--clay-deep:${s.clayDeep};--clay-tint:${s.clayTint};--line:${s.line};` +
    `--green:${s.green};--green-tint:${s.greenTint};--amber:${s.amber};--amber-tint:${s.amberTint};` +
    `--red:${s.red};--red-tint:${s.redTint};--blue:${s.blue};--blue-tint:${s.blueTint};` +
    `--surface-alt:${s.surfaceAlt};--gray:${s.gray};` +
    `--font-heading:${s.headingFont};--font-body:${s.bodyFont};--font-mono:${s.monoFont}` +
    `}`;
}

/** The house font stacks, bound to the elements that use them. */
export function houseFontCss(s: HouseSkin): string {
  return `body{font-family:${s.bodyFont}}\n.serif,h1,h2{font-family:${s.headingFont}}\ncode,pre,.mono{font-family:${s.monoFont}}`;
}

/**
 * The house webfaces, base64-embedded. Never a linked webfont.
 *
 * Every deliverable here is a standalone file that gets opened offline, emailed
 * or dropped in a chat. A linked face silently falls back to Georgia/Helvetica
 * in exactly those cases. Playfair Display and Space Grotesk are both SIL Open
 * Font License, variable, so one file per family covers every weight.
 *
 * font-display is block: a data URI has no fetch to wait on, so there is nothing
 * to swap in later, and block avoids a flash of fallback text.
 */
export function houseFontFace(extraFaces: Array<{ family: string; base64: string; format: "woff2" | "woff" | "truetype" | "opentype"; weight?: string }> = []): string {
  const { readFileSync, existsSync } = require("node:fs") as typeof import("node:fs");
  const { join } = require("node:path") as typeof import("node:path");
  const dir = join(__dirname, "fonts");
  const faces: [string, string][] = [
    ["Playfair Display", "playfair-display.woff2"],
    ["Space Grotesk", "space-grotesk.woff2"],
  ];
  const out: string[] = [];
  for (const [family, file] of faces) {
    const p = join(dir, file);
    if (!existsSync(p)) continue;
    const b64 = readFileSync(p).toString("base64");
    out.push(face(family, b64, "woff2"));
  }
  for (const f of extraFaces) out.push(face(f.family, f.base64, f.format, f.weight));
  return out.join("\n");
}

const FONT_MIME = { woff2: "font/woff2", woff: "font/woff", truetype: "font/ttf", opentype: "font/otf" } as const;

function face(family: string, b64: string, format: keyof typeof FONT_MIME, weight = "100 900"): string {
  const w = /^\d{3}( \d{3})?$/.test(weight) ? weight : "100 900";
  return `@font-face{font-family:'${family.replace(/'/g, "")}';font-style:normal;font-weight:${w};font-display:block;` +
    `src:url(data:${FONT_MIME[format]};base64,${b64}) format('${format}')}`;
}

/** Load a brand kit if present. Missing or unreadable gives null: a pure house render. */
export function loadBrandTokens(path: string): BrandTokens | null {
  try {
    const { readFileSync, existsSync } = require("node:fs") as typeof import("node:fs");
    if (!existsSync(path)) return null;
    return JSON.parse(readFileSync(path, "utf8")) as BrandTokens;
  } catch {
    return null;
  }
}

/** Escape untrusted text for HTML. Apply to every API-sourced string. */
export const esc = (s: unknown): string =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

export const SKIN_NAMES: SkinName[] = ["A", "B", "C"];
export { tokensJson as HOUSE_TOKENS };
