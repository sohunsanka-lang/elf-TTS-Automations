import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { derive, pctDelta, type Calibration, type RawPulls } from "./derive.ts";
import { fetchSampleFunnel, fetchShopStats, fetchTopVideos, type ClientConfig } from "./cruva-weekly.ts";
import { renderMarkdown, renderSlack } from "./markdown.ts";
import { renderHtml } from "./render.ts";
import { copyLint, heroTitle, nextMoves, titleLint } from "./rules.ts";
import { weeklyWindows } from "./windows.ts";
import { SchemaDriftError } from "./api-guard.ts";

const ENGINE = join(import.meta.dir, "..");
const CAL = JSON.parse(readFileSync(join(ENGINE, "config.example.json"), "utf8")) as Calibration;
const FIXTURE = JSON.parse(readFileSync(join(ENGINE, "..", "tests", "fixtures", "alpine-usa.json"), "utf8")) as RawPulls;
const O = { notes: [], minWindowVideos: CAL.min_window_videos };
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

function setStat(raw: RawPulls, key: string, cur: number, delta: number | null) {
  const r = raw.stats.current.find((s) => s.key === key)!;
  r.total_count = cur;
  r.percent_change = delta;
}

// --------------------------------------------------------------------------- //
describe("weeklyWindows", () => {
  test("current = the 7 days ending the day before the run date; prior abuts it", () => {
    const W = weeklyWindows("2026-09-24");
    expect(W.current).toEqual({ from: "2026-09-17", to: "2026-09-23" });
    expect(W.prior).toEqual({ from: "2026-09-10", to: "2026-09-16" });
  });
  test("crosses a month and a year boundary", () => {
    expect(weeklyWindows("2027-01-03").current).toEqual({ from: "2026-12-27", to: "2027-01-02" });
  });
  test("rejects a malformed or impossible date", () => {
    expect(() => weeklyWindows("2026-9-24")).toThrow();
    expect(() => weeklyWindows("2026-02-30")).toThrow();
  });
});

// --------------------------------------------------------------------------- //
describe("derive", () => {
  const m = derive(FIXTURE, CAL, 5);

  test("every frozen stat key becomes a line, in order", () => {
    expect(m.stats.map((s) => s.key)).toEqual(CAL.stat_keys);
  });
  test("WoW is the vendor-supplied percent_change, not recomputed", () => {
    const aff = m.stats.find((s) => s.key === "affiliate_gmv")!;
    const src = FIXTURE.stats.current.find((s) => s.key === "affiliate_gmv")!;
    expect(aff.delta).toBe(src.percent_change);
  });
  test("a null percent_change stays null (rendered n/a, never 0%)", () => {
    const raw = clone(FIXTURE);
    setStat(raw, "replies", 5, null);
    expect(derive(raw, CAL).stats.find((s) => s.key === "replies")!.delta).toBeNull();
  });
  test("flags total_gmv < affiliate_gmv without correcting either", () => {
    const raw = clone(FIXTURE);
    setStat(raw, "affiliate_gmv", 100, 1);
    setStat(raw, "total_gmv", 50, 1);
    const d = derive(raw, CAL);
    expect(d.totalBelowAffiliate).toBe(true);
    expect(d.stats.find((s) => s.key === "total_gmv")!.cur).toBe(50);
    setStat(raw, "total_gmv", 150, 1);
    expect(derive(raw, CAL).totalBelowAffiliate).toBe(false);
  });
  test("funnel WoW is computed from the two pulls; post rate = posted / approved", () => {
    const appr = m.funnel.lines.find((l) => l.stage === "approved")!;
    expect(appr.delta).toBeCloseTo(pctDelta(appr.cur, appr.prior)!, 10);
    const posted = m.funnel.lines.find((l) => l.stage === "posted")!.cur;
    expect(m.funnel.postRate.cur).toBeCloseTo(posted / appr.cur, 10);
  });
  test("pctDelta is null on a zero or missing prior", () => {
    expect(pctDelta(5, 0)).toBeNull();
    expect(pctDelta(5, null)).toBeNull();
    expect(pctDelta(110, 100)).toBeCloseTo(10, 10);
  });
  test("top videos: window basis filters by post_time and computes a share", () => {
    expect(m.videos.basis).toBe("window");
    for (const v of m.videos.top) expect(v.posted! >= "2026-09-17" && v.posted! <= "2026-09-23").toBe(true);
    expect(m.videos.top.length).toBe(5);
    expect(m.videos.topShare).not.toBeNull();
  });
  test("top videos: too few in-window posts falls back to LIFE and drops the share", () => {
    const raw = clone(FIXTURE);
    raw.videos = raw.videos.map((v) => ({ ...v, posted: "2025-01-01" }));
    const d = derive(raw, CAL, 5);
    expect(d.videos.basis).toBe("life");
    expect(d.videos.topShare).toBeNull();
    expect(d.videos.top[0]!.gmv).toBe(Math.max(...raw.videos.map((v) => v.gmv)));
  });
  test("a stat missing from the pull is an error", () => {
    const raw = clone(FIXTURE);
    raw.stats.current = raw.stats.current.filter((s) => s.key !== "gpm");
    expect(() => derive(raw, CAL)).toThrow(/gpm/);
  });
});

// --------------------------------------------------------------------------- //
describe("rules", () => {
  test("the fixture fires follow-through, outreach copy, then efficiency (computed basis), in priority order", () => {
    const moves = nextMoves(derive(FIXTURE, CAL), CAL);
    expect(moves.map((x) => x.id)).toEqual(["follow_through", "outreach_copy", "efficiency"]);
  });
  test("every move is number-led, cites its trigger, and passes the lints", () => {
    const moves = nextMoves(derive(FIXTURE, CAL), CAL);
    expect(titleLint(moves)).toEqual([]);
    for (const mv of moves) {
      expect(/\d/.test(mv.trigger)).toBe(true);
      expect(copyLint(`${mv.title} ${mv.trigger} ${mv.action}`)).toEqual([]);
    }
  });
  test("never more than max_moves, and nothing fires on a quiet week", () => {
    const raw = clone(FIXTURE);
    // all six triggers on
    setStat(raw, "affiliate_gmv", 50000, 60);
    setStat(raw, "gpm", 10, -30);
    setStat(raw, "video_views", 9e6, 40);
    raw.videos = raw.videos.map((v, i) => (i === 0 ? { ...v, ad_spend: 0 } : v));
    expect(nextMoves(derive(raw, CAL), CAL).length).toBe(3);
    // all off
    const q = clone(FIXTURE);
    q.funnel.prior = clone(q.funnel.current);
    setStat(q, "reply_ratio", 25, 0);
    setStat(q, "affiliate_gmv", 100000, 1);
    setStat(q, "gpm", 1e6, 0);
    expect(nextMoves(derive(q, CAL), CAL)).toEqual([]);
  });
  test("boost fires on a $0-ad-spend top video beating the shop's GMV per 1K views", () => {
    const raw = clone(FIXTURE);
    raw.videos = raw.videos.map((v) => ({ ...v, ad_spend: v.handle === "carunmyy7h" ? 0 : v.ad_spend }));
    const mv = nextMoves(derive(raw, { ...CAL, max_moves: 6 }), { ...CAL, max_moves: 6 }).find((x) => x.id === "boost");
    expect(mv?.title).toContain("@carunmyy7h");
    expect(titleLint([mv!])).toEqual([]);
  });
  test("copyLint catches em-dash, X-not-Y and vendor names", () => {
    expect(copyLint("sales rose — a lot")).toContain("em-dash");
    expect(copyLint("This is conversion, not volume")).toContain("X, not Y");
    expect(copyLint("pulled from Cruva")).toContain('vendor name "Cruva"');
    expect(copyLint("Affiliate GMV rose 7.7% to $29,775")).toEqual([]);
  });
  test("titleLint rejects a title that is not number-led", () => {
    expect(titleLint([{ id: "momentum", title: "Sales are up a lot", trigger: "1", action: "x" }])).toHaveLength(1);
  });
  test("hero title is number-led", () => {
    expect(heroTitle(derive(FIXTURE, CAL))).toMatch(/^\$\d/);
  });
});

// --------------------------------------------------------------------------- //
describe("markdown + slack", () => {
  const m = derive(FIXTURE, CAL);
  const moves = nextMoves(m, CAL);
  const md = renderMarkdown(m, moves, O);
  const slack = renderSlack(m, moves, "clients/alpine-usa/reports/weekly-client-report-2026-09-24.md");

  test("slack is at most 5 lines, no pipes, no em-dash, no vendor name", () => {
    expect(slack.trimEnd().split("\n").length).toBeLessThanOrEqual(5);
    expect(slack.includes("|")).toBe(false);
    expect(slack.includes("—")).toBe(false);
    expect(copyLint(slack)).toEqual([]);
  });
  test("slack carries the brand, affiliate GMV with WoW, the first move and the report path", () => {
    expect(slack).toContain("Alpine USA");
    expect(slack).toContain("Affiliate GMV $");
    expect(slack).toContain(`First move: ${moves[0]!.title}`);
    expect(slack).toContain("weekly-client-report-2026-09-24.md");
  });
  test("slack stays pipe-free even when a title carries one", () => {
    const s = renderSlack(m, [{ ...moves[0]!, title: "5 a|b" }], "x.md");
    expect(s.includes("|")).toBe(false);
  });
  test("md twin has every section, no em-dash, no NaN/undefined", () => {
    for (const h of ["## Scorecard", "## The read", "## Headline numbers", "## Creator sample funnel", "## Top 5 videos", "## Next moves", "## Method"]) {
      expect(md).toContain(h);
    }
    expect(copyLint(md)).toEqual([]);
    expect(/NaN|undefined|Infinity/.test(md)).toBe(false);
  });
  test("html is deterministic and carries no vendor name in visible text", () => {
    const a = renderHtml(m, moves, O), b = renderHtml(m, moves, O);
    expect(a).toBe(b);
    const text = a.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ");
    expect(copyLint(text)).toEqual([]);
    expect(/NaN|undefined/.test(text)).toBe(false);
  });
});

// --------------------------------------------------------------------------- //
describe("api client + api-guard", () => {
  const W = { from: "2026-09-17", to: "2026-09-23" };
  const fake = (routes: Record<string, (body: any) => { status: number; json: unknown }>): ClientConfig => ({
    apiKey: "test", shopId: "shop", throttleMs: 0,
    fetcher: (async (url: string, init: any) => {
      const path = String(url).replace(/^.*\/v1/, "");
      const h = routes[path];
      if (!h) return new Response("not found", { status: 404 });
      const r = h(JSON.parse(init.body));
      return new Response(JSON.stringify(r.json), { status: r.status });
    }) as unknown as typeof fetch,
  });

  test("an unrecognised stats envelope throws SchemaDriftError", async () => {
    const cfg = fake({ "/shop/stats": () => ({ status: 200, json: { data: { rows: [] } } }) });
    await expect(fetchShopStats(cfg, W, ["affiliate_gmv"])).rejects.toBeInstanceOf(SchemaDriftError);
  });
  test("a stat row missing total_count throws SchemaDriftError", async () => {
    const cfg = fake({ "/shop/stats": () => ({ status: 200, json: { data: { stats: [{ key: "affiliate_gmv" }] } } }) });
    await expect(fetchShopStats(cfg, W, ["affiliate_gmv"])).rejects.toBeInstanceOf(SchemaDriftError);
  });
  test("a requested key absent from the response throws", async () => {
    const cfg = fake({ "/shop/stats": () => ({ status: 200, json: { data: { stats: [{ key: "affiliate_gmv", total_count: 1, percent_change: 2 }] } } }) });
    await expect(fetchShopStats(cfg, W, ["affiliate_gmv", "gpm"])).rejects.toBeInstanceOf(SchemaDriftError);
  });
  test("a 400 on stats is a hard failure", async () => {
    const cfg = fake({ "/shop/stats": () => ({ status: 400, json: { error: "Invalid stat keys" } }) });
    await expect(fetchShopStats(cfg, W, ["nope"])).rejects.toThrow(/HTTP 400/);
  });
  test("a video row missing gmv throws SchemaDriftError", async () => {
    const cfg = fake({ "/timeseries/videos": () => ({ status: 200, json: { data: [{ handle: "a", views: 1, post_time: "09/17/2026" }] } }) });
    await expect(fetchTopVideos(cfg, W)).rejects.toBeInstanceOf(SchemaDriftError);
  });
  test("funnel 404 falls back to counting the sample request list in the window", async () => {
    const rows = [
      { status: "Posted", timestamp: "2026-09-18T01:00:00", sample_approved: "x", sample_shipped: "x", sample_received: "x", sample_posted: "x" },
      { status: "Shipped", timestamp: "2026-09-19T01:00:00", sample_approved: "x", sample_shipped: "x", sample_received: null, sample_posted: null },
      { status: "To Review", timestamp: "2026-09-20T01:00:00", sample_approved: null, sample_shipped: null, sample_received: null, sample_posted: null },
      { status: "Posted", timestamp: "2026-08-01T01:00:00", sample_approved: "x", sample_shipped: "x", sample_received: "x", sample_posted: "x" },
    ];
    const cfg = fake({ "/affiliate/samples/list": () => ({ status: 200, json: { data: { results: rows, has_more: false } } }) });
    const f = await fetchSampleFunnel(cfg, W);
    expect(f.source).toBe("list");
    expect(f.stages.map((s) => [s.stage, s.count])).toEqual([["requested", 3], ["approved", 2], ["shipped", 2], ["delivered", 1], ["posted", 1]]);
  });
  test("funnel non-404 errors are not swallowed", async () => {
    const cfg = fake({ "/affiliate/samples/funnel": () => ({ status: 500, json: {} }) });
    await expect(fetchSampleFunnel(cfg, W)).rejects.toThrow(/HTTP 500/);
  });
  test("a 429 is retried", async () => {
    let n = 0;
    const cfg = fake({ "/shop/stats": () => (++n === 1 ? { status: 429, json: {} } : { status: 200, json: { data: { stats: [{ key: "gpm", total_count: 1, percent_change: null }] } } }) });
    const r = await fetchShopStats(cfg, W, ["gpm"]);
    expect(n).toBe(2);
    expect(r[0]!.percent_change).toBeNull();
  });
});

// --------------------------------------------------------------------------- //
describe("source-averaged stats vs computed GMV per 1K views", () => {
  const m = derive(FIXTURE, CAL);
  const aff = m.stats.find((s) => s.key === "affiliate_gmv")!;
  const views = m.stats.find((s) => s.key === "video_views")!;

  test("computed gpm = affiliate GMV / views x 1000, both weeks", () => {
    expect(m.computedGpm.cur).toBeCloseTo((aff.cur / views.cur) * 1000, 10);
    expect(m.computedGpm.prior).toBeCloseTo((aff.prior! / views.prior!) * 1000, 10);
    expect(m.computedGpm.delta).toBeCloseTo(pctDelta(m.computedGpm.cur, m.computedGpm.prior)!, 10);
  });
  test("the source gpm differs from the computed one on this shop (why the footnote exists)", () => {
    const src = m.stats.find((s) => s.key === "gpm")!.cur;
    expect(Math.abs(src - m.computedGpm.cur!)).toBeGreaterThan(1);
  });
  test("md and html footnote gpm and avg_gmv_per_video as (2), and the read never quotes the source gpm", () => {
    const moves = nextMoves(m, CAL);
    const md = renderMarkdown(m, moves, O);
    expect(md).toContain("| GMV per 1K views (2) |");
    expect(md).toContain("| GMV per video (2) |");
    expect(md).toContain("(2) Returned by the source on its own averaging basis");
    expect(md).not.toContain("| GMV per sample delivered (2)");
    const read = md.split("## The read")[1]!.split("##")[0]!;
    expect(read).not.toContain("$58.60");
    expect(read).toContain("computed from those totals");
    const html = renderHtml(m, moves, O);
    expect((html.match(/<sup>2<\/sup>/g) ?? []).length).toBe(3);
  });
  test("biggest mover never picks a source-averaged stat", () => {
    const raw = clone(FIXTURE);
    setStat(raw, "avg_gmv_per_video", 1, 999);
    expect(derive(raw, CAL).biggestMover!.key).not.toBe("avg_gmv_per_video");
  });
  test("boost compares a video's GMV/1K against the COMPUTED window figure", () => {
    const raw = clone(FIXTURE);
    // A $0-spend video between the computed bar (~3.70) and the source gpm (58.6) must qualify.
    const bar = derive(raw, CAL).computedGpm.cur!;
    raw.videos = raw.videos.map((v, i) => (i === 0 ? { ...v, ad_spend: 0, gmv: bar * 10, views: 1000 * 5, posted: "2026-09-18" } : v));
    const d = derive(raw, { ...CAL, max_moves: 6 }, 100);
    const v = d.videos.top.find((x) => x.ad_spend === 0)!;
    expect(v.gmvPer1k!).toBeGreaterThan(bar);
    expect(v.gmvPer1k!).toBeLessThan(58.6);
    expect(nextMoves(d, { ...CAL, max_moves: 6 }).some((x) => x.id === "boost")).toBe(true);
  });
});
