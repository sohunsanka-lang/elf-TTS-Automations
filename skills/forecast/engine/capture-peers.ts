#!/usr/bin/env bun
/**
 * capture-peers.ts: marketplace brand exports → the committed peer capture for /forecast.
 *
 *   bun capture-peers.ts --dir <folder of <from>_<to>.csv> --self-brand-id <TikTok shop code> \
 *     --category "<category>" --out clients/<client>/configs/forecast-peers.json [--band 2] [--min-videos 100]
 *
 * Each CSV is one `search_marketplace_brands {category, sort: "gmv", date_from, date_to, as_csv: true,
 * limit: 2000}` export saved verbatim. Exit codes: 0 ok · 1 bad input (this shop absent, drift) · 2 usage.
 * Reads local files and writes one JSON file; no network.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildCapture, readExport, serializeCapture } from "./lib/forecast/peers.ts";

const argv = Bun.argv.slice(2);
const opt = (n: string) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const dir = opt("dir");
const selfBrandId = opt("self-brand-id");
const category = opt("category");
const out = opt("out");
if (!dir || !selfBrandId || !category || !out) {
  console.error("usage: capture-peers.ts --dir <folder> --self-brand-id <id> --category <name> --out <file> [--band 2] [--min-videos 100]");
  process.exit(2);
}
const files = readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.csv$/.test(f)).sort();
if (!files.length) {
  console.error(`no <from>_<to>.csv exports in ${dir}; see skills/forecast/SKILL.md, step 2.`);
  process.exit(1);
}
try {
  const inputs = files.map((f) => {
    const [from, to] = f.replace(/\.csv$/, "").split("_") as [string, string];
    return { window: { key: `${from}_${to}`, from, to }, rows: readExport(readFileSync(join(dir, f), "utf8"), f) };
  });
  const capture = buildCapture(inputs, { selfBrandId, category, band: Number(opt("band") ?? 2), minVideos: Number(opt("min-videos") ?? 100), capturedAt: new Date().toISOString().slice(0, 10) });
  writeFileSync(out, serializeCapture({ _comment: "Peer capture for /forecast, built by capture-peers.ts from marketplace brand exports. Brands kept: within `band`x of this shop's GMV in at least one window. `floors` is the lowest GMV in each export, so a brand absent from a window sold less than that or fell outside the category. gmv/videos are arrays aligned to `windows`; null = absent.", ...capture } as never));
  for (const w of capture.windows) console.error(`  ${w.key}: floor $${capture.floors[w.key]}`);
  console.error(`wrote ${out}: ${capture.brands.length} brands across ${capture.windows.length} windows (band ${capture.band}x)`);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
