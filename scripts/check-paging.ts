#!/usr/bin/env bun
/**
 * check-paging.ts: keep deep paging and whole-history sweeps out of the engines.
 *
 *   bun scripts/check-paging.ts            list findings, exit 1 on a new one
 *   bun scripts/check-paging.ts --report   print every finding, including accepted ones
 *   bun scripts/check-paging.ts --write    rewrite the accepted list from what is there now
 *
 * It reads source only and calls no API. The rules it checks are in reference/data-sync.md.
 *
 * Findings, per source file anywhere in the repo (.ts .tsx .js .mjs .cjs .py; tests, node_modules and
 * archive folders skipped):
 *   own-pager   a request for a numbered page (page_number, page_offset, or page beside page_size)
 *               that is not bounded: not written inside a walkSlices or readRanked call, and not
 *               guarded by withinSlice on that line or the two above. It may page deep. One per
 *               request, so a bounded read in a file does not excuse another loop in the same file.
 *               A request bounded another way (counted first, or one fixed page) carries
 *               `// paging-ok: <why>` on its line or the line above.
 *   db-offset   the file reads a database with `offset=`. A table with a unique key is read by keyset.
 *   sweep       the file re-reads everything since a start date on every run (refreshMonths set from
 *               the whole tracked span) and the skill's SKILL.md has no "Refresh policy: ... every run"
 *               line stating that choice.
 *   stale-copy  a copy of paging.ts differs from skills/weekly-exec-report/engine/lib/cruva/paging.ts.
 *
 * scripts/paging-accepted.json is known debt: how many findings of each kind a file may carry. Those
 * are reported, not failed. One more than that fails the check, so new code cannot add to the debt,
 * even in a file that already has some. Fewer than that also fails, so the list shrinks as files are
 * fixed and never hides a regression.
 *
 * Not caught: a page number built in another file and passed in under a different name, a literal
 * offset=N in a database query, and a sweep whose month count is first put in a variable.
 */
import { existsSync, lstatSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { SLICE_ROWS } from "../skills/weekly-exec-report/engine/lib/cruva/paging.ts";

export type Kind = "own-pager" | "db-offset" | "sweep" | "stale-copy";
export interface Finding { file: string; kind: Kind; line: number; text: string }

const CANON = "skills/weekly-exec-report/engine/lib/cruva/paging.ts";
const SKIP_DIRS = new Set(["node_modules", "tests", "__tests__", "fixtures", "dist", "build", ".git", ".github", ".claude", ".next", ".vercel", "goldens", "reference", "data", "deliverables", "archive"]);
const SOURCE = /\.(ts|tsx|js|mjs|cjs|py)$/;
const NOT_SOURCE = /(\.(test|spec|d)\.[a-z]+|^test_.*\.py|_test\.py)$/;

/** Every source file in the repo, whatever folder it sits in: a page loop in scripts/ or src/ runs the same as one in skills/. */
function sources(root: string, dir = "", out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir)).sort()) {
    const rel = join(dir, name);
    const st = lstatSync(join(root, rel));
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) { if (!SKIP_DIRS.has(name)) sources(root, rel, out); }
    else if (SOURCE.test(name) && !NOT_SOURCE.test(name)) out.push(rel);
  }
  return out;
}

/** The line a SKILL.md carries when re-reading everything each run is that skill's chosen policy. */
export const DECLARED = /^\s*[-*]?\s*\*{0,2}Refresh policy\b[^\n]*\bevery run\b/im;

const isComment = (line: string) => /^\s*(\/\/|\*|\/\*|#)/.test(line);

/** Findings for one file's text. Pure, so the tests feed it strings. */
export function scan(file: string, text: string, skillDoc = ""): Finding[] {
  const out: Finding[] = [];
  if (file.endsWith("/paging.ts")) return out;
  const lines = text.split("\n");
  const each = (re: RegExp) => lines.flatMap((l, i) => (!isComment(l) && re.test(l) ? [i] : []));
  const push = (kind: Kind, i: number) => out.push({ file, kind, line: i + 1, text: lines[i]!.trim().slice(0, 140) });

  // A literal page (page_number: 1) is one request, and `page_number: number` is a type, so neither pages.
  // `page` beside `page_size` is the same request under the endpoint's other spelling ({ page, page_size }).
  // Python and JSON spell the key quoted or with `=`.
  const LITERAL = "(?!\\s*(\\d+\\s*[,})]|number\\b))";
  const numbered = new RegExp(`["']?\\b(page_number|page_offset)["']?\\s*[:=]${LITERAL}`);
  const short = new RegExp(`[{,]\\s*["']?page["']?\\s*(,|\\}|[:=]${LITERAL})`);
  // A literal that is itself deep: page_offset past a slice, or a page number no bounded read reaches.
  // A literal that is itself deep: the rows it skips, worked out from the page size beside it when that is a
  // number too (page_size: 1000, page_number: 3 skips 2,000), else a page number no bounded read reaches.
  const num = (x: string) => Number(x.replace(/_/g, ""));
  const deepLiteral = (l: string, i: number) => {
    const m = /\b(page_number|page_offset)["']?\s*[:=]\s*(\d[\d_]*)/.exec(l) ?? /[{,]\s*["']?(page)["']?\s*[:=]\s*(\d[\d_]*)/.exec(l);
    if (!m) return false;
    if (m[1] === "page_offset") return num(m[2]!) > SLICE_ROWS;
    const sizeRe = /\bpage_size["']?\s*[:=]\s*(\d[\d_]*)/;
    const size = sizeRe.exec(l) ?? lines.slice(Math.max(0, i - 4), i + 5).map((x) => sizeRe.exec(x)).find(Boolean);
    return size ? (num(m[2]!) - 1) * num(size[1]!) > SLICE_ROWS : num(m[2]!) > 11;
  };
  // A body written one key a line: `page` on its own line with `page_size` within four lines of it.
  const alone = new RegExp(`^\\s*["']?page["']?\\s*(,?\\s*$|[:=]${LITERAL})`);
  const near = (i: number) => lines.slice(Math.max(0, i - 4), i + 5).some((l) => /\bpage_size\b/.test(l));
  const pagers = lines.flatMap((l, i) => (!isComment(l) && (numbered.test(l) || deepLiteral(l, i) || (/\bpage_size\b/.test(l) && short.test(l)) || (alone.test(l) && near(i))) ? [i] : []));
  // A numbered request is bounded when it is written inside a walkSlices or readRanked call (the reader
  // counts first and cuts the range), or when withinSlice guards it on the same line or the two lines
  // above (it throws before a request that would skip more than a slice). Checked per request, not per
  // file: a guard in one function says nothing about a loop in another.
  const spans: Array<[number, number]> = [];
  // Comments, whole-line and trailing, are blanked first (same length, so positions hold): a reader named in a comment opens no span.
  const code = lines.map((l) => (isComment(l) ? " ".repeat(l.length) : l.replace(/(^|\s)\/\/.*$/, (c) => " ".repeat(c.length)))).join("\n");
  for (const m of code.matchAll(/\b(walkSlices|readRanked)\s*(<[^(]*>)?\(/g)) {
    let i = m.index! + m[0].length;
    for (let depth = 1; i < code.length && depth > 0; i++) { const c = code[i]; if (c === "(") depth++; else if (c === ")") depth--; }
    spans.push([m.index!, i]);
  }
  const starts: number[] = []; { let pos = 0; for (const l of lines) { starts.push(pos); pos += l.length + 1; } }
  // Every paged request on the line is placed on its own: a reader's callback does not cover a second request beside it.
  const ats = (i: number) => {
    const hits = [...lines[i]!.matchAll(/\b(page_number|page_offset)\b|[{,]\s*["']?page\b(?=["']?\s*[,}:=])/g)].map((m) => starts[i]! + m.index!);
    return hits.length ? hits : [starts[i]! + Math.max(0, lines[i]!.search(/\bpage\b/))];
  };
  // The guard has to be a statement that always runs: on its own line, not a comment, not the body of an if or else.
  // A guard that is given a plain number checks nothing about the request under it, so it does not count.
  const prevCode = (k: number) => { let j = k - 1; while (j >= 0 && (isComment(lines[j]!) || !lines[j]!.trim())) j--; return j; };
  const isGuard = (k: number) => {
    if (k < 0 || isComment(lines[k]!) || !/^\s*(await\s+)?withinSlice\s*\(\s*(?![\d)])/.test(lines[k]!)) return false;
    const j = prevCode(k);
    return !(j >= 0 && /^\s*(\}\s*)?(if|else)\b[^;]*$/.test(lines[j]!));
  };
  const guarded = (i: number) => ats(i).every((t) => spans.some(([a, b]) => t >= a && t < b)) || [i - 1, i - 2].some(isGuard);
  // A request bounded some other way says how, on its own line or the line above: `// paging-ok: <why>`.
  // The reason is part of the code, so a reviewer reads it in the diff. It has to be a sentence, not a tick.
  const waived = (i: number) => [i, i - 1].some((k) => k >= 0 && /paging-ok:\s*\S.{14,}/.test(lines[k]!));
  for (const i of pagers) if (!guarded(i) && !waived(i)) push("own-pager", i);
  // The same written reason covers an `offset=` that is a vendor's opaque next-page token, not a row count.
  for (const i of each(/\boffset=\$\{/)) if (!waived(i)) push("db-offset", i);
  // SQL written by hand pages the same way: LIMIT n OFFSET m, with the offset a parameter.
  for (const i of each(/\bOFFSET\s+(\$|\?|:\w)/)) if (!waived(i)) push("db-offset", i);
  // A whole-span re-read is a refresh policy. It passes only where the skill's SKILL.md states it.
  if (!DECLARED.test(skillDoc)) for (const i of each(/refreshMonths:\s*monthsSpanned\(/)) push("sweep", i);
  return out;
}

export function scanRepo(root: string): Finding[] {
  const out: Finding[] = [];
  const canon = existsSync(join(root, CANON)) ? readFileSync(join(root, CANON), "utf8") : null;
  for (const file of sources(root)) {
    if (file === "scripts/check-paging.ts") continue;
    const text = readFileSync(join(root, file), "utf8");
    if (file.endsWith("/paging.ts") && file !== CANON && canon !== null && text !== canon) out.push({ file, kind: "stale-copy", line: 1, text: `differs from ${CANON}` });
    const skill = /^skills\/([^/]+)\//.exec(file)?.[1];
    const doc = skill && existsSync(join(root, "skills", skill, "SKILL.md")) ? readFileSync(join(root, "skills", skill, "SKILL.md"), "utf8") : "";
    out.push(...scan(file, text, doc));
  }
  return out;
}

export const keyOf = (f: Pick<Finding, "file" | "kind">) => `${f.kind} ${f.file}`;
/** Accepted debt: how many findings of a kind a file may carry. */
export type Accepted = Record<string, number>;
export const tally = (found: Finding[]): Accepted => { const t: Accepted = {}; for (const f of found) t[keyOf(f)] = (t[keyOf(f)] ?? 0) + 1; return t; };

/** Findings past a file's accepted count are new; an accepted count the file no longer reaches is fixed debt. */
export function compare(found: Finding[], accepted: Accepted): { fresh: Finding[]; gone: string[] } {
  const seen: Accepted = {};
  const fresh = found.filter((f) => (seen[keyOf(f)] = (seen[keyOf(f)] ?? 0) + 1) > (accepted[keyOf(f)] ?? 0));
  const have = tally(found);
  return { fresh, gone: Object.keys(accepted).filter((k) => (have[k] ?? 0) < accepted[k]!).map((k) => `${k} (accepted ${accepted[k]}, now ${have[k] ?? 0})`) };
}

if (import.meta.main) {
  const root = join(import.meta.dir, "..");
  const acceptedPath = join(root, "scripts/paging-accepted.json");
  const found = scanRepo(root);
  if (process.argv.includes("--write")) {
    writeFileSync(acceptedPath, `${JSON.stringify(Object.fromEntries(Object.entries(tally(found)).sort(([x], [y]) => x.localeCompare(y))), null, 2)}\n`);
    console.log(`wrote ${relative(root, acceptedPath)}: ${found.length} accepted findings`);
    process.exit(0);
  }
  const accepted: Accepted = existsSync(acceptedPath) ? JSON.parse(readFileSync(acceptedPath, "utf8")) : {};
  const { fresh, gone } = compare(found, accepted);
  const show = (f: Finding) => console.log(`  ${f.kind.padEnd(10)} ${f.file}:${f.line}  ${f.text}`);
  if (process.argv.includes("--report")) { console.log(`${found.length} findings (${found.length - fresh.length} accepted):`); found.forEach(show); }
  if (fresh.length) { console.log(`\n${fresh.length} new finding(s). Read the range through lib/paging.ts (see ${existsSync(join(root, "reference/data-sync.md")) ? "reference" : "docs"}/data-sync.md):`); fresh.forEach(show); }
  if (gone.length) { console.log(`\n${gone.length} accepted entr${gone.length === 1 ? "y is" : "ies are"} fixed. Remove from scripts/paging-accepted.json (or run --write):`); gone.forEach((g) => console.log(`  ${g}`)); }
  if (!fresh.length && !gone.length) console.log(`check-paging: clean (${found.length} accepted findings remain as known debt)`);
  process.exit(fresh.length || gone.length ? 1 : 0);
}
