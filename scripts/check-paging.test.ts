import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { compare, keyOf, scan, scanRepo, type Accepted } from "./check-paging.ts";

describe("scan", () => {
  test("a hand-written page loop on a vendor list is an own-pager finding", () => {
    const f = scan("skills/x/engine/lib/a.ts", `for (let page = 1; page <= 200; page++) {\n  await post(cfg, "/affiliate/crm/list", { page_size: 100, page_number: page });\n}`);
    expect(f.map((x) => x.kind)).toEqual(["own-pager"]);
    expect(f[0]!.line).toBe(2);
  });
  test("the same request through the shared pager is clean", () => {
    expect(scan("skills/x/engine/lib/a.ts", `import { walkSlices } from "./paging.ts";\nawait walkSlices<Row>(a, b, { page: (f, t, page, size) => list({ page_size: size, page_number: page }) });`)).toEqual([]);
  });
  test("a second, hand-written loop in a file that uses the shared pager is still a finding", () => {
    const src = `import { walkSlices } from "./paging.ts";\nawait walkSlices(a, b, { page: (f, t, page, size) => list({ page_size: size, page_number: page }) });\nawait post(cfg, "/x/list", { page_size: 100, page_number: p });`;
    const f = scan("skills/x/engine/lib/a.ts", src);
    expect(f.map((x) => [x.kind, x.line])).toEqual([["own-pager", 3]]);
  });
  test("the endpoint's other spelling, page beside page_size, is a page loop too", () => {
    expect(scan("skills/x/engine/lib/a.ts", "await post(cfg, path, { page, page_size: 100 });").map((x) => x.kind)).toEqual(["own-pager"]);
    expect(scan("skills/x/engine/lib/a.ts", "await post(cfg, path, { page_size: 100, page: n });").map((x) => x.kind)).toEqual(["own-pager"]);
    expect(scan("skills/x/engine/lib/a.ts", "await post(cfg, path, { page: 1, page_size: 100 });")).toEqual([]);
  });
  test("an offset read of a database is a db-offset finding", () => {
    expect(scan("skills/x/engine/lib/db.ts", "const rows = await request(`${table}?limit=${PAGE}&offset=${offset}`);").map((x) => x.kind)).toEqual(["db-offset"]);
  });
  test("an offset that is a vendor's next-page token passes with a written reason", () => {
    expect(scan("scripts/a.ts", "// paging-ok: Asana's offset is an opaque next-page token, not a row count.\nconst q = `/tasks?limit=100&offset=${token}`;")).toEqual([]);
  });
  test("a sweep the skill's SKILL.md declares as its refresh policy is not a finding", () => {
    const doc = "## Data basis\n- **Refresh policy:** every tracked video is re-read on every run, so GMV stays current.";
    expect(scan("skills/x/engine/lib/fetch.ts", "refreshMonths: monthsSpanned(config.startDate, t),", doc)).toEqual([]);
  });
  test("a ranked read and a guarded short read through the shared pager are clean", () => {
    expect(scan("skills/x/engine/lib/a.ts", `import { readRanked, withinSlice } from "./paging.ts";\nawait readRanked<Row>("x", { page: (page, size) => get({ page_size: size, page_number: page }) });\nwithinSlice(page, 100);\nawait post({ page_size: 100, page_number: page });`)).toEqual([]);
  });
  test("a bounded read does not excuse a loop written above it in the same file", () => {
    const src = `import { walkSlices } from "./paging.ts";\nawait post(cfg, "/x/list", { page_size: 100, page_number: p });\nawait walkSlices(a, b, { page: (f, t, page, size) => list({ page_size: size, page_number: page }) });`;
    expect(scan("skills/x/engine/lib/a.ts", src).map((x) => [x.kind, x.line])).toEqual([["own-pager", 2]]);
  });
  test("a guard three lines up, or behind an if, does not cover the request", () => {
    expect(scan("lib/a.ts", `withinSlice(page, 100);\nconst a = 1;\nconst b = 2;\nawait post({ page_size: 100, page_number: page });`).map((x) => x.line)).toEqual([4]);
    expect(scan("lib/a.ts", `if (!deep) withinSlice(page, 100);\nawait post({ page_size: 100, page_number: page });`).map((x) => x.line)).toEqual([2]);
  });
  test("a request bounded another way passes only with a written reason", () => {
    expect(scan("lib/a.ts", `// paging-ok: the caller counts the band first and splits it to 1,000 rows.\nawait post({ page_size: 100, page_number: page });`)).toEqual([]);
    expect(scan("lib/a.ts", `// paging-ok: fine\nawait post({ page_size: 100, page_number: page });`).map((x) => x.kind)).toEqual(["own-pager"]);
  });
  test("a deep page written as a number is a finding; a shallow one is not", () => {
    expect(scan("scripts/a.ts", "await post({ page_size: 100, page_number: 102 });").map((x) => x.kind)).toEqual(["own-pager"]);
    expect(scan("scripts/a.ts", "await post({ page_size: 100, page_offset: 5000 });").map((x) => x.kind)).toEqual(["own-pager"]);
    expect(scan("scripts/a.ts", "await post({ page_size: 100, page_number: 2 });")).toEqual([]);
  });
  test("a literal page is judged by the rows it skips", () => {
    expect(scan("scripts/a.ts", "await post({ page_size: 1000, page_number: 3 });").map((x) => x.kind)).toEqual(["own-pager"]);
    expect(scan("scripts/a.ts", "await post({ page_size: 100, page_number: 11 });")).toEqual([]);
  });
  test("a body written one key a line is still a page loop", () => {
    expect(scan("lib/a.ts", "await post(cfg, path, {\n  page,\n  page_size: 100,\n});").map((x) => [x.kind, x.line])).toEqual([["own-pager", 2]]);
    expect(scan("lib/a.ts", "await post(cfg, path, {\n  page_size: 100,\n  page: n,\n});").map((x) => x.line)).toEqual([3]);
    expect(scan("lib/a.ts", "const page = 1;\nconst other = 2;")).toEqual([]);
  });
  test("a commented-out guard, or one inside an if block, does not cover the request", () => {
    expect(scan("lib/a.ts", "// withinSlice(page, 100);\nawait post({ page_size: 100, page_number: page });").map((x) => x.line)).toEqual([2]);
    expect(scan("lib/a.ts", "if (!deep) {\n  withinSlice(page, 100);\n}\nawait post({ page_size: 100, page_number: page });").map((x) => x.line)).toEqual([4]);
    expect(scan("lib/a.ts", "if (!deep)\n  withinSlice(page, 100);\nawait post({ page_size: 100, page_number: page });").map((x) => x.line)).toEqual([3]);
  });
  test("a reader named in a comment does not cover the request under it", () => {
    expect(scan("lib/a.ts", "// walkSlices(\nawait post({ page_size: 100, page_number: page });").map((x) => x.line)).toEqual([2]);
  });
  test("a guard given a plain number does not cover the request under it", () => {
    expect(scan("lib/a.ts", "withinSlice(1, 100);\nawait post({ page_size: 100, page_number: page });").map((x) => x.line)).toEqual([2]);
  });
  test("a guard inside an if stays conditional across a comment line", () => {
    expect(scan("lib/a.ts", "if (x) {\n  // why\n  withinSlice(page, 100);\n}\nawait post({ page_size: 100, page_number: page });").map((x) => x.line)).toEqual([5]);
    expect(scan("lib/a.ts", "if (x)\n\n  withinSlice(page, 100);\nawait post({ page_size: 100, page_number: page });").map((x) => x.line)).toEqual([4]);
  });
  test("a reader named in a trailing comment covers nothing", () => {
    expect(scan("lib/a.ts", "const note = true; // walkSlices(\nawait post({ page_size: 100, page_number: page });").map((x) => x.line)).toEqual([2]);
  });
  test("a second request beside a reader's callback is judged on its own", () => {
    const line = "await readRanked('x', { page: (p, s) => post({ page_number: p, page_size: s }) }); await post({ page_number: q, page_size: 100 });";
    expect(scan("lib/a.ts", line).map((x) => x.line)).toEqual([1]);
  });
  test("a deep literal page is found when page_size is on another line", () => {
    expect(scan("lib/a.ts", "await post({\n  page_size: 1000,\n  page_number: 3,\n});").map((x) => x.line)).toEqual([3]);
    expect(scan("lib/a.ts", "await post({\n  page_size: 100,\n  page_number: 3,\n});")).toEqual([]);
  });
  test("a hand-written SQL OFFSET is a finding", () => {
    expect(scan("lib/a.ts", "const q = `SELECT * FROM t ORDER BY id LIMIT $1 OFFSET $2`;").map((x) => x.kind)).toEqual(["db-offset"]);
  });
  test("a Python page loop is a finding", () => {
    expect(scan("scripts/pull.py", `body = {"page_size": 100, "page_number": page}`).map((x) => x.kind)).toEqual(["own-pager"]);
    expect(scan("scripts/pull.py", `r = client.list(page_size=100, page_number=page)`).map((x) => x.kind)).toEqual(["own-pager"]);
    expect(scan("scripts/pull.py", `# body = {"page_size": 100, "page_number": page}`)).toEqual([]);
  });
  test("re-reading every tracked month each run is a sweep finding", () => {
    expect(scan("skills/x/engine/lib/fetch.ts", "refreshMonths: monthsSpanned(config.startDate, t),").map((x) => x.kind)).toEqual(["sweep"]);
  });
  test("a single literal page and a type declaration are not page loops", () => {
    expect(scan("skills/x/engine/lib/a.ts", "const body = { page_size: 3, page_number: 1 };\ninterface B { page_number: number; }")).toEqual([]);
  });
  test("a comment that mentions page_number is not a finding", () => {
    expect(scan("skills/x/engine/lib/a.ts", " * { page_size: 100, page_number: 2 } pages fine")).toEqual([]);
  });
});

describe("compare", () => {
  const f = { file: "skills/x/a.ts", kind: "own-pager" as const, line: 1, text: "" };
  test("an accepted finding is not new; an unlisted one is", () => {
    expect(compare([f], { [keyOf(f)]: 1 }).fresh).toEqual([]);
    expect(compare([f], {}).fresh).toEqual([f]);
  });
  test("one more loop in a file that already has accepted debt is new", () => {
    const g = { ...f, line: 9 };
    expect(compare([f, g], { [keyOf(f)]: 1 }).fresh).toEqual([g]);
  });
  test("accepted debt the file no longer carries is reported so the list shrinks", () => {
    expect(compare([], { [keyOf(f)]: 1 }).gone.length).toBe(1);
    expect(compare([f], { [keyOf(f)]: 2 }).gone.length).toBe(1);
  });
});

test("this repo: no finding outside the accepted list, and every pager copy matches the template", () => {
  const root = join(import.meta.dir, "..");
  const found = scanRepo(root);
  const accepted: Accepted = JSON.parse(readFileSync(join(root, "scripts/paging-accepted.json"), "utf8"));
  const { fresh, gone } = compare(found, accepted);
  expect(fresh.map(keyOf)).toEqual([]);
  expect(gone).toEqual([]);
  expect(found.filter((x) => x.kind === "stale-copy")).toEqual([]);
});
