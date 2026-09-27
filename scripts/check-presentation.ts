#!/usr/bin/env bun
/**
 * check-presentation.ts — the presentation canon, enforced.
 *
 * CLAUDE.md says a render that follows the data logic but not the house format
 * is the same class of bug as a formula mismatch. This file enforces the look in
 * renderer SOURCE; `check-golden.ts` catches drift in the rendered OUTPUT. Both run
 * in `bun run check`.
 *
 * Three assertions:
 *   1. VENDOR SYNC — every vendored lib/house-skin copy matches the canonical
 *      one byte for byte, so there is exactly one place to change a token.
 *   2. RESOLVED PALETTE — every registered renderer builds its :root from
 *      houseRootCss(resolveSkin(...)) rather than hand-writing variables.
 *   3. NO OFF-CANON HEX — renderer source carries no hardcoded colour outside
 *      the canon. This is what stops a "just this once" hex becoming the next
 *      near-house palette nobody notices for three weeks.
 *   4. NO OFF-CANON TYPE — renderer source names no font family outside the
 *      canon, and never LINKS one. Colour was enforced first and type was not,
 *      so two renderers shipped in Georgia and Archivo while their CSS looked
 *      correct (found 2026-09-03). A linked Google face also falls back
 *      silently the moment the file is opened offline, which is how every
 *      deliverable here is actually opened — so linking is an error, not a
 *      style preference. Embed via houseFontFace() / reference/house-fonts.css.
 *
 * A renderer that legitimately needs a colour the canon lacks should add it to
 * lib/house-skin/tokens.json (one line, everyone gets it), not inline it.
 */
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { VENDOR_TARGETS, VENDOR_FILES, VENDOR_FONTS, CHASSIS_TARGETS, CHASSIS_FILES, vendoredContent, vendoredChassis, generatedCss, generatedFontsCss, generatedChassisCss, generatedBriefChassisCss, GENERATED_CSS_PATH, GENERATED_FONTS_PATH, GENERATED_CHASSIS_PATH, GENERATED_BRIEF_CHASSIS_PATH } from "./sync-house-skin.ts";
import { resolveSkin, houseRootCss, SKIN_NAMES, DEFAULT_SKIN, HOUSE_TOKENS } from "../lib/house-skin/index.ts";
import { chassisComponentCss } from "../lib/report-chassis/index.ts";

const ROOT = join(import.meta.dir, "..");
const RED = "\x1b[31m", GREEN = "\x1b[32m", YELLOW = "\x1b[33m", DIM = "\x1b[2m", RESET = "\x1b[0m";

/**
 * Renderers NOT yet on the shared component chassis.
 *
 * This is a debt list, not a category. Every entry is a renderer still hand-rolling
 * its own borders and shadows, i.e. one that can drift from the others without this
 * check noticing. Empty is the goal — do not add to it to make a build pass.
 *
 * Currently EMPTY: creative-brief was the last entry and came onto the chassis on
 * 2026-09-04 when its layout was rebuilt. Every client-facing renderer now gets its
 * anatomy from lib/report-chassis.
 */
const CHASSIS_EXEMPT = new Set<string>([]);

/**
 * Renderers that emit MARKUP but not the <style> head.
 *
 * A deck splits in two: one file builds the document and emits chassisCss(), the
 * other writes the slides. The slide file still decides colours and type inline,
 * so it gets the off-canon colour and font scans — that is the whole point of
 * listing it. It cannot satisfy the "did you call houseRootCss()" family, because
 * emitting the style head is deliberately not its job.
 *
 * This is not an escape hatch for a renderer that hand-writes its own :root. A
 * file belongs here only when a SIBLING in RENDERERS emits the head for it.
 */
const MARKUP_ONLY = new Set<string>([
  "skills/biweekly-client-deck/engine/lib/slides.ts",
]);

/** Every file that emits client-facing CSS. Add a renderer here when you add one. */
const RENDERERS = [
  "skills/biweekly-client-deck/engine/lib/render.ts",
  "skills/biweekly-client-deck/engine/lib/slides.ts",
  "skills/gmv-max-weekly-audit/engine/gmv-max-weekly-audit.ts",
  "skills/affiliate-health-score/engine/lib/scorecard.ts",
  "skills/weekly-client-report/engine/lib/render.ts",
  "skills/dark-horse-outreach/engine/lib/render.ts",
  "skills/competitor-gap-analysis/template.html",
  "skills/creative-brief/template.html",
];

/** Colours allowed to appear literally: the canon itself plus pure black/white. */
function allowedHexes(): Set<string> {
  const out = new Set<string>(["#FFFFFF", "#000000", "#FFF", "#000"]);
  for (const skin of SKIN_NAMES) {
    const s = resolveSkin(null, skin);
    for (const v of Object.values(s)) if (typeof v === "string" && v.startsWith("#")) out.add(v.toUpperCase());
  }
  // the derived neutral band, per skin
  for (const skin of SKIN_NAMES) out.add(resolveSkin(null, skin).surfaceAlt.toUpperCase());
  return out;
}

const errors: string[] = [];
const warnings: string[] = [];

// --- 1. vendor sync ---------------------------------------------------------
for (const target of VENDOR_TARGETS) {
  for (const file of VENDOR_FILES) {
    const p = join(ROOT, target, file);
    if (!existsSync(p)) {
      errors.push(`${target}/${file} is missing — run: bun run sync-house-skin`);
      continue;
    }
    if (readFileSync(p, "utf8") !== vendoredContent(file)) {
      errors.push(`${target}/${file} has DRIFTED from lib/house-skin/${file} — run: bun run sync-house-skin`);
    }
  }
  // the webfaces themselves. sync writes these; nothing used to read them back,
  // so a stale or truncated .woff2 passed the build and shipped in the fallback.
  for (const f of VENDOR_FONTS) {
    const p = join(ROOT, target, "fonts", f);
    const canon = join(ROOT, "lib", "house-skin", "fonts", f);
    if (!existsSync(canon)) continue;
    if (!existsSync(p)) { errors.push(`${target}/fonts/${f} is missing — run: bun run sync-house-skin`); continue; }
    if (!readFileSync(p).equals(readFileSync(canon))) {
      errors.push(`${target}/fonts/${f} has DRIFTED from lib/house-skin/fonts/${f} — run: bun run sync-house-skin`);
    }
  }
}

// --- 1a. the component anatomy, vendored the same way -----------------------
for (const target of CHASSIS_TARGETS) {
  for (const file of CHASSIS_FILES) {
    const p = join(ROOT, target, file);
    if (!existsSync(p)) {
      errors.push(`${target}/${file} is missing — run: bun run sync-house-skin`);
      continue;
    }
    if (readFileSync(p, "utf8") !== vendoredChassis(file)) {
      errors.push(`${target}/${file} has DRIFTED from lib/report-chassis/${file} — run: bun run sync-house-skin`);
    }
  }
}

// --- 1b. the hand-render paste sources ---------------------------------------
for (const [path, want] of [
  [GENERATED_CSS_PATH, generatedCss()],
  [GENERATED_FONTS_PATH, generatedFontsCss()],
  [GENERATED_CHASSIS_PATH, generatedChassisCss()],
] as const) {
  const p = join(ROOT, path);
  if (!existsSync(p)) errors.push(`${path} is missing — run: bun run sync-house-skin`);
  else if (readFileSync(p, "utf8") !== want) errors.push(`${path} has DRIFTED from the canon — run: bun run sync-house-skin`);
}

// --- 2 & 3. per-renderer ----------------------------------------------------
const ALLOWED = allowedHexes();
const HEX_RE = /#[0-9a-fA-F]{6}\b/g;

/** Font-family values a renderer may name literally: the canon's own stacks. */
function allowedFonts(): Set<string> {
  const out = new Set<string>();
  for (const skin of SKIN_NAMES) {
    const s = resolveSkin(null, skin);
    for (const v of [s.headingFont, s.bodyFont, s.monoFont]) out.add(v.replace(/\s+/g, "").toLowerCase());
  }
  // the CSS variables houseRootCss() emits — the preferred way to reference type
  for (const v of ["var(--font-heading)", "var(--font-body)", "var(--font-mono)"]) out.add(v);
  // template-literal interpolations of the canon
  for (const v of ["${s.headingFont}", "${s.bodyFont}", "${s.monoFont}",
                   "${skin.headingFont}", "${skin.bodyFont}", "${skin.monoFont}"]) out.add(v);
  return out;
}
const ALLOWED_FONTS = allowedFonts();
// Allows a ${...} interpolation to count as ONE unit, so an engine's
// `font-family:${skin.headingFont}` is not truncated at the closing brace.
const FONT_RE = /font-family:\s*((?:\$\{[^}]*\}|'[^']*'|"[^"]*"|[^;}`\n])+)/g;
/** A linked webface — silently falls back offline, so it is never acceptable. */
const FONT_LINK_RE = /fonts\.googleapis\.com|fonts\.gstatic\.com|@import\s+url\(/;

for (const rel of RENDERERS) {
  const p = join(ROOT, rel);
  if (!existsSync(p)) { errors.push(`renderer not found: ${rel}`); continue; }
  const src = readFileSync(p, "utf8");

  // 2 — is the :root resolved through the canon?
  // chassisCss() emits houseFontFace + houseRootCss + houseFontCss + the component
  // anatomy in one call, so a renderer that calls it satisfies all three at once.
  const isHtml = rel.endsWith(".html");
  // A markup-only file is exempt from the style-head calls, never from the scans.
  const viaChassis = /chassisCss\s*\(/.test(src) || MARKUP_ONLY.has(rel);
  if (!isHtml && !viaChassis && !/houseRootCss\s*\(/.test(src)) {
    errors.push(`${rel} does not call houseRootCss() — its :root is hand-written, so it can drift.`);
  }
  if (isHtml && !/--paper:/.test(src)) {
    errors.push(`${rel} does not use the house token names (--paper …) in its :root.`);
  }

  // 3 — hardcoded off-canon colours
  const offCanon = new Map<string, number>();
  for (const m of src.matchAll(HEX_RE)) {
    const hex = m[0].toUpperCase();
    if (!ALLOWED.has(hex)) offCanon.set(hex, (offCanon.get(hex) ?? 0) + 1);
  }
  if (offCanon.size > 0) {
    const list = [...offCanon.entries()].map(([h, n]) => `${h}${n > 1 ? `×${n}` : ""}`).join(" ");
    errors.push(`${rel} hardcodes ${offCanon.size} off-canon colour(s): ${list}\n     ${DIM}Fix: use a token from lib/house-skin/tokens.json, or add one there if the canon genuinely lacks it.${RESET}`);
  }

  // 4 — off-canon TYPE, and linked (rather than embedded) webfaces.
  // An @font-face body DECLARES a family ("this payload is Playfair Display");
  // it does not reference a stack, so it is not a place a wrong stack can hide.
  // Scan with those blocks removed or every embedded face reads as a violation.
  const srcNoFaces = src.replace(/@font-face\s*\{[^}]*\}/g, "");
  const offFont = new Set<string>();
  for (const m of srcNoFaces.matchAll(FONT_RE)) {
    const raw = m[1]!.trim();
    if (!raw) continue;
    const norm = raw.replace(/\s+/g, "").toLowerCase();
    if (ALLOWED_FONTS.has(norm) || ALLOWED_FONTS.has(raw)) continue;
    offFont.add(raw.slice(0, 60));
  }
  if (offFont.size > 0) {
    errors.push(`${rel} names ${offFont.size} off-canon font stack(s): ${[...offFont].join(" · ")}\n     ${DIM}Fix: var(--font-heading|body|mono), or \${skin.headingFont} in an engine. Canon: lib/house-skin/tokens.json.${RESET}`);
  }
  if (FONT_LINK_RE.test(src)) {
    errors.push(`${rel} LINKS a webfont (Google Fonts / @import).\n     ${DIM}Fix: embed it — houseFontFace() in an engine, or paste ${GENERATED_FONTS_PATH} into a template. A linked face falls back silently when the deliverable is opened offline.${RESET}`);
  }
  if (!isHtml && !viaChassis && !/houseFontCss\s*\(/.test(src)) {
    errors.push(`${rel} does not call houseFontCss() — its type is hand-written, so it can drift.`);
  }
  // Naming the house stack is not enough: without the @font-face the deliverable
  // renders in the FALLBACK (Georgia/Helvetica) while its CSS reads correct.
  // This exact hole shipped a Creative Fatigue Audit in Georgia on 2026-09-03.
  if (!isHtml && !viaChassis && !/houseFontFace\s*\(/.test(src)) {
    errors.push(`${rel} names the house type but never EMBEDS it — no houseFontFace() call.\n     ${DIM}Fix: emit houseFontFace() alongside houseRootCss(). Naming 'Playfair Display' without the @font-face renders the deliverable in Georgia.${RESET}`);
  }
  if (isHtml && !/@font-face/.test(src)) {
    errors.push(`${rel} names the house type but carries no @font-face block.\n     ${DIM}Fix: paste ${GENERATED_FONTS_PATH} into the <style>.${RESET}`);
  }

  // 5 — the component ANATOMY. Colour and type were enforced long before shape,
  // which is how two renderers shipped Skin B palettes on Skin A borders while
  // this check stayed green. A renderer must get its borders/shadows/headings
  // from the chassis, not hand-roll them.
  if (!isHtml && !viaChassis && !CHASSIS_EXEMPT.has(rel)) {
    errors.push(`${rel} does not call chassisCss() — its component anatomy is hand-written, so it can drift.\n     ${DIM}Fix: emit \${chassisCss(skin)} as the <style> head. Canon: lib/report-chassis/components.ts.${RESET}`);
  }
  // A template carries exactly ONE anatomy, verbatim: Skin B's (reports) or
  // Skin C's (the field brief). A skin is a palette AND a shape — pairing one
  // skin's :root with another's components is the half-migrated render this
  // check exists to catch.
  if (isHtml && !CHASSIS_EXEMPT.has(rel)) {
    const carries = src.includes(chassisComponentCss("B"))
      ? "B"
      : src.includes(chassisComponentCss("C"))
        ? "C"
        : null;
    if (!carries) {
      errors.push(`${rel} does not carry a house component anatomy VERBATIM.\n     ${DIM}Fix: paste ${GENERATED_CHASSIS_PATH} (Skin B, reports) or ${GENERATED_BRIEF_CHASSIS_PATH} (Skin C, the field brief) into the <style>, unedited. Canon: lib/report-chassis/components.ts.${RESET}`);
    } else {
      // ...and the :root it pastes must belong to the SAME skin.
      const wantRoot = houseRootCss(resolveSkin(null, carries));
      const rootRe = /:root\{--paper:[^}]*\}/;
      const got = rootRe.exec(src)?.[0] ?? "";
      const wantPaper = /--paper:(#[0-9A-Fa-f]{6})/.exec(wantRoot)?.[1]?.toUpperCase();
      const gotPaper = /--paper:(#[0-9A-Fa-f]{6})/.exec(got)?.[1]?.toUpperCase();
      if (wantPaper && gotPaper && wantPaper !== gotPaper) {
        errors.push(`${rel} pastes Skin ${carries}'s anatomy under a different skin's :root (--paper ${gotPaper}, expected ${wantPaper}).\n     ${DIM}Fix: paste the :root and the anatomy from the SAME skin. A palette and a shape are one system.${RESET}`);
      }
    }
  }
}

// --- report -----------------------------------------------------------------
console.log(`\nPresentation canon — ${RENDERERS.length} renderer(s), ${VENDOR_TARGETS.length} vendored copies`);
console.log(`${DIM}Canon: lib/house-skin/tokens.json · prose: reference/design-system.md${RESET}\n`);

for (const w of warnings) console.log(`${YELLOW}!${RESET} ${w}`);
if (errors.length === 0) {
  console.log(`${GREEN}OK${RESET} — every renderer resolves through the house skin; no off-canon colours or fonts; no linked webfaces; vendored copies in sync.`);
  const d = resolveSkin(null);
  console.log(`${DIM}   Default skin ${DEFAULT_SKIN}: paper ${d.paper} · ink ${d.ink} · clay ${d.clay} · line ${d.line}${RESET}`);
  console.log(`${DIM}   Type: ${d.headingFont.split(",")[0]} / ${d.bodyFont.split(",")[0]} — embedded, not linked${RESET}`);
  process.exit(0);
}
for (const e of errors) console.log(`${RED}✗${RESET} ${e}`);
console.log(`\n${RED}${errors.length} presentation error(s).${RESET} The canon is a rule, not a suggestion — see CLAUDE.md "Presentation is part of the skill".`);
process.exit(1);
