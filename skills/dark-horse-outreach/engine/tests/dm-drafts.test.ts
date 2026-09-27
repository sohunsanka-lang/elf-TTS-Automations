import { test, expect, describe } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildDraftPrompt, buildMergeRequest, writeMergeRequest, lintDrafts, DM_SYSTEM_PROMPT, type DraftParams } from "../lib/dm-drafts.ts";
import type { Prospect } from "../lib/dark-horses.ts";
import { twoWeeks } from "../lib/windows.ts";

const p = (handle: string, follower_cnt: number): Prospect => ({
  handle, follower_cnt, week1_gmv: 100, week2_gmv: 300, growth: 2, source_brand: "Rival", source_brands: ["Rival"],
  source_product: "Rival Soda", med_gmv_revenue: 1000, category: ["Health"], tier: follower_cnt < 10_000 ? "micro" : "mid",
});

const params: DraftParams = {
  brand: "Acme",
  offer: { product_name: "Acme Soda", brand_one_liner: "A canned soda.", sample_offer: "free sample", commission_pct: null },
  windows: twoWeeks(new Date(), "2026-09-19"),
  tiers: { micro: [p("m1", 4_000), p("m2", 5_000)], mid: [p("d1", 20_000)], big: [] },
};

describe("buildDraftPrompt", () => {
  test("deterministic", () => {
    expect(buildDraftPrompt(params)).toBe(buildDraftPrompt(structuredClone(params)));
  });
  test("one section per non-empty tier, grounded in the offer, no competitor/vendor names leaking into rules", () => {
    const s = buildDraftPrompt(params);
    expect(s.match(/^## Tier: /gm)!.length).toBe(2);
    expect(s).not.toContain("Big (100K+");
    expect(s).toContain("A canned soda.");
    expect(s).toContain("do not mention a rate");
    expect(s).not.toContain("Rival");
    expect(DM_SYSTEM_PROMPT).not.toMatch(/cruva|—/i);
  });
  test("a commission rate is passed through when set", () => {
    expect(buildDraftPrompt({ ...params, offer: { ...params.offer, commission_pct: 15 } })).toContain("Commission: 15%");
  });
});

test("keyless: merge-request.md has the system prompt and one section per non-empty tier", async () => {
  const dir = mkdtempSync(join(tmpdir(), "dho-"));
  const path = await writeMergeRequest(params, dir);
  const md = readFileSync(path, "utf8");
  expect(md).toBe(buildMergeRequest(params));
  expect(md).toContain(DM_SYSTEM_PROMPT);
  expect(md.match(/^## Tier: /gm)!.length).toBe(2);
  expect(md).toContain("@m1");
  expect(md).not.toMatch(/—/);
});

describe("lintDrafts", () => {
  test("clean draft passes", () => {
    expect(lintDrafts("## Micro\n\nBody:\nHey {{handle}}, want a free sample?\n")).toEqual([]);
  });
  test("flags length, missing token, em-dash, vendor and claims", () => {
    const bad = `Body:\n${"x".repeat(451)}\n\nBody:\nHi {{handle}} — it boosts recovery via Cruva\n`;
    const out = lintDrafts(bad).join("\n");
    expect(out).toContain("451 chars");
    expect(out).toContain("missing {{handle}}");
    expect(out).toContain("em-dash");
    expect(out).toContain("vendor name");
    expect(out).toContain("health or performance claim");
  });
});
