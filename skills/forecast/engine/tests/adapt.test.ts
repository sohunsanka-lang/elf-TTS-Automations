import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { adaptToKit, forecastMonths, lastYear, periodPlan, ProjectionConfigError, type ClientForecastConfig } from "../lib/forecast/adapt-kit.ts";
import type { PeerCaptureFile } from "../lib/forecast/model.ts";
import type { ForecastPull } from "../lib/forecast/pull.ts";

const read = <T>(p: string) => JSON.parse(readFileSync(join(import.meta.dir, p), "utf8")) as T;
const cfg = read<ClientForecastConfig>("../configs/forecast.example.json");
const pull = read<ForecastPull>("fixtures/example-brand.pull.json");
const peers = read<PeerCaptureFile>("fixtures/example-brand.peers.json");
const GOLDEN = join(import.meta.dir, "golden/example-brand.forecast-data.json");
const withCases = (rates: Partial<Record<"worst" | "base" | "best", number | null>>): ClientForecastConfig => ({
  ...cfg,
  projection: { ...cfg.projection, cases: Object.fromEntries(Object.entries(cfg.projection.cases).map(([k, c]) => [k, { ...c, growth: k in rates ? rates[k as "base"] : c.growth }])) as ClientForecastConfig["projection"]["cases"] },
});

describe("window plan", () => {
  test("the current month holds the day after the window end; booked days are counted", () => {
    const fm = forecastMonths("2026-09-27", 3);
    expect(fm.map((m) => [m.key, m.booked, m.from])).toEqual([["2026-09", 27, "2026-09-28"], ["2026-10", 0, "2026-10-01"], ["2026-11", 0, "2026-11-01"]]);
    expect(forecastMonths("2026-09-30", 1)[0]).toMatchObject({ key: "2026-10", booked: 0 });
  });
  test("last year's windows line up with the forecast months; Feb 29 maps to Feb 28", () => {
    const p = periodPlan("2026-09-27", 3, 14);
    expect(p.map((x) => `${x.key} ${x.from}..${x.to}`)).toEqual([
      "trailing 2026-09-14..2026-09-27",
      "ly-trailing 2025-09-14..2025-09-27",
      "ly-0 2025-09-28..2025-09-30",
      "ly-1 2025-10-01..2025-10-31",
      "ly-2 2025-11-01..2025-11-30",
    ]);
    expect(lastYear("2028-02-29")).toBe("2027-02-28");
  });
});

describe("adaptToKit on the example fixture", () => {
  const d = adaptToKit(cfg, pull, peers);
  const trailing = pull.periods.find((p) => p.key === "trailing")!;
  const rate = trailing.total_gmv / trailing.days;
  const sep = pull.months.at(-1)!;

  test("the current month is booked GMV plus the remaining days at the trailing rate (with last year's index)", () => {
    const cur = d.months.find((m) => m.next)!;
    expect(cur).toMatchObject({ label: "Sep", booked: sep.stats.total_gmv, steps: 0, bookedNote: "27 of 30 days booked" });
    const ly0 = d.yoy!.rows[0]!;
    expect(ly0.used).toBe(true);
    expect(cur.gross).toBeGreaterThan(sep.stats.total_gmv);
    expect(Math.abs(cur.gross - (sep.stats.total_gmv + 3 * rate * ly0.index!))).toBeLessThan(10);
  });

  test("actual months come first; the base scenario is the forecast path", () => {
    expect(d.months.filter((m) => m.actual).map((m) => m.label)).toEqual(["Jul", "Aug"]);
    expect(d.months.filter((m) => !m.actual).map((m) => m.steps)).toEqual([0, 1, 2]);
    const b = d.scenarios.find((s) => s.base)!;
    expect(b.perMonth).toEqual(d.months.filter((m) => !m.actual).map((m) => m.gross));
  });

  test("rates are derived: worst from own history, base holds, best = peer median; booked part is shared", () => {
    const [a, b, c] = d.scenarios;
    expect(b!.growth).toBe(0);
    expect(a!.growth!).toBeLessThanOrEqual(0);
    const latest = d.growthComps!.rows.at(-1)!;
    expect(c!.growth).toBeCloseTo(Math.min(0.25, Math.max(0, latest.median!)), 6);
    expect(a!.perMonth[0]).toBe(c!.perMonth[0]);
    expect(d.narrative.reasons[2]!.gap).toContain("scale-matched peers");
  });

  test("a rate in the config overrides that case and the page says so", () => {
    const o = adaptToKit(withCases({ base: 0.05 }), pull, peers);
    const b = o.scenarios.find((s) => s.base)!;
    expect(b.growth).toBe(0.05);
    expect(b.perMonth[0]).toBe(d.scenarios[1]!.perMonth[0]);
    expect(b.perMonth[1]!).toBeCloseTo(d.scenarios[1]!.perMonth[1]! * 1.05, -1);
    expect(o.assumptionNotes.find((n) => n.label === "Growth, base case")!.source).toStartWith("Set by the account team");
  });

  test("the legacy affiliateGrowth key is read as an override; nonAffiliateGrowth is refused", () => {
    const legacy = structuredClone(cfg) as ClientForecastConfig;
    (legacy.projection.cases.best as { affiliateGrowth?: number; growth?: number | null }) = { ...legacy.projection.cases.best, growth: undefined, affiliateGrowth: 0.12 };
    expect(adaptToKit(legacy, pull, peers).scenarios[2]!.growth).toBe(0.12);
    (legacy.projection.cases.best as unknown as Record<string, unknown>).nonAffiliateGrowth = 0.1;
    expect(() => adaptToKit(legacy, pull, peers)).toThrow(ProjectionConfigError);
  });

  test("without a peer capture the best case holds the run rate and there are no growth comps", () => {
    const n = adaptToKit({ ...cfg, peers: undefined }, pull, null);
    expect(n.growthComps).toBeUndefined();
    expect(n.scenarios[2]!.growth).toBe(0);
    expect(n.comps).toEqual([]);
  });

  test("GMV Max: spend in every month at the trailing pace; the fitted response is reported", () => {
    const fwd = d.paidLayer!.spend.slice(2);
    expect(fwd[1]).toBe(Math.round((trailing.ad_spend / trailing.days) * 31));
    expect(d.paidLayer!.response!.perDollar).toBeGreaterThan(1.5);
    expect(d.paidLayer!.response!.perDollar).toBeLessThan(3);
    expect(d.trend.every((t) => typeof t.adSpend === "number")).toBe(true);
  });

  test("a spend plan moves GMV by the fitted response", () => {
    const planned = adaptToKit({ ...cfg, projection: { ...cfg.projection, gmvMaxPlan: [null, 20000, null] } }, pull, peers);
    const extra = 20000 - d.paidLayer!.spend[3]!;
    const k = planned.paidLayer!.response!.perDollar;
    expect(planned.months[3]!.gross - d.months[3]!.gross).toBeGreaterThan(0);
    expect(Math.abs(planned.months[3]!.gross - d.months[3]!.gross - extra * k)).toBeLessThan(extra * k * 0.5 + 1);
    expect(planned.months[4]!.gross).toBe(d.months[4]!.gross);
  });

  test("last year's index is not used inside the launch ramp or when the pull is too short to tell", () => {
    const short = { ...pull, months: pull.months.slice(-13) };
    const s = adaptToKit(cfg, short as ForecastPull, peers);
    expect(s.yoy!.rows.every((r) => !r.used)).toBe(true);
    expect(s.yoy!.rows[0]!.note).toContain("historyMonths");
    const ramp = { ...pull, months: pull.months.map((m) => (m.key < "2025-06" ? { ...m, stats: { ...m.stats, total_gmv: 10 } } : m)) };
    const r = adaptToKit(cfg, ramp as ForecastPull, peers);
    expect(r.yoy!.rows[0]!.used).toBe(false);
    expect(r.yoy!.rows[0]!.note).toContain("inside the ramp");
  });

  test("overrides that put the cases out of order are refused", () => {
    expect(() => adaptToKit(withCases({ base: 0.3 }), pull, peers)).toThrow(/worst ≤ base ≤ best/);
    expect(() => adaptToKit(withCases({ worst: 0.1, base: 0, best: 0.2 }), pull, peers)).toThrow(ProjectionConfigError);
    expect(adaptToKit(withCases({ worst: -0.05, base: 0.02, best: 0.1 }), pull, peers).scenarios.map((s) => s.growth)).toEqual([-0.05, 0.02, 0.1]);
  });

  test("a seasonality value in the config wins over last year's index", () => {
    const s = adaptToKit({ ...cfg, projection: { ...cfg.projection, seasonality: [null, 1, 1] } }, pull, peers);
    expect(s.yoy!.rows.map((r) => r.used)).toEqual([true, false, false]);
    expect(s.yoy!.rows[1]!.note).toContain("the account team set 1.00x");
    expect(s.months[3]!.gross).toBe(Math.round(rate * 31));
  });

  test("the next-$1,000 value is the marginal response at the current month's pace", () => {
    const r = d.paidLayer!.response!;
    expect(r.marginalPerDollar).toBeGreaterThan(0);
    expect(r.marginalPerDollar!).toBeLessThanOrEqual(r.perDollar);
  });

  test("a saved run-rate window that no longer matches trailingDays is refused", () => {
    expect(() => adaptToKit({ ...cfg, projection: { ...cfg.projection, trailingDays: 30 } }, pull, peers)).toThrow(/Run `pull` again/);
  });

  test("the trend table holds settled months only", () => {
    expect(d.trend.map((t) => t.label)).not.toContain("Sep");
    expect(d.trend.at(-1)!.label).toBe("Aug");
  });

  test("placeholders are labelled; implied cohort rows restate the base case", () => {
    expect(d.assumptionNotes.find((n) => n.label === "Product cost")!.source).toStartWith("Placeholder:");
    const implied = d.cohort.filter((r) => r.m.endsWith("(implied)"));
    expect(implied.length).toBe(3);
    expect(implied.every((r) => r.ret === null && r.neu === null)).toBe(true);
  });

  test("a pull without run-rate windows is refused with the fix", () => {
    expect(() => adaptToKit(cfg, { ...pull, periods: [] }, peers)).toThrow(/Run `pull` again/);
  });

  test("golden: the page data is byte-stable (regenerate with UPDATE_GOLDEN=1)", () => {
    const body = JSON.stringify(d, null, 2) + "\n";
    if (process.env.UPDATE_GOLDEN || !existsSync(GOLDEN)) writeFileSync(GOLDEN, body);
    expect(body).toBe(readFileSync(GOLDEN, "utf8"));
  });
});

// The sensitivity grid is computed by the page, the cards from the engine's lines. They must agree.
const kitRoot = [process.env.REPORT_KIT_DIR, join(import.meta.dir, "../../../../lib/report-kit")].find((p) => p && existsSync(join(p, "kit", "page.ts")));
describe.skipIf(!kitRoot)("kit render", () => {
  test("the base scenario card equals the grid cell marked B", async () => {
    const { renderPage } = await import(join(kitRoot!, "kit", "page.ts"));
    const { pageByName } = await import(join(kitRoot!, "pages", "index.ts"));
    for (const c of [cfg, withCases({ base: 0.05 })]) {
      const html: string = renderPage(pageByName("forecast"), adaptToKit(c, pull, peers));
      const cell = html.match(/<td class="num strong[^"]*">\(?([^<(]+?)\)? <span class="muted">(?:[A-C]\/)*B(?:\/[A-C])*<\/span>/)?.[1];
      expect(cell).toBeTruthy();
      const card = html.match(/<div class="lbl">B · Base case<\/div><div class="num"[^>]*>([^<]+)</)?.[1];
      expect(cell).toBe(card);
    }
  });
});
