import { describe, expect, test } from "bun:test";
import { laYesterday, weekEnding, splitLong, shortName, render, type Facts } from "../weekly-exec-report.ts";
import { rc } from "./fixture.ts";
import { winningTraits } from "../format.ts";
import { STAT_KEYS, type StatKey, type StatRow } from "../lib/cruva/endpoints.ts";

const stats = (v: number): Record<StatKey, StatRow> =>
  Object.fromEntries(STAT_KEYS.map((k) => [k, { key: k, title: k, total_count: v, percent_change: 5 }])) as Record<StatKey, StatRow>;

const fixture = (over: Partial<Facts> = {}): Facts => {
  const r = { window: { from: "2026-09-17", to: "2026-09-23" }, previous: { from: "2026-09-10", to: "2026-09-16" }, active: 10, new: 2, returning: 8, retained: 5, reactivated: 3, churned: 4, retentionPct: 55.6, activePrevious: 9 };
  return {
    generatedAt: "2026-09-24T00:00:00Z",
    shop: { name: "Example Brand", cruvaShopId: "x" },
    W: { from: "2026-09-17", to: "2026-09-23" }, P: { from: "2026-09-10", to: "2026-09-16" }, L30: { from: "2026-08-25", to: "2026-09-23" },
    statsW: stats(100), statsP: stats(90), sps: 4.4,
    topCreatorsW: [{ handle: "a", gmv: 10, videos: 1, earning: 1 }],
    retentionW: r, retentionP: r,
    weeks: [{ week: { from: "2026-09-14", to: "2026-09-20" }, active: 10, new: 2, returning: 8, affiliateGmv: 100 }],
    cohorts: [], settled: [{ cohort: "2026-06", size: 100, posted: { 1: 20, 2: 15 }, earned: { 1: 2, 2: 1 }, partial: [] }],
    historyFirstMonth: "2025-09", historyVideos: 1000,
    funnel: { funnel: [], by_status: [{ status: "Overdue", count: 5, pct_of_total: 1, is_open: true, avg_age_days: 30 }], timing: [], biggest_bottleneck: { stage: "posted", label: "Posted", dropped: 5, conversion_pct: 50 }, total_count: 10 },
    ads: { campaigns: 0, creatives: 0, adSpendStat: 0, detail: null },
    topCreativesL30: [{ handle: "a", gmv: 10, views: 100, units: 1, posted: "2026-09-01", product: "Towels", url: "https://t/1", hook: "Stop", overview: null }],
    topEfficientL30: [], newInW: [],
    crossCheck: { activeHandles: 10, distinctCreatorsStat: 10, newHandles: 2, firstTimePostersStat: 2 },
    working: {
      ads: null,
      affiliates: { total: 12, analysed: 2, winnersN: 1, othersN: 1, enough: false, attrs: [], flags: [], screenSec: { win: null, other: null }, hooks: [], points: [] },
    },
    ...over,
  };
};

describe("windows", () => {
  test("W is the 7 days ending on the end date", () => {
    expect(weekEnding("2026-09-23")).toEqual({ from: "2026-09-17", to: "2026-09-23" });
  });
  test("yesterday is computed in Los Angeles, not UTC", () => {
    // 03:00 UTC on Sep 25 is still Sep 24 in LA, so yesterday is Sep 23.
    expect(laYesterday(new Date("2026-09-25T03:00:00Z"))).toBe("2026-09-23");
  });
});

describe("formatting", () => {
  test("shortName keeps the head of a listing title", () => {
    expect(shortName("Example Brand Towels XL, 4 Packs, 200 towels!")).toBe("Example Brand Towels XL");
    expect(shortName("x".repeat(80)).length).toBe(60);
  });
  test("splitLong keeps every part under the Slack cap", () => {
    const long = ["Header", ...Array.from({ length: 200 }, (_, i) => `line ${i} ${"y".repeat(40)}`)].join("\n");
    const parts = splitLong(long);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(3500);
    expect(parts[1]!.startsWith("Header (cont.)")).toBe(true);
  });
});

describe("render", () => {
  test("10 messages; agent slots open until trending and insights exist", () => {
    const m = render(fixture(), null, null, rc);
    expect(m).toHaveLength(10);
    expect(m.join("\n")).toContain("[[AGENT:");
  });
  test("no slots once trending and insights are supplied, and the ads note says why", () => {
    const m = render(fixture(), { query: "face towel", window: { from: "2026-09-17", to: "2026-09-23" }, products: [] }, { hookClusters: "h", takeaways: "t" }, rc);
    const all = m.join("\n");
    expect(all).not.toContain("[[AGENT:");
    expect(m[4]).toContain("no campaigns");
    expect(all).not.toMatch(/—/);
  });
  test("what's working: too few analysed videos says so, and needs no agent text", () => {
    const m = render(fixture(), { query: "q", window: { from: "a", to: "b" }, products: [] }, { hookClusters: "h", takeaways: "t" }, rc);
    expect(m[8]).toContain("Only 2 of 12 have Cruva content analysis, too few to read a pattern (needs 6).");
    expect(m[7]).toContain("GMV Max creative export was not supplied");
    expect(m.join("\n")).not.toContain("[[AGENT:");
  });

  test("what's working shows exactly three traits: leaders first, then the most common among top performers", () => {
    const blk = { total: 40, analysed: 12, winnersN: 6, othersN: 6, enough: true,
      attrs: [{ label: "Tone", value: "casual", win: 0.8, other: 0.5 }, { label: "Lighting", value: "high", win: 0.5, other: 0.9 }],
      flags: [{ label: "Creator's face on camera", win: 0.5, other: 0.5 }, { label: "On-screen text", win: 0.9, other: 0.4 }],
      screenSec: { win: 10, other: 20 }, hooks: [], points: [] };
    const m = render(fixture({ working: { ads: null, affiliates: blk } }), { query: "q", window: { from: "a", to: "b" }, products: [] }, { hookClusters: "h", takeaways: "t", workingAffiliates: "w" }, rc);
    const lines = m[8]!.split("\n").filter((l) => l.includes("of top performers") || l.includes("at the median"));
    expect(lines).toEqual([
      "- On-screen text: 90.0% of top performers",
      "- Tone: casual, in 80.0% of top performers",
      "- Creator's face on camera: 50.0% of top performers",
    ]);
    expect(m[8]).not.toContain("Lighting");
    expect(m[8]).not.toContain("Product on screen for");
  });

  test("ads section: totals vs P, campaign lines, and the unlabelled gap", () => {
    const detail = {
      totalsW: { ad_spend: 19180.78, ad_revenue: 49165.32, ad_roi: 2.5633, prev: { ad_spend: 19480.34, ad_revenue: 49360.54, ad_roi: 2.5339 } },
      layersW: { totals: 19180.78, listedCampaigns: 13818.02, unlisted: 5362.76, creatives: null },
      listedOrdersW: 1236, listedOrdersP: 1200,
      lines: [{ name: "CT OG + CT OG Bundles", target: 2.6, dailyCap: 4500, spend: 6114.76, orders: 409, revenue: 14238.23, roi: 2.3285, costPerOrder: 14.95, pacingPct: 19.4 }],
      zeroSpend: 18,
      topBySpend: [{ handle: "creator_a", spend: 1353.26, revenue: 2245.93, roi: 1.66, orders: 30, holdPct: 36.6, status: "DELIVERING", product: "Towels", hook: null, url: "https://t/1" }],
      topByRoi: [], creativesL30Count: 1988,
    };
    const m = render(fixture({ ads: { campaigns: 24, creatives: 31349, adSpendStat: 19180.78, detail } }), { query: "q", window: { from: "a", to: "b" }, products: [] }, { hookClusters: "h", takeaways: "t" }, rc);
    expect(m[4]).toContain("- Spend: $19,181 vs $19,480 (P), -1.5% WoW");
    expect(m[4]).toContain("ROAS: 2.56x vs 2.53x (P)");
    expect(m[4]).toContain("(attainment 90%)");
    expect(m[4]).toContain("$5,363 is not attributed to any listed campaign in Cruva");
    expect(m[4]).not.toMatch(/LIVE/);
    expect(m[5]).toContain("@creator_a, $1,353 spend, ROI 1.66x");
    expect(m[5]).toContain("hold 36.6%");
    expect(m.join("\n")).not.toContain("[[AGENT:");
  });
  test("retention is shown for both weeks, and a null rate reads unavailable", () => {
    const f = fixture();
    f.retentionP = { ...f.retentionP, retentionPct: null };
    const m = render(f, null, null, rc);
    expect(m[3]).toContain("Week-over-week retention: 55.6% vs unavailable (P)");
  });
});

describe("winningTraits", () => {
  const base = { total: 20, analysed: 10, winnersN: 5, othersN: 5, enough: true, hooks: [], points: [] };
  test("one leading trait is topped up to three from the most common among top performers", () => {
    const t = winningTraits({ ...base,
      attrs: [{ label: "Product shown as", value: "demo", win: 0.6, other: 0.8 }],
      flags: [{ label: "On-screen text", win: 1, other: 0.9 }, { label: "Creator's face on camera", win: 0.8, other: 0.8 }, { label: "Product on screen in the first 3 seconds", win: 0, other: 0.2 }],
      screenSec: { win: 12, other: 15 } });
    expect(t.map((x) => x.label)).toEqual(["On-screen text", "Creator's face on camera", "Product shown as"]);
  });
  test("a leading screen time ranks after leading shares, and a trait no top performer has is never shown", () => {
    const t = winningTraits({ ...base, attrs: [], flags: [{ label: "On-screen text", win: 0, other: 0.5 }], screenSec: { win: 20, other: 9 } });
    expect(t).toEqual([{ kind: "screen", label: "Product on screen", win: null, sec: 20 }]);
  });
});
