/**
 * check-engines.ts: one source of truth for "which skills ship an engine".
 *
 * Globs skills/<slug>/engine/package.json, so a new engine is picked up by the
 * gate, the pre-commit hook and CI without editing three hardcoded lists.
 *
 *   bun scripts/check-engines.ts                      typecheck + test every engine
 *   bun scripts/check-engines.ts --install            bun install in every engine
 *   bun scripts/check-engines.ts --install --frozen-lockfile   (CI)
 *   bun scripts/check-engines.ts --verify-installed   exit 1 if any engine lacks node_modules
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { Glob } from "bun";

const ROOT = join(import.meta.dir, "..");
const args = new Set(process.argv.slice(2));

const engines = [...new Glob("skills/*/engine/package.json").scanSync({ cwd: ROOT })]
  .map((p) => dirname(p))
  .sort();

if (engines.length === 0) {
  console.error("check-engines: no skills/*/engine/package.json found");
  process.exit(1);
}

function run(cmd: string[], cwd: string): boolean {
  const r = Bun.spawnSync(cmd, { cwd: join(ROOT, cwd), stdout: "inherit", stderr: "inherit" });
  return r.exitCode === 0;
}

if (args.has("--verify-installed")) {
  const missing = engines.filter((e) => !existsSync(join(ROOT, e, "node_modules")));
  for (const e of missing) console.error(`check-engines: ${e} has no node_modules`);
  process.exit(missing.length ? 1 : 0);
}

if (args.has("--install")) {
  const extra = args.has("--frozen-lockfile") ? ["--frozen-lockfile"] : [];
  let ok = true;
  for (const e of engines) {
    console.log(`check-engines: bun install  ${e}`);
    ok = run(["bun", "install", ...extra], e) && ok;
  }
  process.exit(ok ? 0 : 1);
}

let failed: string[] = [];
for (const e of engines) {
  console.log(`\ncheck-engines: ${e}`);
  if (!run(["bun", "run", "typecheck"], e) || !run(["bun", "test"], e)) failed.push(e);
}
if (failed.length) {
  console.error(`\ncheck-engines: FAILED in ${failed.join(", ")}`);
  process.exit(1);
}
console.log(`\ncheck-engines: ${engines.length} engines OK`);
