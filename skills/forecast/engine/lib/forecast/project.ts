/**
 * project — the forecast's only source of forward numbers. Pure: no fs, no network, no clock.
 *
 * Why this module exists: the engine used to be a renderer only. `months[].gross` and
 * `scenarios[].perMonth` were typed into the config by hand, so the trajectory was whatever the
 * person filling it wrote down. The first real run froze every driver at the last month's value
 * and the base case plateaued (a fixed point, not a forecast). Forward months now come from here
 * and nowhere else.
 *
 * The model: every GMV line compounds from the baseline month at a USER-SET monthly rate, one set
 * of rates per case (worst / base / best). Rates are required. A flat case is written as an
 * explicit 0, never inferred from a missing field, so "stayed the same" is always a decision on
 * the page and never an accident. An optional seasonal index multiplies the level of each month
 * (it does not compound). Commission is affiliate GMV times the measured commission rate.
 */

export type CaseKey = "worst" | "base" | "best";
export const CASE_KEYS: readonly CaseKey[] = ["worst", "base", "best"];

/** One rate for every forecast month, or one per month (length must equal the horizon). */
export type Rate = number | number[];

export interface CaseConfig {
  /** Monthly growth of affiliate GMV, e.g. 0.1 = +10% a month. Required; 0 = flat on purpose. */
  affiliateGrowth: Rate;
  /** Monthly growth of non-affiliate GMV. Omitted = same as affiliateGrowth. */
  nonAffiliateGrowth?: Rate;
  /** Card title, e.g. "A · Worst case". */
  title: string;
  /** One-line description of what has to happen for this path. */
  name: string;
}

export interface ProjectionConfig {
  /** Forecast months after the baseline. */
  horizon: number;
  cases: Record<CaseKey, CaseConfig>;
  /** Optional level index per forecast month (1 = none). Never inferred from history. */
  seasonality?: number[] | null;
  /** Sensitivity grid axes: monthly growth rates (rows) and product cost shares (columns). */
  sensitivity: { growth: number[]; cogs: number[] };
}

/** The measured month everything compounds from (already scaled to a full month if partial). */
export interface Baseline {
  label: string;
  total: number;
  affiliate: number;
  commission: number;
}

export interface ProjectedMonth {
  label: string;
  gross: number;
  affiliate: number;
  commission: number;
}

export interface Projection {
  labels: string[];
  cases: Record<CaseKey, { months: ProjectedMonth[]; affiliateRates: number[]; nonAffiliateRates: number[] }>;
  /** Baseline commission $ / baseline affiliate GMV, applied to every projected month. */
  commissionRate: number;
}

export class ProjectionConfigError extends Error {
  constructor(problems: string[]) {
    super(`forecast projection refused:\n  - ${problems.join("\n  - ")}`);
    this.name = "ProjectionConfigError";
  }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Labels for the `horizon` months after a baseline whose month index (0-11) is given. */
export function forecastLabels(baselineMonthIndex: number, horizon: number): string[] {
  return Array.from({ length: horizon }, (_, i) => MONTHS[(baselineMonthIndex + 1 + i) % 12]!);
}

function expand(rate: Rate | undefined, horizon: number, where: string, problems: string[]): number[] {
  if (rate === undefined || rate === null) {
    problems.push(`${where} is missing. Set a monthly rate; write 0 for a flat case.`);
    return Array(horizon).fill(0);
  }
  const arr = Array.isArray(rate) ? rate : Array(horizon).fill(rate);
  if (arr.length !== horizon) problems.push(`${where} has ${arr.length} rates for a ${horizon}-month horizon.`);
  arr.forEach((r, i) => {
    if (typeof r !== "number" || !Number.isFinite(r)) problems.push(`${where}[${i}] is not a number.`);
    else if (r <= -1) problems.push(`${where}[${i}] = ${r} would take GMV to zero or below.`);
  });
  return arr.slice(0, horizon).concat(Array(Math.max(0, horizon - arr.length)).fill(0));
}

/** Validates the config and returns every problem at once (never the first only). */
export function validateProjection(p: ProjectionConfig | undefined): string[] {
  const problems: string[] = [];
  if (!p) return ["projection block is missing from the config."];
  if (!Number.isInteger(p.horizon) || p.horizon < 1 || p.horizon > 12) problems.push(`horizon must be 1-12 months, got ${p.horizon}.`);
  for (const k of CASE_KEYS) {
    const c = p.cases?.[k];
    if (!c) {
      problems.push(`cases.${k} is missing. All three cases (worst, base, best) are required.`);
      continue;
    }
    expand(c.affiliateGrowth, p.horizon, `cases.${k}.affiliateGrowth`, problems);
    if (c.nonAffiliateGrowth !== undefined) expand(c.nonAffiliateGrowth, p.horizon, `cases.${k}.nonAffiliateGrowth`, problems);
    if (!c.title) problems.push(`cases.${k}.title is missing.`);
    if (!c.name) problems.push(`cases.${k}.name is missing.`);
  }
  if (p.seasonality != null) {
    if (p.seasonality.length !== p.horizon) problems.push(`seasonality has ${p.seasonality.length} values for a ${p.horizon}-month horizon.`);
    if (p.seasonality.some((s) => !(s > 0))) problems.push("seasonality values must be positive (1 = no effect).");
  }
  if (!p.sensitivity?.growth?.length || !p.sensitivity?.cogs?.length) problems.push("sensitivity.growth and sensitivity.cogs need at least one value each.");
  return problems;
}

/**
 * Compounds each case from the baseline. Throws ProjectionConfigError listing every problem when
 * the config is incomplete; never fills a missing rate with a default.
 */
export function project(baseline: Baseline, p: ProjectionConfig, labels: string[]): Projection {
  const problems = validateProjection(p);
  if (labels.length !== p.horizon) problems.push(`got ${labels.length} month labels for a ${p.horizon}-month horizon.`);
  if (!(baseline.affiliate >= 0) || !(baseline.total >= baseline.affiliate)) problems.push("baseline must have total GMV >= affiliate GMV >= 0.");
  if (problems.length) throw new ProjectionConfigError(problems);

  const commissionRate = baseline.affiliate ? baseline.commission / baseline.affiliate : 0;
  const nonAff0 = baseline.total - baseline.affiliate;
  const season = p.seasonality ?? Array(p.horizon).fill(1);

  const cases = {} as Projection["cases"];
  for (const k of CASE_KEYS) {
    const c = p.cases[k];
    const scratch: string[] = [];
    const affR = expand(c.affiliateGrowth, p.horizon, "", scratch);
    const nonR = c.nonAffiliateGrowth === undefined ? affR : expand(c.nonAffiliateGrowth, p.horizon, "", scratch);
    let aff = baseline.affiliate;
    let non = nonAff0;
    const months = labels.map((label, t) => {
      aff *= 1 + affR[t]!;
      non *= 1 + nonR[t]!;
      const s = season[t] ?? 1;
      const affiliate = aff * s;
      return { label, affiliate, gross: affiliate + non * s, commission: affiliate * commissionRate };
    });
    cases[k] = { months, affiliateRates: affR, nonAffiliateRates: nonR };
  }
  return { labels, cases, commissionRate };
}

/** A case's rate when it is one number for every month and both GMV lines, else null. */
export function uniformRate(c: { affiliateRates: number[]; nonAffiliateRates: number[] }): number | null {
  const all = [...c.affiliateRates, ...c.nonAffiliateRates];
  return all.every((r) => r === all[0]) ? all[0]! : null;
}
