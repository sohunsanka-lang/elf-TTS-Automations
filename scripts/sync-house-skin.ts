#!/usr/bin/env bun
/**
 * sync-house-skin.ts — push the canonical house skin into each vendored engine.
 *
 * `lib/house-skin/` is the ONE source of truth for the presentation canon. But
 * the skill engines are deliberately vendored (SKILL.md promises a `git clone`
 * of `skills/<slug>/` alone is self-contained), so they cannot import across the
 * repo root. This script copies the canon into each engine that needs it and
 * stamps it GENERATED; `check-presentation.ts` fails the build if a copy ever
 * drifts from the canonical file.
 *
 * Net effect: one place to edit, no drift, vendoring intact.
 *
 *   bun run sync-house-skin        # write the copies
 *   bun run check-presentation     # verify them (also runs in `bun run check`)
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { resolveSkin, houseRootCss, houseFontCss, houseFontFace, DEFAULT_SKIN } from "../lib/house-skin/index.ts";
import { chassisComponentCss } from "../lib/report-chassis/index.ts";

const ROOT = join(import.meta.dir, "..");
const SRC_DIR = join(ROOT, "lib", "house-skin");
const CHASSIS_SRC_DIR = join(ROOT, "lib", "report-chassis");

/** Engines that render client-facing output and therefore vendor the canon. */
export const VENDOR_TARGETS = [
  "skills/gmv-max-weekly-audit/engine/lib/house-skin",
  "skills/affiliate-health-score/engine/lib/house-skin",
  "skills/biweekly-client-deck/engine/lib/house-skin",
  "skills/weekly-client-report/engine/lib/house-skin",
  "skills/dark-horse-outreach/engine/lib/house-skin",
];

export const VENDOR_FILES = ["index.ts", "tokens.json"];

/**
 * The component anatomy travels with the skin. `report-chassis/index.ts` imports
 * `../house-skin/index.ts`, and that relative path resolves identically in the
 * canonical tree (lib/report-chassis → lib/house-skin) and in a vendored engine
 * (engine/lib/report-chassis → engine/lib/house-skin), so the copy is byte-plain.
 */
export const CHASSIS_TARGETS = [
  "skills/gmv-max-weekly-audit/engine/lib/report-chassis",
  "skills/affiliate-health-score/engine/lib/report-chassis",
  "skills/biweekly-client-deck/engine/lib/report-chassis",
  "skills/weekly-client-report/engine/lib/report-chassis",
  "skills/dark-horse-outreach/engine/lib/report-chassis",
];
export const CHASSIS_FILES = ["index.ts", "components.ts", "sections.ts"];
/** The webfaces each vendored engine needs to embed type without a network call. */
export const VENDOR_FONTS = ["playfair-display.woff2", "space-grotesk.woff2"];

const BANNER = `/* GENERATED FILE — DO NOT EDIT.
 * Source of truth: lib/house-skin/index.ts (repo root).
 * Edit there, then run: bun run sync-house-skin
 * \`bun run check-presentation\` fails if this copy drifts.
 */
`;

export function canonicalBody(file: string): string {
  return readFileSync(join(SRC_DIR, file), "utf8");
}

export function chassisBody(file: string): string {
  return readFileSync(join(CHASSIS_SRC_DIR, file), "utf8");
}

/** What a vendored chassis file must contain, byte for byte. */
export function vendoredChassis(file: string): string {
  return BANNER.replace("lib/house-skin/index.ts", "lib/report-chassis/" + file) + chassisBody(file);
}

/** What a vendored copy must contain, byte for byte. */
export function vendoredContent(file: string): string {
  const body = canonicalBody(file);
  // JSON can't carry a comment banner; it is compared bare.
  return file.endsWith(".json") ? body : BANNER + body;
}

/**
 * reference/house-skin.css — the PASTE SOURCE for hand-written renders.
 *
 * Skills with no engine (weekly-goal-pacing, trend-analysis, brief's HTML pass)
 * have an AI session write the HTML itself. Retyping hexes from prose is where
 * hallucinated palettes come from, so this file is generated from the canon for
 * copying verbatim: paste the block, write CSS against the variables, done.
 */
export const GENERATED_FONTS_PATH = "reference/house-fonts.css";

/**
 * reference/house-fonts.css — the PASTE SOURCE for hand-written renders' type.
 *
 * Same reason as house-skin.css: a hand-written render that @imports Google
 * Fonts loses the house type the moment the file is opened offline, which is
 * how these deliverables are actually opened. Paste this block and the type
 * travels with the file.
 */
export function generatedFontsCss(): string {
  const b = resolveSkin(null, "B");
  return `/* GENERATED FILE — DO NOT EDIT (source: lib/house-skin/fonts/*.woff2; regen: bun run sync-house-skin).
 * The house webfaces, base64-embedded. Paste this block verbatim into a hand-written render, right
 * after the :root block from house-skin.css. NEVER link Google Fonts instead — a linked face falls
 * back silently when the file is opened offline, and the report ships off-canon while its CSS looks
 * correct. Playfair Display + Space Grotesk are SIL Open Font License; both are variable, so one
 * file per family covers every weight. */
${houseFontFace()}
${houseFontCss(b)}
`;
}

export function generatedCss(): string {
  const b = resolveSkin(null, "B");
  const a = resolveSkin(null, "A");
  return `/* GENERATED FILE — DO NOT EDIT (source: lib/house-skin/tokens.json; regen: bun run sync-house-skin).
 * Paste source for hand-written renders. Copy ONE skin block verbatim into your <style> — never
 * hand-type hexes from prose. Skin ${DEFAULT_SKIN} is this repo's default. To carry a client accent, replace
 * ONLY the three --clay* values with resolveSkin({accent})'s output or the client's accent + a
 * derived tint; every other variable is house-locked. Component anatomy: reference/design-system.md. */

/* ---- Skin B — neo-brutalist (THE DEFAULT) ---- */
${houseRootCss(b)}
body{font-family:${b.bodyFont};margin:0;background:var(--paper);color:var(--ink);line-height:1.55}
.serif,h1,h2{font-family:${b.headingFont};font-weight:900}

/* ---- Skin A — paper & clay (opt-in calm) ---- */
/*
${houseRootCss(a)}
body{font-family:${a.bodyFont};margin:0;background:var(--paper);color:var(--ink);line-height:1.55}
.serif{font-family:${a.headingFont};font-weight:800;letter-spacing:-.01em}
*/
`;
}

export const GENERATED_CSS_PATH = "reference/house-skin.css";
export const GENERATED_CHASSIS_PATH = "reference/report-chassis.css";

/**
 * reference/report-chassis.css — the PASTE SOURCE for a template-backed render's
 * component anatomy, the shape half of what house-skin.css does for colour.
 *
 * A template pastes three blocks verbatim: the :root from house-skin.css, the
 * @font-face from house-fonts.css, and this. Hand-rolling borders and shadows
 * from the prose in design-system.md is exactly how the gap-analysis template
 * ended up soft-edged while its own shipped deliverable was neo-brutalist.
 */
export function generatedChassisCss(): string {
  return `/* GENERATED FILE — DO NOT EDIT (source: lib/report-chassis/components.ts; regen: bun run sync-house-skin).
 * The house COMPONENT ANATOMY for SKIN B (neo-brutalist) — the reports. Paste verbatim into a
 * hand-written render, after the :root block from house-skin.css and the @font-face block from
 * house-fonts.css. Every rule references var(--…) only, so this block is identical in every report
 * regardless of client accent. Do not hand-tune a border width or a shadow offset here — change
 * lib/report-chassis/components.ts and re-sync. */

${chassisComponentCss("B")}
`;
}

export const GENERATED_BRIEF_CHASSIS_PATH = "reference/brief-chassis.css";

/**
 * reference/brief-chassis.css — the SKIN C (field brief) anatomy.
 *
 * A skin is a palette AND a shape. Skin C is white, cool-neutral and flat; its
 * anatomy is hairlines, small radii and a dark cover block, with no offset
 * shadows anywhere. Pasting Skin B's anatomy under Skin C's :root (or the
 * reverse) is a half-migrated render, so the two blocks are generated separately
 * and check-presentation requires a template to carry exactly one of them.
 */
export function generatedBriefChassisCss(): string {
  return `/* GENERATED FILE — DO NOT EDIT (source: lib/report-chassis/components.ts; regen: bun run sync-house-skin).
 * The house COMPONENT ANATOMY for SKIN C (field brief) — creator-facing working documents read on a
 * phone. Flat surfaces, hairline rules, no offset shadows, a dark cover block. Paste verbatim after
 * the Skin C :root and the @font-face block. Do not hand-tune a value here — change
 * lib/report-chassis/components.ts and re-sync. */

${chassisComponentCss("C")}
`;
}

function main() {
  let wrote = 0;
  for (const target of VENDOR_TARGETS) {
    const dir = join(ROOT, target);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    for (const file of VENDOR_FILES) {
      const dest = join(dir, file);
      const want = vendoredContent(file);
      const have = existsSync(dest) ? readFileSync(dest, "utf8") : null;
      if (have !== want) {
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, want);
        console.log(`  wrote ${target}/${file}`);
        wrote++;
      }
    }
    // the webfaces themselves — copied as bytes, so a vendored engine can embed
    // house type with no network call and no repo-root import.
    const fontDir = join(dir, "fonts");
    if (!existsSync(fontDir)) mkdirSync(fontDir, { recursive: true });
    for (const f of VENDOR_FONTS) {
      const src = join(SRC_DIR, "fonts", f);
      if (!existsSync(src)) continue;
      const dest = join(fontDir, f);
      const want = readFileSync(src);
      const have = existsSync(dest) ? readFileSync(dest) : null;
      if (!have || !have.equals(want)) {
        writeFileSync(dest, want);
        console.log(`  wrote ${target}/fonts/${f}`);
        wrote++;
      }
    }
  }
  // the component anatomy — same vendoring contract as the skin
  for (const target of CHASSIS_TARGETS) {
    const dir = join(ROOT, target);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    for (const file of CHASSIS_FILES) {
      const dest = join(dir, file);
      const want = vendoredChassis(file);
      const have = existsSync(dest) ? readFileSync(dest, "utf8") : null;
      if (have !== want) {
        writeFileSync(dest, want);
        console.log(`  wrote ${target}/${file}`);
        wrote++;
      }
    }
  }
  for (const [path, want] of [
    [GENERATED_CSS_PATH, generatedCss()],
    [GENERATED_FONTS_PATH, generatedFontsCss()],
    [GENERATED_CHASSIS_PATH, generatedChassisCss()],
    [GENERATED_BRIEF_CHASSIS_PATH, generatedBriefChassisCss()],
  ] as const) {
    const dest = join(ROOT, path);
    if (!existsSync(dest) || readFileSync(dest, "utf8") !== want) {
      writeFileSync(dest, want);
      console.log(`  wrote ${path}`);
      wrote++;
    }
  }
  console.log(wrote === 0 ? "House skin already in sync across all engines." : `House skin synced — ${wrote} file(s) updated.`);
}

if (import.meta.main) main();
