/**
 * Fails a pull request that starts reading an environment variable .env.example does not list.
 *
 * Only lines the PR adds are checked, so variables that predate this check never fail it.
 * Test files are skipped (they set fake values), and so is a line containing "env-check: ignore".
 * Comments are dropped before matching, so documenting a variable never fails the check.
 * Usage: bun .github/scripts/check-env-vars.ts <base-sha> <head-sha>
 */
import { existsSync, readFileSync } from "node:fs";
import { extname } from "node:path";

const TEMPLATE = ".env.example";

const PATTERNS: RegExp[] = [
  // JavaScript / TypeScript (Node, Bun, Vite, Deno)
  /process\.env\.([A-Z][A-Z0-9_]*)/g,
  /process\.env\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\]/g,
  /Bun\.env\.([A-Z][A-Z0-9_]*)/g,
  /Bun\.env\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\]/g,
  /import\.meta\.env\.([A-Z][A-Z0-9_]*)/g,
  /Deno\.env\.get\(\s*['"]([A-Z][A-Z0-9_]*)['"]/g,
  // Python
  /os\.environ\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\]/g,
  /os\.environ\.get\(\s*['"]([A-Z][A-Z0-9_]*)['"]/g,
  /os\.getenv\(\s*['"]([A-Z][A-Z0-9_]*)['"]/g,
];
const CODE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts", ".py"]);

// Set by the runtime, the CI runner or the host, never by a developer's .env.
const RUNTIME = new Set(["CI", "HOME", "PATH", "PWD", "USER", "SHELL", "TMPDIR", "TZ", "LANG", "NODE_ENV", "PORT", "DEBUG"]);
const RUNTIME_PREFIXES = ["GITHUB_", "RUNNER_", "VERCEL", "NEXT_RUNTIME", "npm_", "BUN_", "DENO_", "PYTHON", "PLAYWRIGHT_"];
const TEST_FILE = /(^|\/)(tests?|__tests__)\/|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]*\.py$|_test\.py$/;

// Whole-line comments and trailing comments set off by whitespace. A "//" or "#" inside a
// string can be cut too, which only hides a read; it never invents one.
function withoutComments(code: string, python: boolean): string {
  if (python) return code.replace(/(^|\s)#.*$/, "");
  if (/^\s*(\/\/|\/\*|\*)/.test(code)) return "";
  return code.replace(/\s\/\/.*$/, "").replace(/\/\*.*?\*\//g, "");
}

function documented(): Set<string> {
  const names = new Set<string>();
  for (const line of readFileSync(TEMPLATE, "utf8").split("\n")) {
    const m = line.match(/^\s*#?\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=/);
    if (m?.[1]) names.add(m[1]);
  }
  return names;
}

function addedReads(base: string, head: string): Map<string, string[]> {
  const proc = Bun.spawnSync(["git", "diff", "--unified=0", "--no-color", `${base}...${head}`]);
  if (proc.exitCode !== 0) throw new Error(`git diff failed: ${proc.stderr.toString()}`);
  const found = new Map<string, string[]>();
  let path: string | null = null;
  for (const line of proc.stdout.toString().split("\n")) {
    if (line.startsWith("+++ ")) {
      const target = line.slice(4);
      path = target.startsWith("b/") ? target.slice(2) : null;
      continue;
    }
    if (path === null || !line.startsWith("+") || !CODE_EXTENSIONS.has(extname(path))) continue;
    if (TEST_FILE.test(path) || line.includes("env-check: ignore")) continue;
    const code = withoutComments(line.slice(1), extname(path) === ".py");
    for (const pattern of PATTERNS) {
      for (const m of code.matchAll(pattern)) {
        const name = m[1];
        if (!name || RUNTIME.has(name) || RUNTIME_PREFIXES.some((p) => name.startsWith(p))) continue;
        const files = found.get(name) ?? [];
        if (!files.includes(path)) files.push(path);
        found.set(name, files);
      }
    }
  }
  return found;
}

function main(): number {
  const [base, head] = process.argv.slice(2);
  if (!base || !head) {
    console.log("Usage: bun .github/scripts/check-env-vars.ts <base-sha> <head-sha>");
    return 2;
  }
  if (!existsSync(TEMPLATE)) {
    console.log("No .env.example in this repo; nothing to check.");
    return 0;
  }
  const known = documented();
  const missing = [...addedReads(base, head)].filter(([name]) => !known.has(name)).sort(([a], [b]) => a.localeCompare(b));
  if (missing.length === 0) {
    console.log("Every environment variable this PR reads is listed in .env.example.");
    return 0;
  }
  console.log("This PR reads environment variables that .env.example does not list:");
  for (const [name, files] of missing) {
    console.log(`  ${name}  (in ${files.join(", ")})`);
    for (const f of files) console.log(`::error file=${f}::${name} is read here but is not listed in .env.example`);
  }
  console.log("Add each one to .env.example with a placeholder value and a comment saying what needs it.");
  return 1;
}

process.exit(main());
