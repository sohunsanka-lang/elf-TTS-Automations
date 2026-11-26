/**
 * adapt-kit — client config + pull + peer capture → the report kit's `forecast` page data. Pure.
 *
 * Every number on the page is computed here from the pull, the peer capture or the config, through
 * the model in model.ts. Prose that states numbers is generated here too (hero stats, intros, the
 * paid-layer note), so a re-pull cannot leave stale figures in the copy. The config carries only
 * judgement: cost inputs, optional rate overrides, an optional seasonal index and spend plan, and
 * the qualitative read.
 */
import { buildCohort, type CohortRow } from "./cohort.ts";
import type { ForecastPull, MonthPull, Period, PeriodPull } from "./pull.ts";
import {
  expandCapture, fitGmvMax, growthComps, isFullMonth, matrixPeers, project, RAMP_MONTHS, scenarioRates, spendDelta, yoyComp,
  type GrowthComp, type PeerCaptureFile, type YoyComp,
} from "./model.ts";

export type CaseKey = "worst" | "base" | "best";
export const CASE_KEYS: readonly CaseKey[] = ["worst", "base", "best"];

/** A cost input the shop's data cannot supply. `placeholder: true` until the client confirms it. */
export interface Assumed {
  value: number;
  source: string;
  placeholder?: boolean;
}

export interface CaseConfig {
  /** Monthly GMV rate for the forward months. null/absent = the model's rate (see SKILL.md). */
  growth?: number | null;
  /** Older configs name the override this; read as `growth`. */
  affiliateGrowth?: number | null;
  title: string;
  name: string;
}

export interface ProjectionConfig {
  /** Forecast months, counting the current month. */
  horizon: number;
  cases: Record<CaseKey, CaseConfig>;
  /** Seasonal index per forecast month (null entry = use last year's comp when usable, else 1). */
  seasonality?: Array<number | null> | null;
  /** Planned total GMV Max spend per forecast month (null entry = hold the trailing pace). */
  gmvMaxPlan?: Array<number | null> | null;
  /** Days in the run-rate window ending at the pull's window end. Default 14. */
  trailingDays?: number;
  sensitivity: { growth: number[]; cogs: number[] };
}

export interface ClientForecastConfig {
  client: string;
  brand: string;
  cruva_shop_id: string;
  /** historyMonths needs to reach a year back plus RAMP_MONTHS for last year's comp to be usable (24 is safe). */
  pull: { historyMonths: number; cohortMonths: number; fitMonths?: number; pnlActualMonths?: number };
  assumptions: { referral: Assumed; cogsPctMsrp: Assumed; shipUnit: Assumed; returns: Assumed };
  projection: ProjectionConfig;
  /** Include the GMV Max paid layer. Default true. */
  gmvMax?: { include: boolean };
  /** Peer capture written by capture-peers.ts, relative to the repo root. Preferred over `comps.rows`. */
  peers?: { capture: string; band?: number; minVideos?: number; matrixPeers?: number };
  /** Hand-filled matrix rows, used only when there is no peer capture. */
  comps?: { basis: string; rows: Array<{ name: string; gmv: number; videos: number; creators?: number; self?: boolean; note?: string }> };
  narrative: {
    heroDek: string;
    read: { headline: string; body: string; tone: "" | "warn" | "alert" };
    cohortBanner: string;
    compsIntro: string;
    compsBanner: string;
    trendNote: string;
    reasons: Record<CaseKey, { why: string; todo: string }>;
    scenarioBanner: string;
    sensitivityNote?: string;
    paid?: string;
    confidence: string;
  };
}

/** Mirrors the kit's ForecastData (pages/forecast.ts). The kit's assertShape is the real check. */
export interface KitForecastData {
  brand: string;
  asOf: string;
  assumptions: { commission: number; unitPrice: number; aov: number; cogsPctMsrp: number; shipUnit: number; referral: number; returns: number; samplesPerMonth: number };
  assumptionNotes: Array<{ label: string; value: string; source: string }>;
  months: Array<{ label: string; gross: number; affiliate?: number; commission?: number; actual?: boolean; next?: boolean; booked?: number; bookedNote?: string; steps?: number }>;
  scenarios: Array<{ key: string; tone: "down" | "base" | "up"; title: string; name: string; perMonth: number[]; growth?: number; base?: boolean }>;
  sensitivity?: { growth: number[]; cogs: number[]; note: string };
  cohort: CohortRow[];
  comps: Array<{ name: string; gmv: number; videos: number; creators?: number; self?: boolean; note?: string }>;
  growthComps?: { intro: string; rows: Array<{ label: string; self: number | null; p25: number | null; median: number | null; p75: number | null; percentile: number | null; n: number }>; note: string };
  yoy?: { intro: string; rows: Array<{ label: string; index: number | null; used: boolean; note: string }> };
  trend: Array<{ label: string; gmv: number; affiliate: number; videos: number; adSpend?: number }>;
  narrative: {
    heroDek: string;
    heroStats: Array<{ label: string; value: string; note: string }>;
    read: { headline: string; body: string; tone: string };
    cohortIntro: string;
    cohortBanner: string;
    compsIntro: string;
    compsBanner: string;
    trendNote: string;
    reasons: Array<{ title: string; tone: "down" | "base" | "up"; gap: string; todo: string }>;
    pnlIntro: string;
    scenarioBanner: string;
    paid?: string;
    confidence: string;
  };
  paidLayer?: {
    campaign: string;
    rows: Array<{ label: string; spend: number; revenue: number; orders: number }>;
    spend: number[];
    note: string;
    response?: { organicPerDay: number; perDollar: number; r2: number; months: number; maxSpendPerDay: number; marginalPerDollar?: number };
  };
  footerBasis: string;
}

export class ProjectionConfigError extends Error {
  constructor(problems: string[]) {
    super(`forecast config refused:\n  - ${problems.join("\n  - ")}`);
    this.name = "ProjectionConfigError";
  }
}

const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const TONE: Record<CaseKey, "down" | "base" | "up"> = { worst: "down", base: "base", best: "up" };
const LETTER: Record<CaseKey, string> = { worst: "A", base: "B", best: "C" };
const SCEN: Record<CaseKey, "down" | "base" | "up"> = TONE;
const r0 = Math.round;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const k = (n: number) => (n < 0 ? "−" : "") + (Math.abs(n) >= 1e6 ? "$" + (Math.abs(n) / 1e6).toFixed(2) + "M" : "$" + (Math.abs(n) / 1000).toFixed(1) + "K");
const fmtN = (n: number) => r0(n).toLocaleString("en-US");
const pc = (x: number, d = 0) => (x * 100).toFixed(d) + "%";
const sp = (x: number | null | undefined) => (x == null ? "-" : (x >= 0 ? "+" : "−") + Math.abs(x * 100).toFixed(1) + "%");
export const rateLabel = (r: number) => (r > 0 ? "+" : r < 0 ? "−" : "") + (Math.abs(r) * 100).toFixed(Number.isInteger(Math.round(r * 1000) / 10) ? 0 : 1) + "% a month";

// ───────────────────────── dates and the window plan ─────────────────────────

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const addDays = (d: string, n: number) => ymd(new Date(Date.parse(d) + n * 864e5));
/** Same calendar day a year earlier; Feb 29 becomes Feb 28. */
export const lastYear = (d: string) => {
  const y = Number(d.slice(0, 4)) - 1;
  const md = d.slice(5) === "02-29" ? "02-28" : d.slice(5);
  return `${y}-${md}`;
};
const monthDays = (key: string) => new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 0)).getUTCDate();
const shiftMonth = (key: string, by: number) => {
  const d = new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1 + by, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
};
const monthOf = (key: string) => SHORT[Number(key.slice(5, 7)) - 1]!;

/** The forecast months: the month holding the day after `windowEnd`, then the next horizon-1 months. */
export function forecastMonths(windowEnd: string, horizon: number): Array<{ key: string; from: string; to: string; days: number; booked: number }> {
  const today = addDays(windowEnd, 1);
  const curKey = today.slice(0, 7);
  return Array.from({ length: horizon }, (_, i) => {
    const key = shiftMonth(curKey, i);
    const days = monthDays(key);
    const booked = i === 0 ? Number(today.slice(8, 10)) - 1 : 0;
    return { key, from: `${key}-${pad(booked + 1)}`, to: `${key}-${pad(days)}`, days, booked };
  });
}

/**
 * The extra /shop/stats windows a forecast needs: the trailing run-rate window, last year's
 * version of it, and last year's version of each forecast period (the rest of the current month,
 * then whole months). `ly-i` lines up with forecastMonths(...)[i].
 */
export function periodPlan(windowEnd: string, horizon: number, trailingDays: number): Period[] {
  const trailing = { key: "trailing", from: addDays(windowEnd, -(trailingDays - 1)), to: windowEnd };
  return [
    trailing,
    { key: "ly-trailing", from: lastYear(trailing.from), to: lastYear(trailing.to) },
    ...forecastMonths(windowEnd, horizon).map((m, i) => ({ key: `ly-${i}`, from: lastYear(m.from), to: lastYear(m.to) })),
  ];
}

// ───────────────────────── validation ─────────────────────────

const caseRate = (c: CaseConfig | undefined) => c?.growth ?? c?.affiliateGrowth ?? null;

export function validateProjection(p: ProjectionConfig | undefined): string[] {
  const problems: string[] = [];
  if (!p) return ["projection block is missing from the config."];
  if (!Number.isInteger(p.horizon) || p.horizon < 1 || p.horizon > 12) problems.push(`horizon must be 1-12 months, got ${p.horizon}.`);
  for (const key of CASE_KEYS) {
    const c = p.cases?.[key];
    if (!c) {
      problems.push(`cases.${key} is missing. All three cases (worst, base, best) are required.`);
      continue;
    }
    const r = caseRate(c);
    if (r != null && (typeof r !== "number" || !Number.isFinite(r) || r <= -1)) problems.push(`cases.${key}.growth must be a monthly rate above -1 (or null for the model's rate), got ${JSON.stringify(r)}.`);
    if ("nonAffiliateGrowth" in (c as object)) problems.push(`cases.${key}.nonAffiliateGrowth is no longer read: the model projects total GMV from the run rate. Remove it.`);
    if (!c.title) problems.push(`cases.${key}.title is missing.`);
    if (!c.name) problems.push(`cases.${key}.name is missing.`);
  }
  for (const [name, arr] of [["seasonality", p.seasonality], ["gmvMaxPlan", p.gmvMaxPlan]] as const) {
    if (arr == null) continue;
    if (arr.length !== p.horizon) problems.push(`${name} has ${arr.length} values for a ${p.horizon}-month horizon.`);
    if (arr.some((s) => s != null && !(s >= 0) )) problems.push(`${name} values must be non-negative numbers or null.`);
    if (name === "seasonality" && arr.some((s) => s === 0)) problems.push("seasonality values must be positive (1 = no effect).");
  }
  if (p.trailingDays != null && !(Number.isInteger(p.trailingDays) && p.trailingDays >= 7 && p.trailingDays <= 60)) problems.push(`trailingDays must be 7-60, got ${p.trailingDays}.`);
  if (!p.sensitivity?.growth?.length || !p.sensitivity?.cogs?.length) problems.push("sensitivity.growth and sensitivity.cogs need at least one value each.");
  return problems;
}

// ───────────────────────── the adapter ─────────────────────────

function labelOf(m: MonthPull, year: string): string {
  const base = monthOf(m.key) + (m.key.slice(0, 4) !== year ? ` '${m.key.slice(2, 4)}` : "");
  return m.days < m.monthDays ? `${base} (1-${m.days})` : base;
}

export function adaptToKit(cfg: ClientForecastConfig, pull: ForecastPull, capture: PeerCaptureFile | null = null): KitForecastData {
  const problems = validateProjection(cfg.projection);
  if (problems.length) throw new ProjectionConfigError(problems);
  if (!pull.periods?.length) throw new ProjectionConfigError(["the pull has no run-rate windows (it predates this engine version). Run `pull` again."]);

  const P_ = cfg.projection;
  const horizon = P_.horizon;
  const trailingDays = P_.trailingDays ?? 14;
  const settled = pull.months.filter((m) => m.days === m.monthDays && m.stats.total_gmv > 0);
  if (settled.length < 2) throw new Error(`need at least two settled months with GMV; the pull has ${settled.length}.`);
  const lastSettled = settled[settled.length - 1]!;
  const recent = settled.slice(-3);
  const fitMonths = settled.slice(-(cfg.pull.fitMonths ?? 6));
  const tail = pull.months[pull.months.length - 1]!;
  const partial = tail.days < tail.monthDays ? tail : null;
  const fm = forecastMonths(pull.windowEnd, horizon);
  const cur = fm[0]!;
  if (partial && partial.key !== cur.key) throw new Error(`the pull's last month ${partial.key} is not the forecast's current month ${cur.key}.`);
  const year = cur.key.slice(0, 4);
  const period = (key: string): PeriodPull | null => pull.periods.find((p) => p.key === key) ?? null;
  const trailing = period("trailing");
  if (trailing && (trailing.days !== trailingDays || trailing.to !== pull.windowEnd)) {
    throw new ProjectionConfigError([
      `the saved run-rate window is ${trailing.days} days to ${trailing.to}, but the config asks for ${trailingDays} days to ${pull.windowEnd}. Run \`pull\` again after changing projection.trailingDays.`,
    ]);
  }
  if (!trailing || !trailing.total_gmv) throw new Error(`the run-rate window (${trailingDays} days to ${pull.windowEnd}) has no GMV; a forecast cannot start from zero.`);

  // Measured rates from the last three settled months.
  const rg = sum(recent.map((m) => m.stats.total_gmv));
  const ra = sum(recent.map((m) => m.stats.affiliate_gmv));
  const ru = sum(recent.map((m) => m.stats.total_units_sold));
  const affShare = rg ? ra / rg : 0;
  const commRate = ra ? sum(recent.map((m) => m.stats.commission)) / ra : 0;
  const unit = ru ? rg / ru : 0;
  if (!unit) throw new Error("the last three settled months sold no units; revenue per unit cannot be measured.");
  const samples = r0(sum(recent.map((m) => m.stats.samples_shipped)) / recent.length);
  const recentLabel = `${labelOf(recent[0]!, year)}-${labelOf(recent[recent.length - 1]!, year)}`;

  // GMV Max response.
  const adsByKey = new Map((pull.gmvMax ?? []).map((a) => [a.key, a]));
  const fit = fitGmvMax(fitMonths.map((m) => ({ label: m.key, days: m.monthDays, gross: m.stats.total_gmv, adSpend: m.stats.ad_spend, adRevenue: adsByKey.get(m.key)?.revenue })));

  // Last year's same periods.
  const lyRef = period("ly-trailing");
  const histByKey = new Map(pull.months.map((m) => [m.key, m]));
  const launchFloor = 0.1 * lastSettled.stats.total_gmv;
  /** Months between launch and last year's month; null when the pull does not reach back far enough to tell. */
  const monthsSinceLaunch = (lyKey: string): number | null => {
    let n = 0;
    for (let i = 1; i <= 24; i++) {
      const m = histByKey.get(shiftMonth(lyKey, -i));
      if (!m) return n >= RAMP_MONTHS ? n : null;
      if (m.stats.total_gmv < launchFloor) break;
      n++;
    }
    return n;
  };
  const yoy: YoyComp[] = fm.map((f, i) => {
    const t = period(`ly-${i}`);
    const label = f.booked ? `${monthOf(f.key)} ${f.booked + 1}-${f.days}` : monthOf(f.key);
    const age = t && t.total_gmv > 0 ? monthsSinceLaunch(shiftMonth(f.key, -12)) : null;
    const c = yoyComp({ label, target: t && t.total_gmv > 0 ? { gross: t.total_gmv, days: t.days } : null, ref: lyRef && lyRef.total_gmv > 0 ? { gross: lyRef.total_gmv, days: lyRef.days } : null, monthsSinceLaunch: age });
    const spendIdx = t && lyRef && t.ad_spend > 0 && lyRef.ad_spend > 0 ? t.ad_spend / t.days / (lyRef.ad_spend / lyRef.days) : null;
    const why = c.index != null && age == null ? `the pull does not reach far enough back to place last year's period after launch, so it is shown but not used (set pull.historyMonths to 24)` : c.note;
    const note = c.index == null ? c.note : `${spendIdx != null ? `GMV Max spend ran ${spendIdx.toFixed(2)}x the reference rate; ` : ""}${why}`;
    return { ...c, note };
  });
  const seasonalFor = (i: number) => P_.seasonality?.[i] ?? (yoy[i]!.usable ? yoy[i]!.index! : 1);
  const seasonalSource = (i: number) => (P_.seasonality?.[i] != null ? "set by the account team" : yoy[i]!.usable ? "last year's same period" : "none");

  // Peers.
  let comps: GrowthComp[] = [];
  let matrix: KitForecastData["comps"] = cfg.comps?.rows ?? [];
  let compsBasis = cfg.comps?.basis ?? "no peer capture";
  let capNote = "";
  const band = cfg.peers?.band ?? 2;
  if (capture) {
    const cap = expandCapture(capture);
    const minVideos = cfg.peers?.minVideos ?? cap.minVideos;
    comps = growthComps(cap, { band, minVideos });
    const full = cap.windows.filter(isFullMonth).sort((a, b) => a.from.localeCompare(b.from));
    const mWin = full[full.length - 1];
    const self = cap.brands.find((b) => b.id === cap.selfBrandId);
    if (mWin && self?.gmv[mWin.key] != null) {
      const picked = matrixPeers(cap, mWin.key, cfg.peers?.matrixPeers ?? 4, minVideos);
      matrix = [
        { name: cfg.brand, gmv: self.gmv[mWin.key]!, videos: self.videos[mWin.key] ?? 0, self: true, note: "this shop" },
        ...picked.map((b) => ({ name: b.name, gmv: b.gmv[mWin.key]!, videos: b.videos[mWin.key] ?? 0 })),
      ];
      compsBasis = `marketplace GMV, ${mWin.from} to ${mWin.to}, ${cap.category}`;
    }
    capNote = `Each window's panel is the ${cap.category} brands within ${band}x of ${cfg.brand}'s marketplace GMV in the earlier window, with at least ${minVideos} videos. Choosing them on the earlier window keeps brands that grew into range from inflating the median.`;
  }
  const latest = comps.filter((c) => c.n > 0 && c.median != null).at(-1);

  // Scenario rates.
  const moms = fitMonths.slice(1).map((m, i) => m.stats.total_gmv / fitMonths[i]!.stats.total_gmv - 1);
  const derived = scenarioRates(moms, latest);
  const rateOf: Record<CaseKey, { r: number; basis: string }> = {
    worst: { r: derived.down, basis: derived.downBasis },
    base: { r: derived.base, basis: "hold the run rate" },
    best: { r: derived.up, basis: derived.upBasis },
  };
  for (const key of CASE_KEYS) {
    const o = caseRate(P_.cases[key]);
    if (o != null) rateOf[key] = { r: o, basis: `set by the account team (the model's rate was ${rateLabel(rateOf[key].r)})` };
  }
  if (!(rateOf.worst.r <= rateOf.base.r && rateOf.base.r <= rateOf.best.r)) {
    throw new ProjectionConfigError([
      `case rates must run worst ≤ base ≤ best, got worst ${rateLabel(rateOf.worst.r)}, base ${rateLabel(rateOf.base.r)}, best ${rateLabel(rateOf.best.r)} after the overrides in projection.cases. Set the other cases' growth too, or remove the override.`,
    ]);
  }

  // Projection.
  const mtd = partial?.stats ?? null;
  const plan = P_.gmvMaxPlan ?? [];
  const P = project({
    current: {
      label: monthOf(cur.key),
      days: cur.days,
      daysBooked: cur.booked,
      mtdGross: mtd?.total_gmv ?? 0,
      mtdSpend: mtd?.ad_spend ?? 0,
      planSpendRemaining: plan[0] != null ? Math.max(0, plan[0]! - (mtd?.ad_spend ?? 0)) : null,
      seasonal: seasonalFor(0),
    },
    trailing: { days: trailing.days, gross: trailing.total_gmv, spend: trailing.ad_spend },
    forward: fm.slice(1).map((f, j) => ({ label: monthOf(f.key), days: f.days, seasonal: seasonalFor(j + 1), planSpend: plan[j + 1] ?? null })),
    fit,
    rates: { down: rateOf.worst.r, base: rateOf.base.r, up: rateOf.best.r },
  });
  const ratePerDay = P.ratePerDay;

  // P&L months: the last settled months as actuals, then the base path.
  const actualMonths = settled.slice(-(cfg.pull.pnlActualMonths ?? 2));
  const split = (gross: number, i: number) => {
    if (i === 0 && mtd) {
      const affiliate = mtd.affiliate_gmv + Math.max(0, gross - mtd.total_gmv) * affShare;
      return { affiliate, commission: mtd.commission + (affiliate - mtd.affiliate_gmv) * commRate };
    }
    const affiliate = gross * affShare;
    return { affiliate, commission: affiliate * commRate };
  };
  const curLabel = monthOf(cur.key);
  const months: KitForecastData["months"] = [
    ...actualMonths.map((m) => ({ label: labelOf(m, year), gross: r0(m.stats.total_gmv), affiliate: r0(m.stats.affiliate_gmv), commission: r0(m.stats.commission), actual: true })),
    ...P.months.map((m, i) => {
      const s = split(m.gross, i);
      return {
        label: m.label,
        gross: r0(m.gross),
        affiliate: r0(s.affiliate),
        commission: r0(s.commission),
        steps: m.steps,
        ...(i === 0 ? { next: true } : {}),
        ...(i === 0 && cur.booked ? { booked: r0(m.booked), bookedNote: `${cur.booked} of ${cur.days} days booked` } : {}),
      };
    }),
  ];

  const scenarios: KitForecastData["scenarios"] = CASE_KEYS.map((key) => ({
    key: LETTER[key],
    tone: TONE[key],
    title: P_.cases[key].title,
    name: P_.cases[key].name,
    perMonth: P.scenarios[SCEN[key]].map(r0),
    growth: rateOf[key].r,
    ...(key === "base" ? { base: true } : {}),
  }));

  // Cohort: measured months, then the base case expressed as implied creators.
  const cohortMonths = pull.months.slice(-cfg.pull.cohortMonths);
  const cohort = buildCohort(pull.videos, cohortMonths.map((m) => ({ key: m.key, label: labelOf(m, year), affiliateGmv: m.stats.affiliate_gmv })));
  const peak = cohort.reduce((best, r, i) => (r.active > cohort[best]!.active ? i : best), 0);
  cohort[peak] = { ...cohort[peak]!, peak: true };
  const lastFullCoh = [...cohort].reverse().find((r) => !r.m.includes("(1-")) ?? cohort[cohort.length - 1]!;
  const perActiveB = lastFullCoh.active ? lastFullCoh.perActive : 0;
  const implied: CohortRow[] = perActiveB
    ? months.filter((m) => !m.actual).map((m) => ({ m: `${m.label} (implied)`, active: r0((m.affiliate ?? 0) / perActiveB), perActive: r0(perActiveB), ret: null, neu: null, top50: null }))
    : [];

  // Settled months only: a part-elapsed month against a full one reads as a fall. Section 4 shows it as booked.
  const trend = pull.months.filter((m) => m !== partial).slice(-11).map((m) => ({ label: labelOf(m, year), gmv: r0(m.stats.total_gmv), affiliate: r0(m.stats.affiliate_gmv), videos: m.stats.videos_posted, adSpend: r0(m.stats.ad_spend) }));

  // GMV Max: cost line in every month; measured layer from the campaign pull.
  /** GMV per extra ad dollar at the current month's planned pace, through the same response the projection uses (halved above the measured range). */
  const marginalPerDollar = () => {
    const m0 = P.months[0]!;
    const days = cur.booked ? cur.days - cur.booked : cur.days;
    if (days <= 0) return fit.k ?? 0;
    const perDay = (m0.adSpend - (cur.booked ? mtd?.ad_spend ?? 0 : 0)) / days;
    return spendDelta(fit, days, perDay, perDay + 1000 / days) / 1000;
  };
  let paidLayer: KitForecastData["paidLayer"];
  const anySpend = settled.some((m) => m.stats.ad_spend > 0) || P.months.some((m) => m.adSpend > 0);
  if (cfg.gmvMax?.include !== false && anySpend) {
    const ads = (pull.gmvMax ?? []).filter((a) => a.spend > 0);
    const lastAds = ads[ads.length - 1];
    const top = lastAds ? [...lastAds.campaigns].sort((x, y) => y.spend - x.spend)[0] : undefined;
    const roas = (a: { spend: number; revenue: number }) => (a.spend ? a.revenue / a.spend : 0);
    const prevAds = ads.length > 1 ? ads[ads.length - 2] : undefined;
    const lbl = (key: string) => (histByKey.get(key) ? labelOf(histByKey.get(key)!, year) : monthOf(key));
    const planned = plan.some((x) => x != null);
    paidLayer = {
      campaign: top ? `${top.name}${top.roasTarget != null ? ` (ROAS target ${top.roasTarget}x)` : ""}${lastAds!.campaigns.length > 1 ? ` and ${lastAds!.campaigns.length - 1} more` : ""}` : "campaign detail unavailable",
      rows: ads.map((a) => ({ label: lbl(a.key), spend: r0(a.spend), revenue: r0(a.revenue), orders: a.orders })),
      spend: [...actualMonths.map((m) => r0(m.stats.ad_spend)), ...P.months.map((m) => r0(m.adSpend))],
      note:
        (prevAds && lastAds ? `Attributed ROAS went from ${roas(prevAds).toFixed(2)}x in ${lbl(prevAds.key)} to ${roas(lastAds).toFixed(2)}x in ${lbl(lastAds.key)}. ` : "") +
        (planned
          ? `Spend follows the plan in section 3 where one is set, and the last ${trailingDays} days' pace of $${fmtN(P.spendPerDay)}/day elsewhere; GMV moves with the measured response.`
          : `The forecast holds GMV Max spend at the last ${trailingDays} days' pace of $${fmtN(P.spendPerDay)}/day in every case.`) +
        (fit.k == null ? ` The spend response is not used: ${fit.reason}.` : ""),
      ...(fit.k != null ? { response: { organicPerDay: r0(fit.organicPerDay), perDollar: +fit.k.toFixed(2), r2: +fit.r2.toFixed(2), months: fit.n, maxSpendPerDay: r0(fit.maxSpendPerDay), marginalPerDollar: +marginalPerDollar().toFixed(2) } } : {}),
    };
  }

  // Assumptions table.
  const A = cfg.assumptions;
  const NAMES: Record<string, string> = { referral: "Platform referral fee", cogsPctMsrp: "Product cost", shipUnit: "Shipping", returns: "Returns" };
  const assumedValue = (key: string, v: number) => (key === "cogsPctMsrp" ? pc(v) + " of price" : key === "shipUnit" ? `$${v} per unit` : pc(v));
  const placeholders = (Object.entries(A) as Array<[string, Assumed]>).filter(([, v]) => v.placeholder);
  const phNames = placeholders.map(([key]) => NAMES[key]!.toLowerCase());
  const phList = phNames.join(", ").replace(/, ([^,]*)$/, " and $1");
  const phText = phNames.length ? `${phList.charAt(0).toUpperCase() + phList.slice(1)} ${phNames.length > 1 ? "are placeholders" : "is a placeholder"} until ${cfg.brand} confirms ${phNames.length > 1 ? "them" : "it"}.` : "";
  const seasonRows = fm.map((f, i) => `${monthOf(f.key)} ${seasonalFor(i).toFixed(2)}x`).join(", ");
  const anySeason = fm.some((_, i) => seasonalFor(i) !== 1);
  const assumptionNotes = [
    { label: "Run rate", value: `$${fmtN(ratePerDay)} GMV/day`, source: `Measured: ${trailing.from} to ${trailing.to}, the last ${trailing.days} days` },
    { label: "Affiliate commission", value: pc(commRate, 1) + " of affiliate GMV", source: `Measured: ${recentLabel} commission ÷ affiliate GMV` },
    { label: "Affiliate share", value: pc(affShare), source: `Measured: ${recentLabel} affiliate GMV ÷ total GMV; splits forecast GMV` },
    { label: "Revenue per unit", value: "$" + unit.toFixed(2), source: `Measured: ${recentLabel} total GMV ÷ units sold` },
    { label: "Samples per month", value: fmtN(samples), source: `Measured: ${recentLabel} average samples shipped, held in every case` },
    { label: "GMV Max response", value: fit.k != null ? `$${fit.k.toFixed(2)} GMV per ad $` : "not used", source: fit.k != null ? `Measured: ${fit.n} settled months, R² ${fit.r2.toFixed(2)}${fit.capped ? ", capped at attributed ROAS" : ""}` : `Not used: ${fit.reason}` },
    { label: "Seasonality", value: anySeason ? seasonRows : "None", source: anySeason ? fm.map((f, i) => `${monthOf(f.key)}: ${seasonalSource(i)}`).join("; ") : `Last year's index is used only ${RAMP_MONTHS}+ months after launch (section 2)` },
    ...CASE_KEYS.map((key) => ({ label: `Growth, ${key} case`, value: rateLabel(rateOf[key].r), source: rateOf[key].basis.charAt(0).toUpperCase() + rateOf[key].basis.slice(1) })),
    ...(Object.entries(A) as Array<[string, Assumed]>).map(([key, v]) => ({ label: NAMES[key] ?? key, value: assumedValue(key, v.value), source: (v.placeholder ? "Placeholder: " : "") + v.source })),
  ];

  const lastF = fm[fm.length - 1]!;
  const lastLabel = monthOf(lastF.key);
  const worstLast = P.scenarios.down[horizon - 1]!;
  const bestLast = P.scenarios.up[horizon - 1]!;
  const curP = P.months[0]!;
  const prevCoh = cohort[cohort.length - 2];
  const lastCoh = cohort[cohort.length - 1]!;
  const remDays = cur.days - cur.booked;

  const growthBlock: KitForecastData["growthComps"] = comps.length
    ? {
        intro: capNote,
        rows: comps.map((c) => ({ label: c.label, self: c.self, p25: c.p25, median: c.median, p75: c.p75, percentile: c.selfPercentile, n: c.n })),
        note:
          "Marketplace GMV is a different basis from the shop's own figures, so this compares changes, never levels. The upside case uses the latest median." +
          comps
            .filter((c) => c.atFloor || c.missing)
            .map((c) =>
              (c.atFloor ? ` ${c.label}: ${c.atFloor} panel brand${c.atFloor > 1 ? "s" : ""} fell out of the later export and ${c.atFloor > 1 ? "are" : "is"} counted at its lowest GMV, an upper bound on the change.` : "") +
              (c.missing ? ` ${c.label}: ${c.missing} panel brand${c.missing > 1 ? "s" : ""} missing from the later export ${c.missing > 1 ? "are" : "is"} left out (the capture has no floor for it), so the median leans high.` : ""),
            )
            .join(""),
      }
    : undefined;
  const yoyBlock: KitForecastData["yoy"] = {
    intro: `${cfg.brand}'s own daily GMV in each forecast period last year, against last year's version of the last ${trailingDays} days. An index is used as a seasonal lift only when last year's month was at least ${RAMP_MONTHS} months after launch; a launch-ramp month measures growth, not season.`,
    rows: yoy.map((y, i) => {
      const set = P_.seasonality?.[i];
      return { label: y.label, index: y.index == null ? null : +y.index.toFixed(2), used: y.usable && set == null, note: set != null ? `not used: the account team set ${set.toFixed(2)}x for this month; last year's index is shown for reference` : y.note };
    }),
  };

  return {
    brand: cfg.brand,
    asOf: pull.windowEnd,
    assumptions: { commission: +commRate.toFixed(4), unitPrice: +unit.toFixed(2), aov: +unit.toFixed(2), cogsPctMsrp: A.cogsPctMsrp.value, shipUnit: A.shipUnit.value, referral: A.referral.value, returns: A.returns.value, samplesPerMonth: samples },
    assumptionNotes,
    months,
    scenarios,
    sensitivity: {
      growth: P_.sensitivity.growth,
      cogs: P_.sensitivity.cogs,
      note: `Each row moves every forward month off the base path at one monthly rate; the booked part of ${curLabel} does not move. Columns move product cost${A.cogsPctMsrp.placeholder ? ", which is still a placeholder" : ""}. ${cfg.narrative.sensitivityNote ?? ""}`.trim(),
    },
    cohort: [...cohort, ...implied],
    comps: matrix,
    ...(growthBlock ? { growthComps: growthBlock } : {}),
    yoy: yoyBlock,
    trend,
    narrative: {
      heroDek: cfg.narrative.heroDek,
      heroStats: [
        { label: `${curLabel} GMV, base`, value: k(curP.gross), note: cur.booked ? `${k(curP.booked)} booked in ${cur.booked} days` : `${lastLabel} ${k(P.scenarios.base[horizon - 1]!)}` },
        { label: `${lastLabel} range`, value: `${k(worstLast)} to ${k(bestLast)}`, note: "worst to best case" },
        latest
          ? { label: "Peer comp", value: latest.selfPercentile == null ? "-" : `${Math.round(latest.selfPercentile * 100)}th pct`, note: `${sp(latest.self)} vs peer median ${sp(latest.median)}, ${latest.label}` }
          : { label: "Affiliate share", value: pc(affShare), note: recentLabel },
        { label: "Creator retention", value: lastCoh.ret == null ? "-" : pc(lastCoh.ret), note: prevCoh ? `${prevCoh.m} posters who posted again` : "vs prior month" },
      ],
      read: cfg.narrative.read,
      cohortIntro: `Posting creators per month from the full affiliate video roster, with affiliate GMV per posting creator. Retained = share of last month's posters who posted again. Top-50 kept = of the top 50 creators by lifetime GMV who posted last month, how many posted again. Rows marked implied are the base case's affiliate GMV divided by ${lastFullCoh.m}'s $${fmtN(perActiveB)} per creator; they restate the forecast, they do not drive it.`,
      cohortBanner: cfg.narrative.cohortBanner,
      compsIntro: cfg.narrative.compsIntro,
      compsBanner: cfg.narrative.compsBanner,
      trendNote: cfg.narrative.trendNote,
      reasons: CASE_KEYS.map((key) => ({
        title: P_.cases[key].title,
        tone: TONE[key],
        gap: `${cfg.narrative.reasons[key].why} Modelled at ${rateLabel(rateOf[key].r)}: ${rateOf[key].basis}.`,
        todo: cfg.narrative.reasons[key].todo,
      })),
      pnlIntro: `Base case. ${cur.booked ? `${curLabel} is $${fmtN(curP.booked)} booked in ${cur.booked} days plus the remaining ${remDays} days at the last ${trailing.days} days' $${fmtN(ratePerDay)}/day` : `${curLabel} is the whole month at the last ${trailing.days} days' $${fmtN(ratePerDay)}/day`}${anySeason ? " with the seasonal index in section 3" : ""}. Later months hold that daily rate${rateOf.base.r ? ` moving ${rateLabel(rateOf.base.r)}` : ""}. Commission stays at the measured ${pc(commRate, 1)} of affiliate GMV${paidLayer ? "; GMV Max spend is a cost below contribution" : ""}. ${phText}`.trim(),
      scenarioBanner: cfg.narrative.scenarioBanner,
      ...(cfg.narrative.paid ? { paid: cfg.narrative.paid } : {}),
      confidence: cfg.narrative.confidence,
    },
    ...(paidLayer ? { paidLayer } : {}),
    footerBasis: `Shop data through ${pull.windowEnd} · peers: ${compsBasis}`,
  };
}
