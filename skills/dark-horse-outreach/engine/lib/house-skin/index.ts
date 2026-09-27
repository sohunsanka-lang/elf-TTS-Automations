/* GENERATED FILE — DO NOT EDIT.
 * Source of truth: lib/house-skin/index.ts (repo root).
 * Edit there, then run: bun run sync-house-skin
 * `bun run check-presentation` fails if this copy drifts.
 */
/**
 * house-skin — the presentation canon, applied automatically.
 *
 * Every client-facing renderer in this repo resolves its palette through
 * `resolveSkin()` instead of hardcoding hexes or reading brand-tokens.json
 * directly. That is what makes the canon a rule rather than a reminder:
 *
 *   - house neutrals (paper/card/ink/slate/muted/line) are FIXED per skin, so
 *     every report reads as one system regardless of client;
 *   - the brand kit recolors the ACCENT ONLY (clay → the brand's accent), which
 *     is the one thing the canon says a client may change;
 *   - anything the brand kit doesn't supply falls back to house, so a brand with
 *     no kit still renders on-canon instead of on whatever the renderer's old
 *     defaults happened to be.
 *
 * Adding a renderer? Call resolveSkin() + houseRootCss() and you are compliant
 * by construction. scripts/check-presentation.ts fails the build on hardcoded
 * off-canon hexes, so drift cannot land silently.
 *
 * reference/design-system.md is the prose companion to this file; tokens.json is
 * the data. This module is the only thing renderers import.
 */
import tokensJson from "./tokens.json" with { type: "json" };

export type SkinName = "A" | "B" | "C" | "D";

export interface HouseSkin {
  /** Which skin this is. Carried so the chassis can pick the matching ANATOMY —
   *  a skin is a palette AND a shape, and the two must never be mixed. */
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
  /** Light amber band for caveat/assumption banners. */
  amberTint: string;
  /** Status red + its band. House-locked: a status tone must never follow the brand accent. */
  red: string;
  redTint: string;
  blue: string;
  blueTint: string;
  /** Neutral non-data gray (unattributed segments, disabled states). */
  gray: string;
  headingFont: string;
  bodyFont: string;
  /** House monospace. System stack by design — no webfont for the few mono runs. */
  monoFont: string;
  /** Derived highlight band: A = mix(paper, line, 0.5); B = the accent tint (B's line is ink);
   *  C = a cool neutral wash (C's line is a hairline, so mixing it stays near-white). */
  surfaceAlt: string;
}

/** Shape of a brands/<brand>/config/brand-tokens.json file. All fields optional. */
export interface BrandTokens {
  brand?: string;
  accent?: string;
  accent2?: string;
  heading_font?: string;
  body_font?: string;
  /** Legacy neutrals. Read for nothing — the chassis is house. See _brandLocked. */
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

/** Linear blend. t=0 → a, t=1 → b. */
export function mix(a: string, b: string, t: number): string {
  const A = parseHex(a), B = parseHex(b);
  if (!A || !B) return a;
  return toHex([0, 1, 2].map((i) => A[i]! + (B[i]! - A[i]!) * t) as [number, number, number]);
}

/** True for a well-formed 6-digit hex. Used to reject junk in a brand kit. */
export function isHex(v: unknown): v is string {
  return typeof v === "string" && parseHex(v) !== null;
}

/**
 * Resolve the palette a renderer should use.
 *
 * House neutrals always win. The brand kit may supply `accent` (→ clay) and
 * `accent2` (→ clayDeep); the accent tint is derived from the accent so it stays
 * in family. A `[VERIFY]` or malformed value is IGNORED rather than rendered —
 * shipping a client report in a guessed color is worse than shipping it in house
 * clay.
 */
/** House default: Skin B — per reference/design-system.md, every render ships B unless the client asks for calm. */
export const DEFAULT_SKIN: SkinName = "B";

export function resolveSkin(brand: BrandTokens | null | undefined, skin: SkinName = DEFAULT_SKIN): HouseSkin {
  const base = SKINS[skin];
  if (!base) throw new Error(`Unknown skin "${skin}" — the canon defines ${Object.keys(SKINS).join(", ")}.`);

  // Skin D locks the accent: its blue is a structural signature (one page per
  // deck), not a brand slot. A client kit recolouring it would break the deck.
  const accentLocked = skin === "D";
  const accent = !accentLocked && isHex(brand?.accent) ? brand!.accent! : base.clay!;
  const accentDeep = !accentLocked && isHex(brand?.accent2) ? brand!.accent2! : (accent === base.clay ? base.clayDeep! : mix(accent, "#000000", 0.22));
  const accentTint = accent === base.clay ? base.clayTint! : mix(accent, base.card!, 0.82);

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
    // Skin C's type is house-LOCKED, like the status tones. C is deliberately
    // sans-only: it is a working document read at arm's length, and a display
    // serif at that size is exactly what makes it hard to scan. A client kit
    // carrying `heading_font` for the Skin B reports
    // must not leak into the brief and undo the skin.
    headingFont: skin === "C" || skin === "D" ? base.headingFont! : (typeof brand?.heading_font === "string" ? brand.heading_font : base.headingFont!),
    bodyFont: skin === "C" || skin === "D" ? base.bodyFont! : (typeof brand?.body_font === "string" ? brand.body_font : base.bodyFont!),
    monoFont: base.monoFont!,
    surfaceAlt:
      skin === "B" ? accentTint
      : skin === "C" ? mix(base.paper!, base.line!, 0.45)
      : skin === "D" ? mix(base.paper!, "#FFFFFF", 0.6)   // the light panel on the gray canvas
      : mix(base.paper!, base.line!, 0.5),
  };
}

/**
 * The canonical `:root{…}` block. Emit this verbatim — every renderer exposing
 * the same variable names is what lets one stylesheet idea travel between them.
 *
 * House names ONLY. The legacy aliases (--surface, --primary, --accent, --hero,
 * --subtext) were a migration shim and were removed on 2026-09-03 once every
 * renderer had moved across; --surface-alt is a house name and stays. Adding an
 * alias back re-opens the drift this function exists to close: two spellings for
 * one colour is how a render ends up half-migrated and nobody notices.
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

/** The house font stacks, as a body/heading pair. */
export function houseFontCss(s: HouseSkin): string {
  return `body{font-family:${s.bodyFont}}\n.serif,h1,h2{font-family:${s.headingFont}}\ncode,pre,.mono{font-family:${s.monoFont}}`;
}

/**
 * The house webfaces, base64-embedded — NEVER a Google Fonts @import.
 *
 * Every client-facing deliverable here is a standalone file that gets opened
 * offline, emailed, or dropped in a Slack DM. A linked webfont silently falls
 * back to Georgia/Helvetica in exactly those cases, which is how a report ends
 * up off-canon while its CSS looks correct. Playfair Display and Space Grotesk
 * are both SIL Open Font License, so embedding is permitted; both are variable,
 * so one file per family covers every weight (~60 KB total).
 *
 * font-display is BLOCK rather than swap: a data: URI has no fetch to wait on, so
 * there is nothing to swap in later, and block avoids any flash of fallback text.
 * (Chrome's print-to-PDF embeds these faces correctly either way — verified
 * 2026-09-03 by inspecting the emitted PDF's font subsets.)
 *
 * Engines call this next to houseRootCss(). Hand-written renders paste the
 * generated reference/house-fonts.css instead.
 */
export function houseFontFace(): string {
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
    out.push(
      `@font-face{font-family:'${family}';font-style:normal;font-weight:100 900;font-display:block;` +
        `src:url(data:font/woff2;base64,${b64}) format('woff2')}`,
    );
  }
  return out.join("\n");
}

/** Load a brand kit if present. Missing/unreadable → null → pure house render. */
export function loadBrandTokens(path: string): BrandTokens | null {
  try {
    // Bun/Node both provide this synchronously; renderers are offline scripts.
    const { readFileSync, existsSync } = require("node:fs") as typeof import("node:fs");
    if (!existsSync(path)) return null;
    return JSON.parse(readFileSync(path, "utf8")) as BrandTokens;
  } catch {
    return null;
  }
}

export const SKIN_NAMES: SkinName[] = ["A", "B", "C", "D"];
export { tokensJson as HOUSE_TOKENS };
