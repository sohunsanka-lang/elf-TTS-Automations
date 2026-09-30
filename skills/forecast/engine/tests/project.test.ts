import { describe, expect, test } from "bun:test";
import { forecastLabels, project, ProjectionConfigError, uniformRate, validateProjection, type ProjectionConfig } from "../lib/forecast/project.ts";

const baseline = { label: "Sep", total: 100_000, affiliate: 60_000, commission: 11_400 };
const labels = forecastLabels(8, 3);
const cfg = (over: Partial<ProjectionConfig> = {}): ProjectionConfig => ({
  horizon: 3,
  cases: {
    worst: { affiliateGrowth: -0.1, title: "A", name: "a" },
    base: { affiliateGrowth: 0.1, title: "B", name: "b" },
    best: { affiliateGrowth: 0.25, title: "C", name: "c" },
  },
  sensitivity: { growth: [-0.1, 0, 0.1], cogs: [0.25] },
  ...over,
});

describe("project", () => {
  test("labels roll over the year end", () => {
    expect(forecastLabels(10, 3)).toEqual(["Dec", "Jan", "Feb"]);
  });

  test("a positive base rate rises every month; no two consecutive months are equal", () => {
    const m = project(baseline, cfg(), labels).cases.base.months;
    expect(m.map((x) => x.label)).toEqual(["Oct", "Nov", "Dec"]);
    for (let i = 1; i < m.length; i++) expect(m[i]!.gross).toBeGreaterThan(m[i - 1]!.gross);
    expect(m[0]!.gross).toBeCloseTo(110_000, 6);
    expect(m[2]!.gross).toBeCloseTo(100_000 * 1.1 ** 3, 6);
  });

  test("worst < base < best from the first forecast month", () => {
    const p = project(baseline, cfg(), labels);
    for (let t = 0; t < 3; t++) {
      expect(p.cases.worst.months[t]!.gross).toBeLessThan(p.cases.base.months[t]!.gross);
      expect(p.cases.base.months[t]!.gross).toBeLessThan(p.cases.best.months[t]!.gross);
    }
  });

  test("an explicit 0 is flat, and only an explicit 0", () => {
    const c = cfg();
    c.cases.base.affiliateGrowth = 0;
    const m = project(baseline, c, labels).cases.base.months;
    expect(m.every((x) => Math.abs(x.gross - 100_000) < 1e-6)).toBe(true);
  });

  test("a missing rate is refused, never defaulted", () => {
    const c = cfg();
    delete (c.cases.base as Partial<typeof c.cases.base>).affiliateGrowth;
    expect(() => project(baseline, c, labels)).toThrow(ProjectionConfigError);
    expect(validateProjection(c).join()).toContain("cases.base.affiliateGrowth is missing");
  });

  test("a missing case and a wrong-length rate array are both reported at once", () => {
    const c = cfg();
    delete (c.cases as Partial<typeof c.cases>).best;
    c.cases.worst.affiliateGrowth = [0.1, 0.1];
    const problems = validateProjection(c);
    expect(problems.some((p) => p.includes("cases.best is missing"))).toBe(true);
    expect(problems.some((p) => p.includes("has 2 rates for a 3-month horizon"))).toBe(true);
  });

  test("non-affiliate GMV compounds too; there is no constant floor", () => {
    const m = project(baseline, cfg(), labels).cases.base.months[0]!;
    expect(m.gross - m.affiliate).toBeCloseTo(40_000 * 1.1, 6);
  });

  test("separate non-affiliate rate and per-month rates", () => {
    const c = cfg();
    c.cases.base = { affiliateGrowth: [0.1, 0.2, 0.3], nonAffiliateGrowth: 0, title: "B", name: "b" };
    const p = project(baseline, c, labels).cases.base;
    expect(p.months[2]!.affiliate).toBeCloseTo(60_000 * 1.1 * 1.2 * 1.3, 6);
    expect(p.months[2]!.gross - p.months[2]!.affiliate).toBeCloseTo(40_000, 6);
    expect(uniformRate(p)).toBeNull();
  });

  test("commission follows affiliate GMV at the measured rate", () => {
    const m = project(baseline, cfg(), labels).cases.best.months[1]!;
    expect(m.commission / m.affiliate).toBeCloseTo(0.19, 9);
  });

  test("seasonality scales the level without compounding", () => {
    const c = cfg({ seasonality: [1, 1.5, 1] });
    c.cases.base.affiliateGrowth = 0;
    const m = project(baseline, c, labels).cases.base.months;
    expect(m.map((x) => Math.round(x.gross))).toEqual([100_000, 150_000, 100_000]);
  });
});
