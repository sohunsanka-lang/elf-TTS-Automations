/**
 * scorer.ts — pure scoring primitives for the affiliate health score.
 *
 * Every function here is PURE: no fetch, no I/O, no module state. The entrypoint
 * shapes Cruva rows into series/metrics, calls these to score, and hands the model
 * to the renderer. This is the file to unit-test and to reason about calibration.
 *
 * MODEL (v3, calibrated on the shop's OWN history — Spec B):
 *   - LEVEL  = current window ÷ mean(trailing N windows), mapped through the
 *     continuous `ratio` anchors (own norm ≈ 70 pts, never an invented industry #).
 *   - TREND  = least-squares slope across the windows (%/mo), rendered as arrows.
 *   - PILLAR = weighted mean of its scored metrics (N/A excluded, weight renormalized).
 *   - INDEX  = weighted mean of scored pillars. Floor rule caps the grade at "At Risk"
 *     when any pillar is red; a red Concentration pillar raises a Fragile flag.
 *
 * Spec A (structural fallback) reuses the same anchors/pillar/band machinery — it
 * just scores on absolute structural anchors with no trend.
 */

export type Tone = "red" | "amber" | "green";

/**
 * Piecewise-linear anchors: [value, score] pairs, values ascending. A metric's
 * value lerps between the surrounding anchors (clamped at the ends), so scores are
 * continuous — no 0/50/100 cliffs. Descending-good metrics put high scores at low
 * values. All tunable and live in config.
 */
export type Anchors = [number, number][];

export interface Metric {
  label: string;
  display: string;
  score: number | null;
  basis: string;
  weight?: number;
}

export interface Pillar {
  key: string;
  name: string;
  weight: number;
  metrics: Metric[];
  trend: number | null;
  score: number | null;
  tone: Tone;
}

export interface Band {
  min: number;
  grade: string;
  tone: Tone;
}

export interface BandCutoffs {
  healthy: number;
  stable: number;
  at_risk: number;
}

// --------------------------------------------------------------------------- //
// Anchor scoring
// --------------------------------------------------------------------------- //

/** Lerp a value through ascending [value, score] anchors, clamped at both ends. */
export function lerpScore(v: number, a: Anchors): number {
  if (!a.length) return 0;
  if (v <= a[0]![0]) return a[0]![1];
  if (v >= a[a.length - 1]![0]) return a[a.length - 1]![1];
  for (let i = 1; i < a.length; i++) {
    if (v <= a[i]![0]) {
      const [v0, s0] = a[i - 1]!;
      const [v1, s1] = a[i]!;
      return s0 + (s1 - s0) * (v - v0) / (v1 - v0);
    }
  }
  return a[a.length - 1]![1];
}

export const toneOf = (score: number | null): Tone | null =>
  score == null ? null : score < 40 ? "red" : score < 70 ? "amber" : "green";

// --------------------------------------------------------------------------- //
// Trend
// --------------------------------------------------------------------------- //

/**
 * Least-squares slope across a monthly series, as % of the series mean per month.
 * Needs ≥3 finite points; returns null if the mean is 0 (no honest %).
 */
export function slopePctPerMonth(series: number[]): number | null {
  const ys = series.filter((y) => Number.isFinite(y));
  if (ys.length < 3) return null;
  const n = ys.length;
  const xm = (n - 1) / 2;
  const ym = ys.reduce((s, y) => s + y, 0) / n;
  let cov = 0;
  let varx = 0;
  ys.forEach((y, x) => {
    cov += (x - xm) * (y - ym);
    varx += (x - xm) ** 2;
  });
  return ym === 0 || varx === 0 ? null : 100 * (cov / varx) / ym;
}

export const trendArrow = (s: number | null): string =>
  s == null ? "—" : s <= -20 ? "▼▼" : s <= -5 ? "▼" : s < 5 ? "→" : s < 20 ? "▲" : "▲▲";

export const trendWord = (s: number | null): string =>
  s == null ? "n/a" : s <= -20 ? "falling fast" : s <= -5 ? "falling" : s < 5 ? "flat" : s < 20 ? "rising" : "rising fast";

// --------------------------------------------------------------------------- //
// Level vs own baseline (Spec B)
// --------------------------------------------------------------------------- //

/** Trailing baseline = mean of the windows BEFORE the current (last) one. */
export function baseline(series: number[]): number | null {
  const past = series.slice(0, -1).filter((v) => Number.isFinite(v) && v !== 0);
  return past.length ? past.reduce((s, v) => s + v, 0) / past.length : null;
}

export interface Level {
  score: number | null;
  ratio: number | null;
  base: number | null;
}

/**
 * Level = current ÷ trailing baseline, scored through the ratio anchors. `current`
 * defaults to the last point of the series. Returns nulls when there is no baseline.
 */
export function levelOf(series: number[], ratioAnchors: Anchors, current?: number): Level {
  const b = baseline(series);
  if (b == null) return { score: null, ratio: null, base: null };
  const c = current ?? series[series.length - 1] ?? 0;
  return { score: lerpScore(c / b, ratioAnchors), ratio: c / b, base: b };
}

// --------------------------------------------------------------------------- //
// Composite
// --------------------------------------------------------------------------- //

/** Pillar score = weighted mean of its scored (non-null) metrics. */
export function pillarScore(metrics: Metric[]): { score: number | null; tone: Tone } {
  const scored = metrics.filter((m) => m.score !== null);
  if (!scored.length) return { score: null, tone: "amber" };
  const wsum = scored.reduce((s, m) => s + (m.weight ?? 1), 0);
  const score = scored.reduce((s, m) => s + m.score! * (m.weight ?? 1), 0) / wsum;
  return { score, tone: toneOf(score)! };
}

/** Composite index = weighted mean of scored pillars (N/A pillars renormalized out). */
export function compositeIndex(pillars: Pillar[]): number {
  const scored = pillars.filter((p) => p.score !== null);
  if (!scored.length) return 0;
  const wsum = scored.reduce((s, p) => s + p.weight, 0);
  return Math.round(scored.reduce((s, p) => s + p.score! * p.weight, 0) / wsum);
}

/** Overall trend = weighted mean of pillar slopes (structural / trendless pillars excluded). */
export function overallTrend(pillars: Pillar[]): number | null {
  const trended = pillars.filter((p) => p.trend != null);
  if (!trended.length) return null;
  const wsum = trended.reduce((s, p) => s + p.weight, 0);
  return trended.reduce((s, p) => s + p.trend! * p.weight, 0) / wsum;
}

// --------------------------------------------------------------------------- //
// Bands, floor rule, fragility
// --------------------------------------------------------------------------- //

/** Build the descending band ladder from tunable cutoffs. */
export function makeBands(cut: BandCutoffs): Band[] {
  return [
    { min: cut.healthy, grade: "Healthy", tone: "green" },
    { min: cut.stable, grade: "Stable", tone: "green" },
    { min: cut.at_risk, grade: "At Risk", tone: "amber" },
    { min: 0, grade: "Critical", tone: "red" },
  ];
}

/**
 * Resolve the headline grade. Floor rule: any red pillar caps the grade at "At Risk"
 * regardless of the index (a strong pillar must never hide a dying one).
 */
export function resolveGrade(index: number, pillars: Pillar[], bands: Band[], floorAtRiskMax: number): Band {
  let grade = bands.find((b) => index >= b.min) ?? bands[bands.length - 1]!;
  const hasRed = pillars.some((p) => p.tone === "red");
  if (hasRed && index > floorAtRiskMax) {
    grade = bands.find((b) => b.grade === "At Risk") ?? grade;
  }
  return grade;
}

export const hasRedPillar = (pillars: Pillar[]): boolean => pillars.some((p) => p.tone === "red");

/** Fragility = a red Concentration pillar (structural key-man risk). */
export function isFragile(pillars: Pillar[]): boolean {
  const conc = pillars.find((p) => p.key === "concentration");
  return conc != null && conc.tone === "red";
}

// --------------------------------------------------------------------------- //
// Small numeric helpers (pure)
// --------------------------------------------------------------------------- //

export function avg(vals: (number | null)[]): number | null {
  const v = vals.filter((x): x is number => x != null);
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
}

export function median(vals: number[]): number | null {
  const s = vals.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!s.length) return null;
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Percentile of x within a sample (0..1). */
export function percentileOf(x: number, sample: number[]): number {
  if (!sample.length) return 0.5;
  return sample.filter((s) => s < x).length / sample.length;
}
