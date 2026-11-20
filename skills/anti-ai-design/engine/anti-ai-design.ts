#!/usr/bin/env bun
/**
 * /anti-ai-design lint. Reads one HTML file, prints the 20-indicator table (plus the house copy
 * rules) and exits 1 when anything fails. Read-only: it never edits the file it checks.
 *
 *   bun skills/anti-ai-design/engine/anti-ai-design.ts <file.html> \
 *     [--config clients/<client>/configs/anti-ai-design.json] [--json] [--out report.md]
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { counts, lint, toMarkdown, withDefaults, type Config, type HouseCanon } from "./lib/lint.ts";

function usage(msg?: string): never {
  if (msg) console.error(`anti-ai-design: ${msg}`);
  console.error("usage: bun skills/anti-ai-design/engine/anti-ai-design.ts <file.html> [--config <json>] [--json] [--out <file>]");
  process.exit(2);
}

const args = process.argv.slice(2);
let file: string | undefined;
let configPath: string | undefined;
let outPath: string | undefined;
let asJson = false;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--config") configPath = args[++i] ?? usage("--config needs a path");
  else if (a === "--out") outPath = args[++i] ?? usage("--out needs a path");
  else if (a === "--json") asJson = true;
  else if (a === "-h" || a === "--help") usage();
  else if (a?.startsWith("--")) usage(`unknown flag ${a}`);
  else if (!file) file = a;
  else usage(`unexpected argument ${a}`);
}
if (!file) usage("no HTML file given");
if (!existsSync(file)) usage(`${file} does not exist`);

let cfg: Config;
try {
  cfg = withDefaults(configPath ? JSON.parse(readFileSync(configPath, "utf8")) : {});
} catch (e) {
  usage(`cannot read config ${configPath}: ${(e as Error).message}`);
}

/** The house kit's own colours and font stacks count as chosen: the kit is the canon for reports. */
function houseCanon(): HouseCanon {
  const p = join(import.meta.dir, "..", "..", "..", "lib", "house-skin", "tokens.json");
  if (!existsSync(p)) return { hexes: [], fonts: [] };
  const tokens = JSON.parse(readFileSync(p, "utf8")) as { skins?: Record<string, Record<string, string>> };
  const hexes: string[] = [];
  const fonts: string[] = [];
  for (const skin of Object.values(tokens.skins ?? {})) {
    for (const [k, v] of Object.entries(skin)) {
      if (k.startsWith("_") || typeof v !== "string") continue;
      if (/^#[0-9a-f]{3,8}$/i.test(v)) hexes.push(v);
      else if (/font$/i.test(k)) fonts.push(...v.split(","));
    }
  }
  return { hexes, fonts };
}

const findings = lint(readFileSync(file, "utf8"), cfg, houseCanon());
const report = asJson ? JSON.stringify({ file, brand: cfg.brand, counts: counts(findings), findings }, null, 2) : toMarkdown(file, cfg, findings);
if (outPath) writeFileSync(outPath, `${report}\n`);
console.log(report);
process.exit(counts(findings).fail ? 1 : 0);
