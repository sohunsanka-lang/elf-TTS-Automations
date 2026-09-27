#!/usr/bin/env bun
/**
 * render-gap-analysis.ts — fill skills/competitor-gap-analysis/template.html.
 *
 * The gap analysis used to be hand-filled: an AI session wrote the HTML directly.
 * That is how the shipped 2026-09-03 deliverable ended up a neo-brutalist document
 * while template.html was still soft-edged Skin A — running the skill as documented
 * would have REGRESSED the report. A render step makes the deliverable reproducible:
 * same template, same chassis, same output shape, every time.
 *
 *   bun scripts/render-gap-analysis.ts <dir>              # <dir>/gap-data.json → <dir>/<slug>.html
 *   bun scripts/render-gap-analysis.ts <dir> --out x.html
 *
 * The data file is a flat { "TOKEN": "value" } map matching the {{TOKEN}}s in the
 * template. Values are inserted verbatim (several tokens carry markup), so the
 * caller is responsible for escaping anything user-supplied.
 *
 * The client accent is applied through resolveSkin() + the chassis, NOT by
 * regex-patching the :root. render-brief.ts patches --clay* with a regex that
 * silently no-ops if the token order ever changes, shipping house clay instead of
 * the client's; there is no regex here to miss.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, basename } from "node:path";
import { resolveSkin, houseRootCss, loadBrandTokens } from "../lib/house-skin/index.ts";

const ROOT = join(import.meta.dir, "..");
const TEMPLATE = join(ROOT, "skills", "competitor-gap-analysis", "template.html");

function arg(name: string): string | undefined {
  const i = Bun.argv.indexOf(`--${name}`);
  return i >= 0 ? Bun.argv[i + 1] : undefined;
}

function main(): void {
  const dir = Bun.argv[2];
  if (!dir || dir.startsWith("--")) {
    console.error("usage: bun scripts/render-gap-analysis.ts <deliverable-dir> [--data f.json] [--out f.html] [--kit brand-tokens.json]");
    process.exit(2);
  }

  const dataPath = arg("data") ?? join(dir, "gap-data.json");
  if (!existsSync(dataPath)) {
    console.error(`no data file at ${dataPath} — expected a flat { "TOKEN": "value" } map.`);
    process.exit(1);
  }
  const data = JSON.parse(readFileSync(dataPath, "utf8")) as Record<string, unknown>;

  let out = readFileSync(TEMPLATE, "utf8");

  // The client accent rides the same path every engine uses: resolve the skin from
  // the kit, then emit the canonical :root over the template's pasted house block.
  const kitPath = arg("kit") ?? join(dir, "..", "configs", "brand-tokens.json");
  const skin = resolveSkin(loadBrandTokens(kitPath));
  const rootRe = /:root\{--paper:[^}]*\}/;
  if (!rootRe.test(out)) {
    console.error("template has no canonical :root block — re-paste reference/house-skin.css.");
    process.exit(1);
  }
  out = out.replace(rootRe, houseRootCss(skin));

  for (const [k, v] of Object.entries(data)) {
    out = out.replaceAll(`{{${k}}}`, String(v));
  }

  // Completeness gate: an unfilled {{TOKEN}} ships a literal placeholder to a
  // client. Fail loudly rather than writing a half-filled report.
  const missing = [...new Set([...out.matchAll(/\{\{([A-Z_0-9]+)\}\}/g)].map((m) => m[1]!))];
  if (missing.length) {
    console.error(`unfilled placeholders (${missing.length}): ${missing.join(", ")}`);
    process.exit(1);
  }

  const outPath = arg("out") ?? join(dir, `${basename(dir)}.html`);
  writeFileSync(outPath, out);
  console.log(`✓ ${data.BRAND ?? "gap analysis"} — wrote ${outPath}`);
  console.log(`  accent ${skin.clay} / ${skin.clayDeep} · ${Object.keys(data).length} tokens filled`);
}

if (import.meta.main) main();
