import { describe, expect, test } from "bun:test";
import { compPairs, fitGmvMax, growthComps, matrixPeers, project, RATE_CLAMP, scenarioRates, spendDelta, yoyComp, type PeerCapture, type SpendPoint } from "../lib/forecast/model.ts";

const line = (organic: number, k: number, spends: number[]): SpendPoint[] =>
  spends.map((s, i) => ({ label: `m${i}`, days: 30, gross: (organic + k * s) * 30, adSpend: s * 30, adRevenue: s * 30 * 3 }));

describe("fitGmvMax", () => {
  test("recovers a known line", () => {
    const fit = fitGmvMax(line(2000, 1.8, [1000, 2000, 2500, 4000, 3000]));
    expect(fit.k).toBeCloseTo(1.8, 6);
    expect(fit.organicPerDay).toBeCloseTo(2000, 4);
    expect(fit.r2).toBeCloseTo(1, 6);
    expect(fit.maxSpendPerDay).toBe(4000);
  });
  test("needs four months", () => {
    const fit = fitGmvMax(line(2000, 1.8, [1000, 2000, 3000]));
    expect(fit.k).toBeNull();
    expect(fit.reason).toContain("4");
  });
  test("caps k at the attributed ROAS", () => {
    const fit = fitGmvMax(line(1000, 5, [1000, 2000, 2500, 4000]));
    expect(fit.k).toBe(3);
    expect(fit.capped).toBe(true);
  });
  test("rejects a noisy relationship", () => {
    const pts: SpendPoint[] = [1000, 2000, 3000, 4000].map((s, i) => ({ label: `m${i}`, days: 30, gross: [9, 3, 8, 2][i]! * 1e4 * 30, adSpend: s * 30 }));
    expect(fitGmvMax(pts).k).toBeNull();
  });
});

describe("spendDelta", () => {
  const fit = fitGmvMax(line(2000, 2, [1000, 2000, 3000, 4000]));
  test("linear inside the measured range", () => {
    expect(spendDelta(fit, 10, 2000, 3000)).toBeCloseTo(10 * 2 * 1000, 6);
  });
  test("half the response above the highest measured month", () => {
    expect(spendDelta(fit, 10, 4000, 5000)).toBeCloseTo(10 * 1 * 1000, 6);
  });
  test("zero when the fit is unusable", () => {
    expect(spendDelta(fitGmvMax([]), 10, 0, 5000)).toBe(0);
  });
});

describe("project", () => {
  const fit = fitGmvMax(line(2000, 2, [1000, 2000, 3000, 4000]));
  const base = {
    current: { label: "Nov", days: 30, daysBooked: 25, mtdGross: 240_000, mtdSpend: 80_000, planSpendRemaining: null, seasonal: 1 },
    trailing: { days: 7, gross: 7 * 12_000, spend: 7 * 4_000 },
    forward: [{ label: "Dec", days: 31, seasonal: 1, planSpend: null }, { label: "Jan", days: 31, seasonal: 1, planSpend: null }],
    fit,
    rates: { down: -0.1, base: 0, up: 0.2 },
  };
  test("current month = booked + remaining days at the trailing rate", () => {
    const p = project(base);
    expect(p.months[0]!.gross).toBeCloseTo(240_000 + 5 * 12_000, 6);
    expect(p.months[0]!.adSpend).toBeCloseTo(80_000 + 5 * 4_000, 6);
  });
  test("base holds the run rate; a spend plan moves GMV by k", () => {
    // Trailing spend 3,000/day sits inside the fitted range (max 4,000/day), so the extra spend earns the full k.
    const p = project({ ...base, trailing: { days: 7, gross: 7 * 12_000, spend: 7 * 3_000 }, forward: [{ label: "Dec", days: 31, seasonal: 1, planSpend: 31 * 3_000 + 10_000 }] });
    expect(p.months[1]!.gross).toBeCloseTo(31 * 12_000 + 2 * 10_000, 6);
    expect(p.months[1]!.spendEffect).toBeCloseTo(20_000, 6);
  });
  test("booked GMV is identical in every scenario", () => {
    const p = project(base);
    expect(p.scenarios.down[0]).toBe(p.scenarios.up[0]);
    expect(p.scenarios.down[1]!).toBeLessThan(p.scenarios.base[1]!);
    expect(p.scenarios.up[1]!).toBeGreaterThan(p.scenarios.base[1]!);
  });
  test("rates are used as given; forward months compound from the first", () => {
    const p = project({ ...base, rates: { down: -0.4, base: 0.05, up: 0.4 } });
    expect(p.months[1]!.gross).toBeCloseTo(31 * 12_000 * 1.05, 6);
    expect(p.months[2]!.gross).toBeCloseTo(31 * 12_000 * 1.05 ** 2, 6);
    expect(p.months.map((m) => m.steps)).toEqual([0, 1, 2]);
    expect(p.scenarios.up[2]! / p.scenarios.base[2]!).toBeCloseTo((1.4 / 1.05) ** 2, 6);
  });
  test("starting on the 1st projects the whole month", () => {
    const p = project({ ...base, current: { ...base.current, daysBooked: 0, mtdGross: 0, mtdSpend: 0 } });
    expect(p.months[0]!.gross).toBeCloseTo(30 * 12_000, 6);
  });
  test("a spend cut never takes the current month below what is booked", () => {
    // 5 days left: 5 x 12,000 x 0.5 = 30,000 of run rate, minus 5 x 2 x 4,000 = 40,000 for stopping spend.
    const p = project({ ...base, current: { ...base.current, seasonal: 0.5, planSpendRemaining: 0 } });
    expect(p.months[0]!.gross).toBe(240_000);
    expect(p.scenarios.up[0]).toBe(240_000);
  });
});
const cap: PeerCapture = {
  capturedAt: "2026-11-26",
  category: "Beauty",
  selfBrandId: "self",
  band: 3,
  minVideos: 100,
  windows: [
    { key: "sep", from: "2026-09-01", to: "2026-09-30" },
    { key: "oct", from: "2026-10-01", to: "2026-10-31" },
    { key: "oct25", from: "2026-10-01", to: "2026-10-25" },
    { key: "nov25", from: "2026-11-01", to: "2026-11-25" },
  ],
  brands: [
    { id: "self", name: "Self", gmv: { sep: 100, oct: 90, oct25: 80, nov25: 88 }, videos: { sep: 500, oct: 500, oct25: 400, nov25: 400 } },
    { id: "a", name: "A", gmv: { sep: 120, oct: 150, oct25: 120, nov25: 150 }, videos: { sep: 200, oct: 200, oct25: 200, nov25: 200 } },
    { id: "b", name: "B", gmv: { sep: 80, oct: 88, oct25: 70, nov25: 84 }, videos: { sep: 200, oct: 200, oct25: 200, nov25: 200 } },
    // Grew INTO the band: tiny in Sep, near self in Oct. Must not sit in the Sep → Oct panel.
    { id: "c", name: "C", gmv: { sep: 10, oct: 95, oct25: 85, nov25: 85 }, videos: { sep: 200, oct: 200, oct25: 200, nov25: 200 } },
    // Thin: under minVideos.
    { id: "d", name: "D", gmv: { sep: 100, oct: 300, oct25: 250, nov25: 400 }, videos: { sep: 5, oct: 5, oct25: 5, nov25: 5 } },
  ],
};

describe("comps", () => {
  test("pairs consecutive full months and the month-to-date comp", () => {
    expect(compPairs(cap.windows).map((p) => p.label)).toEqual(["Sep → Oct", "Nov 1–25 vs Oct 1–25"]);
  });
  test("panel is chosen on the prior window, thin brands skipped", () => {
    const [sepOct, mtd] = growthComps(cap, { band: 2 });
    expect(sepOct!.n).toBe(2);
    expect(sepOct!.median).toBeCloseTo((0.25 + 0.1) / 2, 6);
    expect(sepOct!.self).toBeCloseTo(-0.1, 6);
    expect(sepOct!.selfPercentile).toBe(0);
    expect(mtd!.n).toBe(3);
  });
  test("matrix peers are nearest on log GMV", () => {
    expect(matrixPeers(cap, "oct", 2).map((b) => b.id)).toEqual(["b", "c"]);
  });
  test("scenario rates: down from own history, up from the peer median", () => {
    const comps = growthComps(cap, { band: 2 });
    const r = scenarioRates([-0.3, -0.1, 0.05, 0.9], comps[comps.length - 1]);
    expect(r.down).toBeLessThan(0);
    expect(r.down).toBeGreaterThanOrEqual(-RATE_CLAMP);
    expect(r.up).toBeCloseTo(comps[1]!.median!, 6);
    expect(r.base).toBe(0);
  });
  test("derived rates are clamped and ordered", () => {
    const hot = { label: "x", prevKey: "a", curKey: "b", self: 0, p25: 0.5, median: 0.9, p75: 1, n: 10, atFloor: 0, missing: 0, selfPercentile: 0 };
    const r = scenarioRates([-0.9, -0.8, -0.7], hot);
    expect(r.down).toBe(-RATE_CLAMP);
    expect(r.up).toBe(RATE_CLAMP);
    expect(r.downBasis).toContain("held at the −25% limit");
    expect(r.upBasis).toContain("held at the +25% limit");
    const flat = scenarioRates([0.1, 0.2], undefined);
    expect(flat.down).toBe(0);
    expect(flat.up).toBe(0);
    expect(flat.upBasis).toContain("no peer comp");
    expect(flat.downBasis).toContain("was a gain, so the worst case holds the run rate");
    const falling = scenarioRates([-0.1, 0.1], { ...hot, median: -0.08 });
    expect(falling.up).toBe(0);
    expect(falling.upBasis).toContain("(-8.0%) was a decline, so the best case holds the run rate");
  });
  test("the newest month-to-date window is compared with the same days of the month before", () => {
    const w = [
      { key: "oct", from: "2026-10-01", to: "2026-10-31" },
      { key: "oct25", from: "2026-10-01", to: "2026-10-25" },
      { key: "nov25", from: "2026-11-01", to: "2026-11-25" },
      { key: "oct26", from: "2026-10-01", to: "2026-10-26" },
      { key: "nov26", from: "2026-11-01", to: "2026-11-26" },
      { key: "sep26", from: "2026-09-01", to: "2026-09-26" },
    ];
    expect(compPairs(w).at(-1)).toEqual({ label: "Nov 1–26 vs Oct 1–26", prevKey: "oct26", curKey: "nov26" });
    // Mar 1-30 against February: the prior window is all of February.
    const mar = [{ key: "feb", from: "2026-02-01", to: "2026-02-28" }, { key: "mar30", from: "2026-03-01", to: "2026-03-30" }];
    expect(compPairs(mar).at(-1)).toMatchObject({ prevKey: "feb", curKey: "mar30" });
  });
  test("a panel brand missing from the later export is counted at its floor, or reported when there is none", () => {
    const gone = { ...cap, brands: cap.brands.map((b) => (b.id === "a" ? { ...b, gmv: { sep: 120, oct25: 120 }, videos: { sep: 200, oct25: 200 } } : b)) };
    const without = growthComps(gone, { band: 2 });
    expect(without[0]!).toMatchObject({ n: 1, atFloor: 0, missing: 1 });
    const floored = growthComps({ ...gone, floors: { oct: 60, nov25: 60 } }, { band: 2 });
    expect(floored[0]!).toMatchObject({ n: 2, atFloor: 1, missing: 0 });
    expect(floored[0]!.median).toBeCloseTo((60 / 120 - 1 + 0.1) / 2, 6);
  });
});
describe("yoyComp", () => {
  test("inside the launch ramp it is shown, not used", () => {
    const y = yoyComp({ label: "Dec", target: { gross: 310, days: 31 }, ref: { gross: 70, days: 7 }, monthsSinceLaunch: 2 });
    expect(y.index).toBeCloseTo(1, 6);
    expect(y.usable).toBe(false);
  });
  test("past the ramp it is used", () => {
    expect(yoyComp({ label: "Dec", target: { gross: 620, days: 31 }, ref: { gross: 70, days: 7 }, monthsSinceLaunch: 14 }).usable).toBe(true);
  });
});
