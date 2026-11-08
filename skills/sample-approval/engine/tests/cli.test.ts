import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ENTRY = join(import.meta.dir, "..", "sample-approval.ts");

/** A throwaway clients/<client>/ tree with a filled config. */
function clientDir(): { root: string; cfg: string } {
  const root = join(mkdtempSync(join(tmpdir(), "sa-cli-")), "clients", "demo");
  mkdirSync(join(root, "configs"), { recursive: true });
  const cfg = join(root, "configs", "sample-approval.json");
  const example = JSON.parse(readFileSync(join(import.meta.dir, "..", "config.example.json"), "utf8"));
  writeFileSync(cfg, JSON.stringify({ ...example, brand: "Demo", cruva_shop_id: "0123456789abcdef01234567" }));
  return { root, cfg };
}

function run(args: string[], env: Record<string, string> = {}) {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/CRUVA|SLACK|GITHUB_RUN/.test(k)));
  const p = Bun.spawnSync(["bun", ENTRY, ...args], { env: { ...clean, ...env } as Record<string, string>, stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode, err: new TextDecoder().decode(p.stderr) };
}

describe("cli failure paths (no network)", () => {
  test("no --config → named error, exit 1", () => {
    const r = run([]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("--config");
  });

  test("missing API key → named error, exit 1, and a FAILED report saying nothing was written", () => {
    const { root, cfg } = clientDir();
    const r = run(["--config", cfg, "--today", "2026-10-06"]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("CRUVA_API_KEY is not set");
    const reports = readdirSync(join(root, "reports"));
    expect(reports).toEqual(["sample-approval-2026-10-06-FAILED.md"]);
    const md = readFileSync(join(root, "reports", reports[0]!), "utf8");
    expect(md).toContain("FAILED before any write");
    expect(existsSync(join(root, "deliverables"))).toBe(false);
  });

  test("--api-key-env names the variable it looked for", () => {
    const { cfg } = clientDir();
    const r = run(["--config", cfg, "--api-key-env", "DEMO_CRUVA_API_KEY"]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("DEMO_CRUVA_API_KEY is not set");
  });
});
