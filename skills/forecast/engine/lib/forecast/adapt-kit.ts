/**
 * adapt-kit — client config + pull + projection → the report kit's `forecast` page data. Pure.
 *
 * Every number on the page is computed here from the pull or the config. Prose that states numbers
 * is generated here too (hero stats, intros, the paid-layer note), so a re-pull cannot leave stale
 * figures in the copy. The config carries only judgement: the growth rates, the unconfirmed cost
 * inputs, the peer set, and the qualitative read.
 */
import { buildCohort, type CohortRow } from "./cohort.ts";
import type { ForecastPull, MonthPull } from "./pull.ts";
import { CASE_KEYS, forecastLabels, project, uniformRate, type Baseline, type CaseKey, type ProjectionConfig } from "./project.ts";

/** A cost input the shop's data cannot supply. `placeholder: true` until the client confirms it. */
export interface Assumed {
  value: number;
  source: string;
  placeholder?: boolean;
}

export interface ClientForecastConfig {
  client: string;
  brand: string;
  cruva_shop_id: string;
  pull: { historyMonths: number; cohortMonths: number };
  assumptions: { referral: Assumed; cogsPctMsrp: Assumed; shipUnit: Assumed; returns: Assumed };
  projection: ProjectionConfig;
  /** Include the GMV Max paid layer when the ads endpoint returns spend. Default true. */
  gmvMax?: { include: boolean };
  /** Peers from the marketplace brand search (same window and basis for every row). */
  comps: { basis: string; rows: Array<{ name: string; gmv: number; videos: number; creators: number; self?: boolean; note?: string }> };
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
  months: Array<{ label: string; gross: number; affiliate?: number; commission?: number; actual?: boolean; next?: boolean }>;
  scenarios: Array<{ key: string; tone: "down" | "base" | "up"; title: string; name: string; perMonth: number[]; growth?: number; base?: boolean }>;
  sensitivity?: { growth: number[]; cogs: number[]; note: string };
  cohort: CohortRow[];
  comps: ClientForecastConfig["comps"]["rows"];
  trend: Array<{ label: string; gmv: number; affiliate: number; videos: number }>;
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
  paidLayer?: { campaign: string; rows: Array<{ label: string; spend: number; revenue: number; orders: number }>; spend: number[]; note: string };
  footerBasis: string;
}

const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const TONE: Record<CaseKey, "down" | "base" | "up"> = { worst: "down", base: "base", best: "up" };
const LETTER: Record<CaseKey, string> = { worst: "A", base: "B", best: "C" };
const r0 = Math.round;
const k = (n: number) => (Math.abs(n) >= 1e6 ? "$" + (n / 1e6).toFixed(2) + "M" : "$" + (n / 1000).toFixed(1) + "K");
const fmtN = (n: number) => r0(n).toLocaleString("en-US");
const pc = (x: number, d = 0) => (x * 100).toFixed(d) + "%";
export const rateLabel = (r: number) => (r > 0 ? "+" : r < 0 ? "−" : "") + (Math.abs(r) * 100).toFixed(Number.isInteger(Math.round(r * 1000) / 10) ? 0 : 1) + "% a month";
const ratesLabel = (rs: number[]) => (rs.every((r) => r === rs[0]) ? rateLabel(rs[0]!) : rs.map((r) => rateLabel(r).replace(" a month", "")).join(", ") + " by month");

function monthIndex(m: MonthPull): number {
  return Number(m.key.slice(5, 7)) - 1;
}
/** "Sep", "Nov '25" (other year than the baseline), "Sep (1-27)" (partial). */
function labelOf(m: MonthPull, baselineYear: string): string {
  const base = SHORT[monthIndex(m)]! + (m.key.slice(0, 4) !== baselineYear ? ` '${m.key.slice(2, 4)}` : "");
  return m.days < m.monthDays ? `${base} (1-${m.days})` : base;
}

export function adaptToKit(cfg: ClientForecastConfig, pull: ForecastPull): KitForecastData {
  if (pull.months.length < cfg.pull.cohortMonths + 1) throw new Error(`need at least ${cfg.pull.cohortMonths + 1} months of history for a ${cfg.pull.cohortMonths}-month cohort; the pull has ${pull.months.length}.`);
  const last = pull.months[pull.months.length - 1]!;
  const year = last.key.slice(0, 4);
  const partial = last.days < last.monthDays;
  const RR = last.monthDays / last.days;
  const st = last.stats;
  const bLabel = SHORT[monthIndex(last)]!;
  const baseline: Baseline = { label: partial ? `${bLabel} (run-rate)` : bLabel, total: st.total_gmv * RR, affiliate: st.affiliate_gmv * RR, commission: st.commission * RR };
  if (!st.affiliate_gmv || !st.total_units_sold) throw new Error(`the baseline month ${last.key} has no affiliate GMV or no units; a forecast cannot compound from zero.`);

  const labels = forecastLabels(monthIndex(last), cfg.projection.horizon);
  const P = project(baseline, cfg.projection, labels);
  const base = P.cases.base;
  const A = cfg.assumptions;

  const commRate = st.commission / st.affiliate_gmv;
  const unit = st.total_gmv / st.total_units_sold;
  const samples = r0(st.samples_shipped * RR);

  // months: the baseline actual, then the base case
  const months: KitForecastData["months"] = [
    { label: baseline.label, gross: r0(baseline.total), affiliate: r0(baseline.affiliate), commission: r0(baseline.commission), actual: true },
    ...base.months.map((m, i) => ({ label: m.label, gross: r0(m.gross), affiliate: r0(m.affiliate), commission: r0(m.commission), ...(i === 0 ? { next: true } : {}) })),
  ];

  const scenarios: KitForecastData["scenarios"] = CASE_KEYS.map((c) => {
    const pc_ = P.cases[c];
    const u = uniformRate(pc_);
    return {
      key: LETTER[c],
      tone: TONE[c],
      title: cfg.projection.cases[c].title,
      name: cfg.projection.cases[c].name,
      perMonth: pc_.months.map((m) => r0(m.gross)),
      ...(u != null ? { growth: u } : {}),
      ...(c === "base" ? { base: true } : {}),
    };
  });

  // cohort: measured months, then the base case expressed as implied creators
  const cohortMonths = pull.months.slice(-cfg.pull.cohortMonths);
  const cohort = buildCohort(pull.videos, cohortMonths.map((m) => ({ key: m.key, label: labelOf(m, year), affiliateGmv: m.stats.affiliate_gmv })));
  const peak = cohort.reduce((best, r, i) => (r.active > cohort[best]!.active ? i : best), 0);
  cohort[peak] = { ...cohort[peak]!, peak: true };
  const lastCoh = cohort[cohort.length - 1]!;
  const perActiveB = lastCoh.active ? baseline.affiliate / lastCoh.active : 0;
  const implied: CohortRow[] = perActiveB
    ? base.months.map((m) => ({ m: `${m.label} (implied)`, active: r0(m.affiliate / perActiveB), perActive: r0(perActiveB), ret: null, neu: null, top50: null }))
    : [];

  const trend = pull.months.slice(-11).map((m) => ({ label: labelOf(m, year), gmv: r0(m.stats.total_gmv), affiliate: r0(m.stats.affiliate_gmv), videos: m.stats.videos_posted }));

  // GMV Max: measured months with spend; forward spend held at the baseline month's pace
  let paidLayer: KitForecastData["paidLayer"];
  const ads = cfg.gmvMax?.include === false ? null : pull.gmvMax;
  if (ads && ads.some((a) => a.spend > 0)) {
    const byKey = new Map(pull.months.map((m) => [m.key, m]));
    const live = ads.filter((a) => a.spend > 0);
    const lastAds = ads[ads.length - 1]!;
    const pace = r0(lastAds.spend * RR);
    const top = [...lastAds.campaigns].sort((x, y) => y.spend - x.spend)[0];
    const roas = (a: { spend: number; revenue: number }) => (a.spend ? a.revenue / a.spend : 0);
    const prevAds = live.length > 1 ? live[live.length - 2]! : null;
    const overlap = lastAds.revenue > st.total_gmv;
    paidLayer = {
      campaign: top ? `${top.name}${top.roasTarget != null ? ` (ROAS target ${top.roasTarget}x)` : ""}${lastAds.campaigns.length > 1 ? ` and ${lastAds.campaigns.length - 1} more` : ""}` : "no live campaign in the baseline month",
      rows: live.map((a) => ({ label: labelOf(byKey.get(a.key)!, year), spend: r0(a.spend), revenue: r0(a.revenue), orders: a.orders })),
      spend: months.map(() => pace),
      note:
        (prevAds ? `ROAS went from ${roas(prevAds).toFixed(2)}x in ${labelOf(byKey.get(prevAds.key)!, year)} to ${roas(lastAds).toFixed(2)}x in ${labelOf(last, year)}. ` : "") +
        (overlap ? `${labelOf(last, year)} attributed revenue (${k(lastAds.revenue)}) is higher than total shop GMV (${k(st.total_gmv)}), which confirms the overlap. ` : "") +
        `The forecast holds GMV Max spend at ${bLabel}'s ${partial ? "30-day " : ""}pace of $${fmtN(pace)} a month in every case.`,
    };
  }

  const placeholders = (Object.entries(A) as Array<[string, Assumed]>).filter(([, v]) => v.placeholder);
  const NAMES: Record<string, string> = { referral: "Platform referral fee", cogsPctMsrp: "Product cost", shipUnit: "Shipping", returns: "Returns" };
  const assumedValue = (key: string, v: number) => (key === "cogsPctMsrp" ? pc(v) + " of price" : key === "shipUnit" ? `$${v} per order` : pc(v));
  const phNames = placeholders.map(([key]) => NAMES[key]!.toLowerCase());
  const phList = phNames.join(", ").replace(/, ([^,]*)$/, " and $1");
  const phText = phNames.length ? `${phList.charAt(0).toUpperCase() + phList.slice(1)} ${phNames.length > 1 ? "are placeholders" : "is a placeholder"} until ${cfg.brand} confirms ${phNames.length > 1 ? "them" : "it"}.` : "";
  const season = cfg.projection.seasonality;

  const assumptionNotes = [
    { label: "Affiliate commission", value: pc(commRate, 1) + " of affiliate GMV", source: `Measured: ${bLabel} commission ÷ ${bLabel} affiliate GMV` },
    { label: "Revenue per unit", value: "$" + unit.toFixed(2), source: `Measured: ${bLabel} total GMV ÷ units sold` },
    { label: "Samples per month", value: fmtN(samples), source: `Measured: ${bLabel} samples shipped${partial ? ", 30-day run-rate" : ""}, held in every case` },
    ...CASE_KEYS.map((c) => {
      const p = P.cases[c];
      const same = p.affiliateRates.every((r, i) => r === p.nonAffiliateRates[i]);
      return {
        label: `Growth, ${c} case`,
        value: same ? ratesLabel(p.affiliateRates) : `affiliate ${ratesLabel(p.affiliateRates)}; other ${ratesLabel(p.nonAffiliateRates)}`,
        source: "Set by the account team; section 9 shows the range",
      };
    }),
    { label: "Seasonality", value: season ? season.map((s, i) => `${labels[i]} x${s}`).join(", ") : "None", source: season ? "Set by the account team" : "Not modelled; last year's Q4 is not used as a multiplier" },
    ...(Object.entries(A) as Array<[string, Assumed]>).map(([key, v]) => ({ label: NAMES[key] ?? key, value: assumedValue(key, v.value), source: (v.placeholder ? "Placeholder: " : "") + v.source })),
  ];

  const worstLast = P.cases.worst.months[P.cases.worst.months.length - 1]!;
  const bestLast = P.cases.best.months[P.cases.best.months.length - 1]!;
  const baseFirst = base.months[0]!;
  const baseLast = base.months[base.months.length - 1]!;
  const prevCoh = cohort[cohort.length - 2];
  const lastLabel = labels[labels.length - 1]!;

  return {
    brand: cfg.brand,
    asOf: pull.windowEnd,
    assumptions: { commission: +commRate.toFixed(4), unitPrice: +unit.toFixed(2), aov: +unit.toFixed(2), cogsPctMsrp: A.cogsPctMsrp.value, shipUnit: A.shipUnit.value, referral: A.referral.value, returns: A.returns.value, samplesPerMonth: samples },
    assumptionNotes,
    months,
    scenarios,
    sensitivity: {
      growth: cfg.projection.sensitivity.growth,
      cogs: cfg.projection.sensitivity.cogs,
      note: `Each row compounds every GMV line from ${baseline.label} at one monthly rate for ${labels.join(", ")}. Columns move product cost${A.cogsPctMsrp.placeholder ? ", which is still a placeholder" : ""}. ${cfg.narrative.sensitivityNote ?? ""}`.trim(),
    },
    cohort: [...cohort, ...implied],
    comps: cfg.comps.rows,
    trend,
    narrative: {
      heroDek: cfg.narrative.heroDek,
      heroStats: [
        { label: `${baseFirst.label} GMV, base`, value: k(baseFirst.gross), note: `${lastLabel} ${k(baseLast.gross)} · ${baseline.label} ${k(baseline.total)}` },
        { label: `${lastLabel} range`, value: `${k(worstLast.gross)} to ${k(bestLast.gross)}`, note: "worst to best case" },
        { label: "Affiliate share", value: pc(st.affiliate_gmv / st.total_gmv), note: labelOf(last, year) },
        { label: "Creator retention", value: lastCoh.ret == null ? "-" : pc(lastCoh.ret), note: prevCoh ? `${prevCoh.m} posters who posted again` : "vs prior month" },
      ],
      read: cfg.narrative.read,
      cohortIntro: `Posting creators per month from the full affiliate video roster, with affiliate GMV per posting creator. Retained = share of last month's posters who posted again. Top-50 kept = of the top 50 creators by lifetime GMV who posted last month, how many posted again. Rows marked implied are the base case's affiliate GMV divided by ${bLabel}'s $${fmtN(perActiveB)} per creator; they restate the forecast, they do not drive it.`,
      cohortBanner: cfg.narrative.cohortBanner,
      compsIntro: cfg.narrative.compsIntro,
      compsBanner: cfg.narrative.compsBanner,
      trendNote: cfg.narrative.trendNote,
      reasons: CASE_KEYS.map((c) => ({
        title: cfg.projection.cases[c].title,
        tone: TONE[c],
        gap: `${cfg.narrative.reasons[c].why} Modelled at ${ratesLabel(P.cases[c].affiliateRates)}.`,
        todo: cfg.narrative.reasons[c].todo,
      })),
      pnlIntro: `Base case. ${partial ? `${baseline.label} is the 30-day run-rate of ${bLabel} 1-${last.days}` : `${bLabel} is the settled month`}. ${labels.join(", ")} compound every GMV line at ${ratesLabel(base.affiliateRates)}${season ? " with the seasonal index in section 3" : ""}; commission stays at the measured ${pc(commRate, 1)} of affiliate GMV. ${phText}`.trim(),
      scenarioBanner: cfg.narrative.scenarioBanner,
      ...(cfg.narrative.paid ? { paid: cfg.narrative.paid } : {}),
      confidence: cfg.narrative.confidence,
    },
    ...(paidLayer ? { paidLayer } : {}),
    footerBasis: `Shop data through ${pull.windowEnd} · peers: ${cfg.comps.basis}`,
  };
}
