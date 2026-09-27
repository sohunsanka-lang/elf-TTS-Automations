#!/usr/bin/env bun
/**
 * check-kit.ts: lib/report-kit is a vendored copy of clankers-report-kit and
 * must never be edited here. MANIFEST.json carries a hash per file from the
 * sync; this recomputes them and fails on any difference, so a "quick fix" to
 * a component in one client repo cannot quietly fork the house look.
 *
 * To change the kit: change it upstream, then from the kit repo run
 *   bun run sync-to <this repo>
 * and commit the new copy with its MANIFEST.json.
 *
 *   bun scripts/check-kit.ts   # also runs in `bun run check`
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const DIR = join(ROOT, "lib", "report-kit");
const RED = "\x1b[31m", GREEN = "\x1b[32m", RESET = "\x1b[0m";

const manifestPath = join(DIR, "MANIFEST.json");
if (!existsSync(manifestPath)) {
  console.error(`${RED}lib/report-kit/MANIFEST.json is missing: the kit was never synced into this repo.${RESET}`);
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { commit: string; synced: string; files: Record<string, string> };
const drift: string[] = [];
for (const [rel, hash] of Object.entries(manifest.files)) {
  const p = join(DIR, rel);
  if (!existsSync(p)) {
    drift.push(`${rel}: missing`);
    continue;
  }
  const have = new Bun.CryptoHasher("sha256").update(readFileSync(p)).digest("hex").slice(0, 16);
  if (have !== hash) drift.push(`${rel}: edited locally`);
}
if (drift.length) {
  console.error(`${RED}lib/report-kit has drifted from clankers-report-kit @ ${manifest.commit}:\n  ${drift.join("\n  ")}\nRevert the edit, or make it upstream and re-sync.${RESET}`);
  process.exit(1);
}
console.log(`${GREEN}kit: lib/report-kit matches clankers-report-kit @ ${manifest.commit} (synced ${manifest.synced}, ${Object.keys(manifest.files).length} files).${RESET}`);
