#!/usr/bin/env bun
/**
 * check-golden.ts — re-render each report from a frozen fixture and diff the
 * result against a committed golden file.
 *
 * WHY THIS EXISTS, on top of check-presentation.ts:
 *
 *   check-presentation reads renderer SOURCE. It proves the right functions are
 *   called and no off-canon literal appears. It cannot prove what actually
 *   reaches the emitted <style>, and it says nothing about section order,
 *   markup, or copy.
 *
 * The repo already learned this distinction on the data side. From
 * cruva-gmvmax.guard.test.ts: "the isolated api-guard.test.ts suite was green the
 * whole time the guards weren't actually wired into these functions." Same shape
 * of hole, same fix — assert on the OUTPUT, not the intent.
 *
 *   bun run check-golden   # verify   (also runs in `bun run check`)
 *   bun run sync-golden    # accept the current output as the new golden
 *
 * Regenerating is deliberate. A diff here means either you changed the report on
 * purpose — re-run sync-golden and commit the new golden alongside the change —
 * or something drifted that you did not intend, which is the whole point.
 *
 * WHERE THE FIXTURES COME FROM: every engine that pulls its own data (health score,
 * GMV Max, biweekly deck, weekly report, gap analysis, dark-horse outreach) is
 * frozen from a real `--dump-fixture` capture of the Alpine USA demo shop. Only the
 * creative brief is generated, by scripts/make-example-fixtures.ts, because its
 * input is a hand-merged teardown rather than an API pull. Neither kind may be hand-edited: a captured fixture is
 * re-captured, a generated one is regenerated.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";

const ROOT = join(import.meta.dir, "..");
const RED = "\x1b[31m", GREEN = "\x1b[32m", DIM = "\x1b[2m", RESET = "\x1b[0m";
const WRITE = Bun.argv.includes("--write");

interface Target {
  slug: string;
  /** argv for a render that touches no network and embeds no clock. */
  cmd: string[];
  fixture: string;
  golden: string;
}

const TARGETS: Target[] = [
  {
    slug: "biweekly-client-deck",
    fixture: "skills/biweekly-client-deck/tests/fixtures/alpine-usa.json",
    golden: "skills/biweekly-client-deck/tests/golden/alpine-usa.html",
    cmd: [
      "skills/biweekly-client-deck/engine/biweekly-client-deck.ts",
      "--config", "skills/biweekly-client-deck/tests/example-config.json",
      "--fixture", "skills/biweekly-client-deck/tests/fixtures/alpine-usa.json",
      // no logo, no cover frames, no Chrome: the golden must render offline and
      // identically on any machine. --window-end pins the cadence maths.
      "--no-thumbs", "--no-pdf", "--window-end", "2026-09-19",
      "--out", "{OUT}",
    ],
  },
  {
    slug: "gmv-max-weekly-audit",
    fixture: "skills/gmv-max-weekly-audit/tests/fixtures/alpine-usa.json",
    golden: "skills/gmv-max-weekly-audit/tests/golden/alpine-usa.html",
    cmd: [
      "skills/gmv-max-weekly-audit/engine/gmv-max-weekly-audit.ts",
      "--config", "skills/gmv-max-weekly-audit/tests/example-config.json",
      "--fixture", "skills/gmv-max-weekly-audit/tests/fixtures/alpine-usa.json",
      "--out", "{OUT}",
    ],
  },
  {
    slug: "affiliate-health-score",
    fixture: "skills/affiliate-health-score/tests/fixtures/alpine-usa.json",
    golden: "skills/affiliate-health-score/tests/golden/alpine-usa.html",
    cmd: [
      "skills/affiliate-health-score/engine/affiliate-health-score.ts",
      "--config", "skills/affiliate-health-score/tests/example-config.json",
      "--fixture", "skills/affiliate-health-score/tests/fixtures/alpine-usa.json",
      "--out", "{OUT}",
    ],
  },
  {
    slug: "weekly-client-report",
    fixture: "skills/weekly-client-report/tests/fixtures/alpine-usa.json",
    golden: "skills/weekly-client-report/tests/golden/alpine-usa.html",
    cmd: [
      "skills/weekly-client-report/engine/weekly-client-report.ts",
      "--config", "skills/weekly-client-report/tests/example-config.json",
      "--fixture", "skills/weekly-client-report/tests/fixtures/alpine-usa.json",
      "--date", "2026-09-24",
      "--out", "{OUT}",
    ],
  },
  {
    slug: "dark-horse-outreach",
    fixture: "skills/dark-horse-outreach/tests/fixtures/alpine-usa.json",
    golden: "skills/dark-horse-outreach/tests/golden/alpine-usa.html",
    cmd: [
      "skills/dark-horse-outreach/engine/dark-horse-outreach.ts",
      "--config", "skills/dark-horse-outreach/tests/example-config.json",
      "--fixture", "skills/dark-horse-outreach/tests/fixtures/alpine-usa.json",
      "--window-end", "2026-09-19", "--no-drafts",
      "--out", "{OUT}",
    ],
  },
  {
    slug: "creative-brief",
    fixture: "skills/creative-brief/tests/fixtures/example-brand/brief-data.json",
    golden: "skills/creative-brief/tests/golden/example-brand.html",
    cmd: [
      "scripts/render-brief.ts", "skills/creative-brief/tests/fixtures/example-brand",
      "--out", "{OUT}",
    ],
  },
  {
    slug: "competitor-gap-analysis",
    // Real capture: the engine turns alpine-usa.raw.json into alpine-usa.gap-data.json
    // (its replay test proves that byte for byte); this renders the token map.
    fixture: "skills/competitor-gap-analysis/tests/fixtures/alpine-usa.raw.json",
    golden: "skills/competitor-gap-analysis/tests/golden/alpine-usa.html",
    cmd: [
      "scripts/render-gap-analysis.ts", "skills/competitor-gap-analysis/tests/fixtures",
      "--data", "skills/competitor-gap-analysis/tests/fixtures/alpine-usa.gap-data.json",
      "--out", "{OUT}",
    ],
  },
];

/** First differing line, with a little context — enough to name the drift. */
function firstDiff(a: string, b: string): string {
  const A = a.split("\n"), B = b.split("\n");
  for (let i = 0; i < Math.max(A.length, B.length); i++) {
    if (A[i] !== B[i]) {
      const clip = (s: string | undefined) => (s ?? "<end of file>").trim().slice(0, 150);
      return `line ${i + 1}\n       golden: ${clip(A[i])}\n       now:    ${clip(B[i])}`;
    }
  }
  return "files differ in length only";
}

const errors: string[] = [];
let checked = 0, wrote = 0;

console.log(`\nGolden renders — ${TARGETS.length} report(s)`);
console.log(`${DIM}Frozen fixtures in, committed HTML out. Drift here is a presentation regression.${RESET}\n`);

for (const t of TARGETS) {
  const fixturePath = join(ROOT, t.fixture);
  if (!existsSync(fixturePath)) {
    errors.push(`${t.slug}: fixture missing at ${t.fixture}`);
    continue;
  }
  const tmp = join(ROOT, ".golden-tmp", `${t.slug}.html`);
  mkdirSync(dirname(tmp), { recursive: true });

  const argv = t.cmd.map((a) => (a === "{OUT}" ? tmp : a));
  const proc = Bun.spawnSync(["bun", ...argv], { cwd: ROOT, stderr: "pipe", stdout: "pipe" });
  if (proc.exitCode !== 0 || !existsSync(tmp)) {
    errors.push(`${t.slug}: render FAILED (exit ${proc.exitCode})\n     ${DIM}${new TextDecoder().decode(proc.stderr).trim().split("\n").slice(-3).join("\n     ")}${RESET}`);
    continue;
  }
  const got = readFileSync(tmp, "utf8");
  const goldenPath = join(ROOT, t.golden);

  if (WRITE) {
    mkdirSync(dirname(goldenPath), { recursive: true });
    const changed = !existsSync(goldenPath) || readFileSync(goldenPath, "utf8") !== got;
    if (changed) { writeFileSync(goldenPath, got); console.log(`  wrote ${t.golden}`); wrote++; }
    continue;
  }

  checked++;
  if (!existsSync(goldenPath)) {
    errors.push(`${t.slug}: no golden at ${t.golden} — create it with: bun run sync-golden`);
    continue;
  }
  const want = readFileSync(goldenPath, "utf8");
  if (want !== got) {
    errors.push(
      `${t.slug} DRIFTED from its golden render.\n     ${firstDiff(want, got)}\n     ` +
      `${DIM}Intended? bun run sync-golden, then commit the new golden with the change.${RESET}`,
    );
  }
}

if (WRITE) {
  console.log(wrote === 0 ? "Goldens already current." : `Goldens updated — ${wrote} file(s).`);
  process.exit(0);
}

if (errors.length === 0) {
  console.log(`${GREEN}OK${RESET} — ${checked} report(s) render byte-identical to their goldens.`);
  process.exit(0);
}
for (const e of errors) console.log(`${RED}✗${RESET} ${e}`);
console.log(`\n${RED}${errors.length} golden error(s).${RESET} A report changed shape. See CLAUDE.md "Presentation is part of the skill".`);
process.exit(1);
