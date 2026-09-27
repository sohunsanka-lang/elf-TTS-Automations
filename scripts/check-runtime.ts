#!/usr/bin/env bun
/**
 * check-runtime.ts — this repo runs on Bun + TypeScript. Nothing else.
 *
 * Everything here is already Bun/TS with zero runtime deps, but that was a habit
 * rather than a rule, and an unenforced rule drifts. The repo has the receipt:
 * colour was enforced and type was not, so a scorecard shipped in Georgia while
 * `bun run check` stayed green (CLAUDE.md, "Presentation is part of the skill").
 * A documented-only runtime rule would go the same way.
 *
 * WHAT IS BANNED: Python authored in this repo — .py files, dependency manifests,
 * and instructions telling an operator to run python/pip.
 *
 * WHAT IS NOT: third-party binaries that happen to be written in Python.
 * `yt-dlp` is a documented hard dependency of /creative-brief and `pdftoppm`
 * verifies PDF exports. The rule governs the code we write, not the tools we
 * shell out to — banning those would contradict a shipped skill.
 *
 * ALSO EXEMPT: reference/<vendor>/. Those files are re-copied wholesale from the
 * upstream library and must never be hand-edited (CLAUDE.md, "Source of truth &
 * keeping in sync"). Two carry Python references that belong to the vendor's own
 * docs; scrubbing them locally would manufacture sync drift.
 *
 *   bun run check-runtime   # also runs in `bun run check`
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const RED = "\x1b[31m", GREEN = "\x1b[32m", DIM = "\x1b[2m", RESET = "\x1b[0m";

/** Files that mean "a Python project lives here". */
const BANNED_FILES = [
  /(^|\/)[^/]+\.py$/,
  /(^|\/)requirements(-\w+)?\.txt$/,
  /(^|\/)pyproject\.toml$/,
  /(^|\/)Pipfile(\.lock)?$/,
  /(^|\/)setup\.py$/,
  /(^|\/)environment\.ya?ml$/,
];

/** An instruction to run Python. Word-bounded so "pipeline" never matches. */
const INVOCATION = /(?:^|[\s|(`"'$])(?:python3?|pip3?)\s+(?:-\S+\s+)*\S/;

/** Paths the rule does not reach, each with a reason. */
const EXEMPT: [RegExp, string][] = [
  [/^reference\/[^/]+\//, "vendor docs — re-copied from the library, never hand-edited"],
  [/^scripts\/check-runtime\.ts$/, "this file names the banned patterns in order to ban them"],
  [/^skills\/[^/]+\/tests\/golden\//, "committed render output, not source"],
];

/** Tools we may invoke that happen to be written in Python. Not a licence for .py source. */
const ALLOWED_BINARIES = ["yt-dlp", "pdftoppm"];

const SCAN_EXT = [".ts", ".tsx", ".js", ".mjs", ".md", ".json", ".sh", ".yml", ".yaml"];

function tracked(): string[] {
  const p = Bun.spawnSync(["git", "ls-files"], { cwd: ROOT, stdout: "pipe" });
  return new TextDecoder().decode(p.stdout).split("\n").filter(Boolean);
}

function isExempt(rel: string): boolean {
  return EXEMPT.some(([re]) => re.test(rel));
}

const errors: string[] = [];
let scanned = 0;

for (const rel of tracked()) {
  if (isExempt(rel)) continue;

  if (BANNED_FILES.some((re) => re.test(rel))) {
    errors.push(`${rel} is a Python file.\n     ${DIM}This repo is Bun + TypeScript. Port it to a .ts script run with bun.${RESET}`);
    continue;
  }

  if (!SCAN_EXT.some((e) => rel.endsWith(e))) continue;
  let src: string;
  try {
    src = readFileSync(join(ROOT, rel), "utf8");
  } catch {
    continue;
  }
  scanned++;

  src.split("\n").forEach((line, i) => {
    if (!INVOCATION.test(line)) return;
    if (ALLOWED_BINARIES.some((b) => line.includes(b))) return;
    errors.push(
      `${rel}:${i + 1} invokes Python.\n       ${line.trim().slice(0, 120)}\n     ` +
        `${DIM}Use bun or a JS tool instead (jq for JSON, bun -e for one-liners).${RESET}`,
    );
  });
}

console.log(`\nRuntime — Bun + TypeScript only`);
console.log(`${DIM}${scanned} tracked text file(s) scanned · exempt: vendor reference docs, ${ALLOWED_BINARIES.join(" / ")} binaries${RESET}\n`);

if (errors.length === 0) {
  console.log(`${GREEN}OK${RESET} — no Python sources, manifests, or invocations in repo-authored code.`);
  process.exit(0);
}
for (const e of errors) console.log(`${RED}✗${RESET} ${e}`);
console.log(`\n${RED}${errors.length} runtime error(s).${RESET} See README.md "Conventions".`);
process.exit(1);
