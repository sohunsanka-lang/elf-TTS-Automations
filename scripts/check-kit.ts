#!/usr/bin/env bun
/**
 * check-kit.ts: every vendored copy of clankers-report-kit (the root
 * lib/report-kit and any engine's own lib/report-kit, e.g. the weekly deck's)
 * must never be edited here. Each MANIFEST.json carries a hash per file from
 * the sync; this recomputes them and fails on any difference, so a "quick fix"
 * to a component in one client repo cannot quietly fork the house look.
 *
 * To change the kit: change it upstream, then from the kit repo run
 *   bun run sync-to <this repo, or the engine folder that vendors it>
 * and commit the new copy with its MANIFEST.json.
 *
 *   bun scripts/check-kit.ts   # also runs in `bun run check`
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dir, "..");
const RED = "\x1b[31m", GREEN = "\x1b[32m", RESET = "\x1b[0m";

// the root copy, plus every engine that vendors its own (skills/<skill>/engine/lib/report-kit)
const copies = [join(ROOT, "lib", "report-kit")];
for (const s of readdirSync(join(ROOT, "skills"))) {
  const d = join(ROOT, "skills", s, "engine", "lib", "report-kit");
  if (existsSync(d)) copies.push(d);
}

let failed = false;
for (const DIR of copies) {
  const name = relative(ROOT, DIR);
  const manifestPath = join(DIR, "MANIFEST.json");
  if (!existsSync(manifestPath)) {
    console.error(`${RED}${name}/MANIFEST.json is missing: the kit was never synced into this folder.${RESET}`);
    failed = true;
    continue;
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
    console.error(`${RED}${name} has drifted from clankers-report-kit @ ${manifest.commit}:\n  ${drift.join("\n  ")}\nRevert the edit, or make it upstream and re-sync.${RESET}`);
    failed = true;
    continue;
  }
  console.log(`${GREEN}kit: ${name} matches clankers-report-kit @ ${manifest.commit} (synced ${manifest.synced}, ${Object.keys(manifest.files).length} files).${RESET}`);
}
if (failed) process.exit(1);
