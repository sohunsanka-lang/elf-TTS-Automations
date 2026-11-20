import { describe, expect, setDefaultTimeout, test } from "bun:test";

// several tests start a real Chrome (slide fit, PDF); CI runners need more than the 5s default
setDefaultTimeout(60_000);
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { renderDeck } from "../lib/report-kit/kit/deck.ts";
import { assertDeckFits, findChrome } from "../lib/report-kit/kit/render-probe.ts";
import deck from "../lib/report-kit/decks/weekly-exec-deck.ts";
import { toDeckData, headlineText, logoFromConfig, friendlyCampaign } from "../deck.ts";
import { consistentFacts, facts, trending, rc } from "./fixture.ts";

const insights = {
  hookClusters: "Result-first openings recur. Direct questions to the viewer recur.",
  takeaways: "Scale the top ad. Brief new posters on result-first hooks. Review the no-target campaign.",
  workingAds: "Lead with the result and show the product early.",
};
const cfgFile = (dir: string) => {
  const f = join(dir, "weekly-exec-report.json");
  writeFileSync(f, JSON.stringify(rc));
  return f;
};
const brand = { accent: rc.brand_color, accent2: rc.brand_color_deep! };
const LOGO = "data:image/svg+xml;base64," + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="12"><rect width="40" height="12" fill="#003A66"/></svg>').toString("base64");

describe("weekly-exec deck adapter", () => {
  test("the shared fixture maps to a valid deck and renders every slide", () => {
    const slots: string[] = [];
    const data = toDeckData({ config: rc, facts: facts(), trending, insights }, slots);
    expect(slots).toEqual([]);
    const { html, slides } = renderDeck(deck, data, { brand, logo: { dataUri: LOGO }, brandName: rc.brand });
    // cover, program, creators, retention (one slide since kit f228269), ads, creatives, momentum, working ads, takeaways
    expect(slides).toBe(9);
    expect(html).toContain("Example Brand");
  });

  test("cohort table shows settled rows plus still-filling ones, running months marked so far", () => {
    const data = toDeckData({ config: rc, facts: facts(), trending, insights });
    expect(data.cohorts.map((c) => c.cohort)).toEqual(["Jun 2026", "Jul 2026", "Aug 2026"]); // the slide shows the last 3; the read uses the same rows
    expect(data.cohorts[0]).toMatchObject({ posted: "21.4% / 21.6%", earned: "1.8% / 1.4%" });
    expect(data.cohorts[1]).toMatchObject({ posted: "24.5% / 10.3% so far", earned: "1.6% / 0.9% so far" });
    expect(data.cohorts[2]).toMatchObject({ posted: "13.5% so far / -", earned: "0.7% so far / -" });
    expect(data.retention.cohortRead).toContain("24.5% of the Jul 2026 cohort, up from 21.4% for Jun 2026");
  });

  test("facts without the full cohort list fall back to the settled rows", () => {
    const data = toDeckData({ config: rc, facts: { ...facts(), cohorts: [] }, trending, insights });
    expect(data.cohorts.map((c) => c.cohort)).toEqual(["May 2026", "Jun 2026"]);
  });

  test("brand accent comes from the config, not the house clay", () => {
    const data = toDeckData({ config: rc, facts: facts(), trending, insights });
    const { html } = renderDeck(deck, data, { brand, brandName: rc.brand });
    expect(html.toLowerCase()).toContain(rc.brand_color.toLowerCase());
  });

  test("no ads detail drops the ads slide", () => {
    const f = facts();
    f.ads.detail = null;
    const data = toDeckData({ config: rc, facts: f, trending, insights });
    expect(data.ads).toBeNull();
    expect(renderDeck(deck, data, { brand }).slides).toBe(8);
  });

  test("missing insights leave visible agent slots", () => {
    const slots: string[] = [];
    toDeckData({ config: rc, facts: facts(), trending, insights: null }, slots);
    expect(slots.length).toBeGreaterThanOrEqual(3);
    expect(slots.every((s) => s.startsWith("[[AGENT:"))).toBe(true);
  });

  test("agent text over a cap is refused, not clipped", () => {
    const data = toDeckData({ config: rc, facts: facts(), trending, insights: { ...insights, takeaways: "x".repeat(400) } });
    expect(() => renderDeck(deck, data, { brand })).toThrow(/cap/);
  });

  test("headline is short and has no em-dash", () => {
    const f = facts();
    const data = toDeckData({ config: rc, facts: f, trending, insights });
    const h = headlineText(f, data, rc);
    expect(h.length).toBeLessThan(600);
    expect(h).not.toContain("—");
    expect(h).toContain("week of Sep 18-24");
  });

  test("deck.ts CLI writes deck.html and headline.txt from a folder, and --final refuses open slots", () => {
    const dir = mkdtempSync(join(tmpdir(), "wer-deck-"));
    // --final also runs the numbers check, which refuses the shared fixture's synthetic % changes
    writeFileSync(join(dir, "facts.json"), JSON.stringify(consistentFacts()));
    writeFileSync(join(dir, "trending.json"), JSON.stringify(trending));
    const script = resolve(import.meta.dir, "../deck.ts");
    const draft = Bun.spawnSync(["bun", script, "--config", cfgFile(dir), "--dir", dir, "--final"], { stdout: "pipe", stderr: "pipe" });
    expect(draft.exitCode).toBe(1);
    expect(existsSync(join(dir, "deck.html"))).toBe(true);
    writeFileSync(join(dir, "insights.json"), JSON.stringify(insights));
    // --final also measures the slides, so it needs a Chrome to pass
    if (!findChrome()) return;
    const done = Bun.spawnSync(["bun", script, "--config", cfgFile(dir), "--dir", dir, "--final"], { stdout: "pipe", stderr: "pipe" });
    expect(done.exitCode).toBe(0);
    expect(readFileSync(join(dir, "headline.txt"), "utf8")).toContain("Full deck below.");
  });

  test("--final refuses a marker the agent typed into insights.json, not only the script's own slots", () => {
    const dir = mkdtempSync(join(tmpdir(), "wer-deck-"));
    writeFileSync(join(dir, "facts.json"), JSON.stringify(facts()));
    writeFileSync(join(dir, "trending.json"), JSON.stringify(trending));
    writeFileSync(join(dir, "insights.json"), JSON.stringify({ ...insights, workingAds: "[[AGENT: todo]]" }));
    const r = Bun.spawnSync(["bun", resolve(import.meta.dir, "../deck.ts"), "--config", cfgFile(dir), "--dir", dir, "--final", "--pdf"], { stdout: "pipe", stderr: "pipe" });
    expect(r.exitCode).toBe(1);
    expect(existsSync(join(dir, "deck.pdf"))).toBe(false);
  });

  test("too many hook sentences or takeaways fail the build instead of being dropped", () => {
    const four = "One. Two. Three. Four.";
    const six = "One. Two. Three. Four. Five. Six.";
    // hook clusters print only without the ROI table (the creatives slide has no room for both), so test them on a run with no ad detail
    const noAds = facts();
    noAds.ads.detail = null;
    expect(() => renderDeck(deck, toDeckData({ config: rc, facts: noAds, trending, insights: { ...insights, hookClusters: four } }), { brand })).toThrow(/cap/);
    expect(() => renderDeck(deck, toDeckData({ config: rc, facts: facts(), trending, insights: { ...insights, takeaways: six } }), { brand })).toThrow(/cap/);
  });

  test("the creatives slide names its real window and ranking on both paths", () => {
    const withAds = toDeckData({ config: rc, facts: facts(), trending, insights });
    expect(withAds.creativesTitle).toContain("last 30 days");
    expect(withAds.creativesTitle).not.toContain("this week");
    const f = facts();
    f.ads.detail = null;
    const organic = toDeckData({ config: rc, facts: f, trending, insights });
    expect(organic.creativesTitle).toContain("last 30 days");
    expect(organic.creativesSub).toContain("GMV");
    expect(organic.creativesSub).not.toContain("spend and ROI");
  });

  test.each(["house", "brandbook"] as const)("a deck filled to its caps still fits every slide (%s theme)", (theme) => {
    if (!findChrome()) return;
    const long = (n: number) => "Quite a long sentence that uses most of the room it is given ".repeat(4).slice(0, n - 1).trimEnd() + ".";
    const near = {
      hookClusters: [long(139), long(139), long(139)].join(" "),
      takeaways: [long(189), long(189), long(189), long(189)].join(" "),
      workingAds: long(249),
      workingAffiliates: long(249),
    };
    const data = toDeckData({ config: rc, facts: facts(), trending, insights: near });
    const { html, slides } = renderDeck(deck, data, { brand, logo: { dataUri: LOGO }, brandName: rc.brand, theme });
    expect(assertDeckFits(html, "weekly-exec-deck", slides)).toBe(true);
  });

  test("an explicit unavailable note renders as a known gap, not an open slot", () => {
    const slots: string[] = [];
    const gap = { query: "q", window: { from: "2026-09-18", to: "2026-09-24" }, products: [], note: "Trending: marketplace data unavailable this run" };
    const data = toDeckData({ config: rc, facts: facts(), trending: gap, insights }, slots);
    expect(slots).toEqual([]);
    expect(data.trending).toEqual(["Trending: marketplace data unavailable this run"]);
    expect(renderDeck(deck, data, { brand }).html).not.toContain("[[AGENT");
  });

  test("no trending.json at all is still an open slot that --final refuses", () => {
    const slots: string[] = [];
    toDeckData({ config: rc, facts: facts(), trending: null, insights }, slots);
    expect(slots.length).toBe(1);
  });
});

describe("shop performance score", () => {
  test("is stated under the KPI tiles, with an explicit gap when Cruva returns none", () => {
    const f = facts();
    expect(toDeckData({ config: rc, facts: f, trending, insights }).read).toContain("4.2/5");
    f.sps = null;
    expect(toDeckData({ config: rc, facts: f, trending, insights }).read).toContain("unavailable");
    f.sps = 3.1;
    expect(toDeckData({ config: rc, facts: f, trending, insights }).read).toContain("below the 3.5 floor");
  });
});

describe("e.l.f. round 2 (2026-11-12)", () => {
  const row = (level: string, creators: number, orderGmvW: number) => ({ level, creators, everPosted: 1, postedW: 1, gmvW: 0, orderGmvW, earnersW: 1, samplesW: 1 });
  const tiersFile = (prev?: number) => ({
    pulledAt: "2026-11-12T20:00:00Z",
    window: { from: "2026-11-02", to: "2026-11-08" },
    basis: "test",
    rows: [{ ...row("L7", 0, 0) }, { ...row("L6", 2, 100), ...(prev != null ? { creatorsPrev: prev } : {}) }, row("L5", 3, 200), row("L4", 4, 300), row("L3", 5, 400)],
    total: row("L3+ total", 14, 1000),
    belowL3: { samplesW: 2, postedW: 9, orderGmvW: 3000, earnersW: 5 },
    levelsAsOf: "2026-11-12",
    funnel: { shipped: 10, posted: 4, earning: 1, asOf: "2026-11-12" },
    check: { shippedRows: 10, shippedStat: 10, orderLines: 20, orderGmvEligible: 4000, orderGmvSummary: 4100, ineligibleGmv: 100 },
  });

  test("the pyramid shows affiliate order GMV per level, a below-L3 row, and reconciles to the week", () => {
    const data = toDeckData({ config: rc, facts: facts(), trending, insights, tiers: tiersFile() as any });
    const t = data.tiers!;
    expect(t.head).toEqual(["Level", "Creators", "Ever posted", expect.stringMatching(/^Posted /), "Affiliate GMV", "Samples"]);
    expect(t.rows.at(-1)![0]).toBe("Below L3");
    expect(t.title).toContain("of $4K affiliate order GMV");
    expect(t.title).toContain("25.0%");
    expect(t.legend).toContain("is the shop stat, a separate source");
  });

  test("level movement shows only when a prior week exists", () => {
    const first = toDeckData({ config: rc, facts: facts(), trending, insights, tiers: tiersFile() as any }).tiers!;
    expect(first.rows[1]![1]).toBe("2");
    const next = toDeckData({ config: rc, facts: facts(), trending, insights, tiers: tiersFile(1) as any }).tiers!;
    expect(next.rows[1]![1]).toBe("2 (+1)");
  });

  test("campaign display names come from the config", () => {
    expect(friendlyCampaign("Rest of PIDs - new", { "Rest of PIDs - new": "All other products" })).toBe("All other products");
    expect(friendlyCampaign("Mandelic Body Wash_1729742754012369302_20260301", { "mandelic body wash": "Mandelic Body Wash 500ml" })).toBe("Mandelic Body Wash 500ml");
    expect(friendlyCampaign("Mandelic Body Wash_1729742754012369302_20260301")).toBe("Mandelic Body Wash");
  });
});
