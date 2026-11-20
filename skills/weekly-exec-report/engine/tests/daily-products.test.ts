import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { daysOf, lastDays, type DailySeries, type StatRow } from "../lib/cruva/endpoints.ts";
import { fetchProductImage, imageKind, ogImage, productImageFile, productImageUri } from "../lib/media/product-images.ts";
import { adsStaleOf, checkDaily } from "../weekly-exec-report.ts";
import { toDeckData } from "../deck.ts";
import { facts as fixtureFacts, rc } from "./fixture.ts";
const loadFixture = () => ({ config: rc, facts: fixtureFacts() });

// The og:image tag as the Naturium product page served it on 2026-11-10, verbatim (product 1732605114296013206).
const PDP_TAG = `<meta data-react-helmet="true" property="og:image" content="https://p16-oec-general.ttcdn-us.com/tos-alisg-i-aphluv4xwc-sg/7582ab764cdce602aa5d90a5909e190a~tplv-fhlh96nyum-crop-webp:800:800.webp?dr=12190&amp;t=555f072d&amp;ps=933b5bde&amp;shp=c940a200&amp;shcp=9b759fb9&amp;idc=useast5&amp;from=3376456192"/>`;

const stat = (key: string, total: number): StatRow => ({ key, title: key, total_count: total, percent_change: 0 }) as unknown as StatRow;
const statsW = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, stat(k, v)])) as any;

describe("daily series", () => {
  test("daysOf lists every day, inclusive", () => {
    expect(daysOf({ from: "2026-10-30", to: "2026-11-02" })).toEqual(["2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02"]);
    expect(daysOf({ from: "2026-10-12", to: "2026-11-08" })).toHaveLength(28);
  });
  test("lastDays sums the tail, nulls as 0", () => {
    expect(lastDays([1, 2, null, 4], 2)).toBe(4);
    expect(lastDays(undefined, 7)).toBe(0);
  });
  const series = (v: number) => Array.from({ length: 28 }, (_, i) => (i >= 21 ? v : 1));
  const d: DailySeries = {
    dates: daysOf({ from: "2026-10-12", to: "2026-11-08" }),
    series: { total_gmv: series(100), affiliate_gmv: series(50), videos_posted: series(10), ad_spend: series(5), distinct_creators: series(40), total_units_sold: series(3), video_views: series(1000), first_time_posters: series(2), samples_shipped: series(4), daily_active_affiliates: series(30) },
    totals: {},
  };
  const weekOk = { total_gmv: 700, affiliate_gmv: 350, videos_posted: 70, ad_spend: 35, total_units_sold: 21, video_views: 7000, first_time_posters: 14, samples_shipped: 28, distinct_creators: 999, daily_active_affiliates: 150 };
  test("the last 7 days must add up to the week totals (Naturium matched to the cent on 2026-11-10)", () => {
    const c = checkDaily(d, statsW(weekOk));
    // distinct_creators and daily_active_affiliates are per day, never summed (Naturium W: 328 summed vs 210 distinct)
    expect(c.map((x) => x.key)).toEqual(["total_gmv", "affiliate_gmv", "videos_posted", "ad_spend", "total_units_sold", "video_views", "first_time_posters", "samples_shipped"]);
    expect(c.every((x) => x.diffPct === 0)).toBe(true);
  });
  test("a series that does not describe the week fails the run", () => {
    expect(() => checkDaily(d, statsW({ ...weekOk, total_gmv: 900 }))).toThrow(/total_gmv/);
    expect(() => checkDaily(d, statsW({ ...weekOk, samples_shipped: 50 }))).toThrow(/samples_shipped/);
  });
});

describe("stalled GMV Max feed", () => {
  const dates = daysOf({ from: "2026-10-12", to: "2026-11-08" });
  // Naturium's real daily ad_spend for these 28 days, read 2026-11-10: spend stops after Nov 2 with 6 campaigns enabled
  const naturium = [2003.52, 3160.41, 3735.88, 4232.51, 4122.06, 3881.2, 2702.12, 2248.19, 3089.9, 2867.83, 3168.08, 3711.16, 2925.53, 2661.06, 2587.11, 2557.23, 3233.61, 3232.8, 2373, 2221.81, 2292.14, 996.91, 0, 0, 0, 0, 0, 0];
  test("enabled campaigns with zero spend at the end of the week read as a stall", () => {
    expect(adsStaleOf(dates, naturium, 21, 6)).toEqual({ lastSpendDay: "2026-11-02", zeroDays: 6, enabled: 6 });
  });
  test("missing rows at the end count as zero: a feed can stall by dropping rows", () => {
    const dropped = naturium.map((v, i) => (i >= 22 ? null : v));
    expect(adsStaleOf(dates, dropped, 21, 6)).toEqual({ lastSpendDay: "2026-11-02", zeroDays: 6, enabled: 6 });
  });
  test("no stall when campaigns are off, the gap is short, or spend never started", () => {
    expect(adsStaleOf(dates, naturium, 21, 0)).toBeNull();
    expect(adsStaleOf(dates, [...naturium.slice(0, 26), 0, 0].map((v, i) => (i < 26 ? v || 100 : v)), 21, 6)).toBeNull();
    expect(adsStaleOf(dates, dates.map(() => 0), 21, 6)).toBeNull();
    expect(adsStaleOf(dates, dates.map(() => 500), 21, 6)).toBeNull();
  });
});

describe("product photos", () => {
  test("og:image is read from the real tag, entities decoded", () => {
    const u = ogImage(`<html><head>${PDP_TAG}</head></html>`);
    expect(u).toStartWith("https://p16-oec-general.ttcdn-us.com/");
    expect(u).toContain("crop-webp:800:800.webp?dr=12190&t=555f072d&ps=");
    expect(u).not.toContain("&amp;");
    expect(ogImage("<html><head><title>x</title></head></html>")).toBeNull();
  });
  test("only webp, jpeg and png bytes count as a photo", () => {
    expect(imageKind(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0]))).toBe("webp");
    expect(imageKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpg");
    expect(imageKind(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe("png");
    expect(imageKind(new TextEncoder().encode("<!doctype html><html>"))).toBeNull();
  });
  test("fetch saves a valid image and refuses a page with no og:image or a non-image", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pimg-"));
    const webp = new Uint8Array(6000);
    webp.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    const ok = (async (u: string) => (String(u).includes("shop.tiktok.com") ? new Response(`<head>${PDP_TAG}</head>`) : new Response(webp))) as unknown as typeof fetch;
    const r = await fetchProductImage("1732605114296013206", dir, ok);
    expect(r.ok).toBe(true);
    expect(productImageFile(dir, "1732605114296013206")).toEndWith("1732605114296013206.webp");
    expect(productImageUri(dir, "1732605114296013206")).toStartWith("data:image/webp;base64,");
    expect(productImageUri(dir, "1729742754012369302")).toBeUndefined();
    const noTag = (async () => new Response("<head></head>")) as unknown as typeof fetch;
    expect((await fetchProductImage("1729742754012369302", dir, noTag)).note).toMatch(/no og:image/);
    const html = (async (u: string) => (String(u).includes("shop.tiktok.com") ? new Response(`<head>${PDP_TAG}</head>`) : new Response("<html>".repeat(2000)))) as unknown as typeof fetch;
    expect((await fetchProductImage("1729742754012369302", dir, html)).note).toMatch(/not a webp/);
    expect((await fetchProductImage("../etc", dir, ok)).ok).toBe(false);
  });
});

describe("deck mapping", () => {
  test("facts without daily or productBoard keep the old slides", () => {
    const { config, facts } = loadFixture();
    const d = toDeckData({ config, facts, trending: null, insights: null });
    expect(d.daily).toBeNull();
    expect(d.productBoard).toBeNull();
  });
  test("the board lists every top product, with or without a video, and strips the brand prefix", () => {
    const { config, facts } = loadFixture();
    const daily = Array.from({ length: 28 }, (_, i) => i);
    const f = {
      ...facts,
      daily: { dates: daysOf({ from: "2026-10-12", to: "2026-11-08" }), highlightFrom: 21, series: { total_gmv: daily, affiliate_gmv: daily }, check: [] },
      productBoard: [
        { id: "1", name: `${config.brand} The Glow Getter Bundle`, price: 82, gmv: 5119.14, gmvP: 4876.62, units: 99, unitsP: 92, affiliateShare: 45.2, adSpend: 293.92, adRoi: 1.64, daily },
        { id: "2", name: "Body Wash", price: null, gmv: 2268.54, gmvP: null, units: 166, unitsP: null, affiliateShare: null, adSpend: null, adRoi: null, daily },
      ],
    };
    const d = toDeckData({ config, facts: f as any, trending: null, insights: null, productImageOf: (id) => (id === "1" ? "data:image/webp;base64,AAAA" : undefined) });
    expect(d.productBoard!.rows).toHaveLength(2);
    expect(d.productBoard!.rows[0]!.name).toBe("The Glow Getter Bundle");
    expect(d.productBoard!.rows[0]!.image).toStartWith("data:image/webp");
    expect(d.productBoard!.rows[1]!.image).toBeUndefined();
    expect(d.productBoard!.rows[1]!.cells[3]).toEqual({ value: "None", note: "no GMV Max spend" });
    expect(d.productBoard!.title).toBe("Top 2 products, $7.4K GMV this week");
    expect(d.daily!.title).toMatch(/the best day this week$/);
    expect(d.daily!.title).toContain("Sun Nov 8"); // the last day holds the peak in this series
  });
  test("a stalled ad feed drops week-over-week ad changes and cuts the zeros out of the ad line", () => {
    const { config, facts } = loadFixture();
    if (!facts.ads.detail || !facts.working.ads?.enough) return; // fixture without GMV Max patterns
    const dates = daysOf({ from: "2026-10-12", to: "2026-11-08" });
    const spend = dates.map((_, i) => (i <= 21 ? 1000 : 0));
    const f = { ...facts, daily: { dates, highlightFrom: 21, series: { total_gmv: spend, affiliate_gmv: spend, ad_spend: spend, videos_posted: spend, daily_active_affiliates: spend, first_time_posters: spend }, check: [], adRevenue: spend.map((v) => v * 2), adsStale: { lastSpendDay: "2026-11-02", zeroDays: 6, enabled: 6 } } };
    const d = toDeckData({ config, facts: f as any, trending: null, insights: null });
    expect(d.ads!.kpis.every((k) => k.delta == null)).toBe(true);
    expect(d.ads!.kpis[0]!.note).toBe("none reported after Nov 2");
    const t = d.workingAds!.trend!;
    expect(t.note).toBe("no spend reported after Nov 2");
    expect(t.series[0]!.values.slice(22).every((v) => v == null)).toBe(true);
    expect(t.series[0]!.values[21]).toBe(1000);
    expect(d.workingAds!.hooks.length).toBeLessThanOrEqual(2);
  });
});
