/**
 * Page: affiliate P&L forecast. Skin B.
 *
 * The forecast canon (skills/forecast in the library) on the house chassis:
 * 1 creator retention & efficiency → 2 competitor funnel matrix → 3 revenue
 * trend + assumptions → 4 monthly P&L → 5 where each GMV dollar goes →
 * 6 month waterfall → 7 scenario bottom line → 8 paid layer →
 * 9 sensitivity (forward contribution by monthly growth rate and product cost).
 *
 * The page does no projecting. `months` and `scenarios[].perMonth` arrive
 * computed by the forecast engine. The sensitivity grid re-runs the same
 * compounding so its base cell reproduces the base scenario card exactly: from
 * the actual month by default, or, when forecast months carry `steps`, from
 * the engine's hold path (each month scaled by ((1 + r) / (1 + base))^steps).
 *
 * Optional blocks, each rendered only when present: `months[].booked` (GMV
 * already booked in a part-elapsed month), `growthComps` and `yoy` (section 2),
 * `trend[].adSpend` (section 3), and `paidLayer.response` (section 8, the
 * measured GMV-per-ad-dollar response and the economics of the next $1,000).
 * With `paidLayer`, GMV Max spend is a cost in sections 4 to 7 and 9.
 *
 * Sections 5 and 6 cover the month flagged `next`. When that month carries
 * `booked` it is the current, part-elapsed month and the page says so.
 *
 * The P&L identity is the engine's `pnl()` verbatim (whole-shop: every per-order
 * cost runs on total GMV, commission only on the affiliate slice), so a config
 * rendered here and by the engine carries identical numbers.
 */
import type { Page } from "../kit/page.ts";
import { banner, basisTag, esc, hero, houseDocument, kpiRow, kpiTile, numberedH2, rankedBars, scoreTiles, stackBar, strategyCards, tableWrap, trajectory, type Tone } from "../kit/index.ts";
import { compact, fmt, money, moneyK, nn, pct } from "../kit/format.ts";

export interface ForecastAssumptions {
  commission: number;
  unitPrice: number;
  aov: number;
  cogsPctMsrp: number;
  shipUnit: number;
  referral: number;
  returns: number;
  samplesPerMonth: number;
}

export interface ForecastMonth {
  label: string;
  gross: number;
  affiliate?: number;
  commission?: number;
  actual?: boolean;
  next?: boolean;
  /** GMV already booked in this month when it is part-elapsed. */
  booked?: number;
  /** e.g. "25 of 30 days booked". */
  bookedNote?: string;
  /** Compounding periods from the hold path; the sensitivity grid uses it when present. 0 = rates do not move this month. */
  steps?: number;
}

export interface ForecastData {
  brand: string;
  asOf: string;
  assumptions: ForecastAssumptions;
  /** Which assumptions are client-confirmed vs placeholders, one line each. */
  assumptionNotes: Array<{ label: string; value: string; source: string }>;
  months: ForecastMonth[];
  /** `growth` is the monthly rate the engine compounded (display + sensitivity marker). */
  scenarios: Array<{ key: string; tone: "down" | "base" | "up"; title: string; name: string; perMonth: number[]; growth?: number; base?: boolean }>;
  /** Forward contribution grid: rows = monthly growth rates, columns = product cost as a share of price. */
  sensitivity?: { growth: number[]; cogs: number[]; note: string };
  cohort: Array<{ m: string; active: number; perActive: number; ret: number | null; neu: number | null; top50: string | null; peak?: boolean }>;
  /** `creators` is optional: leave it out when the source's creator count does not follow the window; the column then hides. */
  comps: Array<{ name: string; gmv: number; videos: number; creators?: number; self?: boolean; note?: string }>;
  /** Growth against a scale-matched peer panel per pair of windows. Changes are ratios − 1; percentile is 0..1. */
  growthComps?: { intro: string; rows: Array<{ label: string; self: number | null; p25: number | null; median: number | null; p75: number | null; percentile: number | null; n: number }>; note: string };
  /** The shop's own same period last year, as a level index on the current run rate. */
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
  /** GMV Max, measured. `spend` per P&L month (aligned to `months`) is subtracted below contribution. */
  paidLayer?: {
    campaign: string;
    rows: Array<{ label: string; spend: number; revenue: number; orders: number }>;
    spend: number[];
    note: string;
    /** Measured response: shop GMV/day = organicPerDay + perDollar × GMV Max spend/day, fitted over `months` settled months. */
    response?: {
      organicPerDay: number;
      perDollar: number;
      r2: number;
      months: number;
      maxSpendPerDay: number;
      /** GMV per extra ad dollar at the flagged month's planned daily spend (perDollar inside the measured range, half above it). The page uses perDollar when absent. */
      marginalPerDollar?: number;
    };
  };
  footerBasis: string;
}

interface PL { gross: number; affiliate: number; units: number; netGMV: number; returns: number; referral: number; commission: number; cogs: number; shipping: number; samples: number; contribution: number; marginPct: number }

/** The forecast engine's P&L identity, unchanged. */
export function pnl(m: { gross: number; affiliate?: number; commission?: number }, a: ForecastAssumptions): PL {
  const gross = m.gross;
  const affiliate = m.affiliate ?? gross;
  const cogsUnit = a.cogsPctMsrp * a.unitPrice;
  const units = gross / a.unitPrice;
  const returns = a.returns * gross;
  const netGMV = gross - returns;
  const referral = a.referral * netGMV;
  const commission = m.commission ?? a.commission * affiliate * (1 - a.returns);
  const cogs = cogsUnit * units;
  const shipping = a.shipUnit * units;
  const samples = a.samplesPerMonth * cogsUnit;
  const contribution = netGMV - referral - commission - cogs - shipping - samples;
  return { gross, affiliate, units, netGMV, returns, referral, commission, cogs, shipping, samples, contribution, marginPct: gross ? contribution / gross : 0 };
}

const rateLabel = (r: number) => (r > 0 ? "+" : r < 0 ? "−" : "") + (Math.abs(r) * 100).toFixed(Number.isInteger(Math.round(r * 1000) / 10) ? 0 : 1) + "% a month";

const SCEN_TONE: Record<"down" | "base" | "up", Tone> = { down: "bad", base: "hold", up: "good" };

const page: Page<ForecastData> = {
  name: "forecast",
  description: "Affiliate P&L forecast: creator cohort, peer matrix, GMV trend, monthly P&L, month waterfall, down/base/up scenarios.",
  skin: "B",
  shape: {
    brand: "string",
    asOf: "string",
    assumptions: { commission: "number", unitPrice: "number", aov: "number", cogsPctMsrp: "number", shipUnit: "number", referral: "number", returns: "number", samplesPerMonth: "number" },
    assumptionNotes: [{ label: "string", value: "string", source: "string" }],
    months: [{ label: "string", gross: "number", affiliate: "number?", commission: "number?", actual: "boolean?", next: "boolean?", booked: "number?", bookedNote: "string?", steps: "number?" }],
    scenarios: [{ key: "string", tone: "string", title: "string", name: "string", perMonth: ["number"], growth: "number?", base: "boolean?" }],
    sensitivity: { "?": "boolean?", growth: ["number"], cogs: ["number"], note: "string" },
    cohort: [{ m: "string", active: "number", perActive: "number", ret: "number?", neu: "number?", top50: "string?", peak: "boolean?" }],
    comps: [{ name: "string", gmv: "number", videos: "number", creators: "number?", self: "boolean?", note: "string?" }],
    growthComps: { "?": "boolean?", intro: "string", rows: [{ label: "string", self: "number?", p25: "number?", median: "number?", p75: "number?", percentile: "number?", n: "number" }], note: "string" },
    yoy: { "?": "boolean?", intro: "string", rows: [{ label: "string", index: "number?", used: "boolean", note: "string" }] },
    trend: [{ label: "string", gmv: "number", affiliate: "number", videos: "number", adSpend: "number?" }],
    narrative: {
      heroDek: "string",
      heroStats: [{ label: "string", value: "string", note: "string" }],
      read: { headline: "string", body: "string", tone: "string" },
      cohortIntro: "string",
      cohortBanner: "string",
      compsIntro: "string",
      compsBanner: "string",
      trendNote: "string",
      reasons: [{ title: "string", tone: "string", gap: "string", todo: "string" }],
      pnlIntro: "string",
      scenarioBanner: "string",
      paid: "string?",
      confidence: "string",
    },
    paidLayer: {
      "?": "boolean?",
      campaign: "string",
      rows: [{ label: "string", spend: "number", revenue: "number", orders: "number" }],
      spend: ["number"],
      note: "string",
      response: { "?": "boolean?", organicPerDay: "number", perDollar: "number", r2: "number", months: "number", maxSpendPerDay: "number", marginalPerDollar: "number?" },
    },
    footerBasis: "string",
  },
  example: {
    brand: "Example Brand",
    asOf: "2026-09-28",
    assumptions: { commission: 0.15, unitPrice: 25, aov: 25, cogsPctMsrp: 0.25, shipUnit: 5, referral: 0.06, returns: 0.05, samplesPerMonth: 200 },
    assumptionNotes: [
      { label: "Commission", value: "15%", source: "measured" },
      { label: "Product cost", value: "25% of MSRP", source: "placeholder, confirm" },
    ],
    months: [
      { label: "Sep", gross: 50000, affiliate: 30000, commission: 4500, actual: true },
      { label: "Oct", gross: 54000, affiliate: 32400, commission: 4860, actual: true },
      { label: "Nov", gross: 60000, affiliate: 36000, commission: 5400, next: true, booked: 40000, bookedNote: "20 of 30 days booked", steps: 0 },
      { label: "Dec", gross: 62000, affiliate: 37200, commission: 5580, steps: 1 },
    ],
    scenarios: [
      { key: "A", tone: "down", title: "A · Worst case", name: "Seeding slows", perMonth: [60000, 55800], growth: -0.1 },
      { key: "B", tone: "base", title: "B · Base case", name: "Hold the run rate", perMonth: [60000, 62000], growth: 0, base: true },
      { key: "C", tone: "up", title: "C · Best case", name: "Keep pace with peers", perMonth: [60000, 71300], growth: 0.15 },
    ],
    sensitivity: { growth: [-0.2, -0.1, 0, 0.1, 0.2], cogs: [0.15, 0.25, 0.35], note: "Example sensitivity note." },
    cohort: [
      { m: "Aug", active: 100, perActive: 200, ret: 0.2, neu: 80, top50: "4 / 10" },
      { m: "Sep", active: 180, perActive: 170, ret: 0.22, neu: 150, top50: "6 / 11", peak: true },
    ],
    comps: [
      { name: "Example Brand", gmv: 50000, videos: 300, self: true },
      { name: "Peer One", gmv: 55000, videos: 280 },
      { name: "Peer Two", gmv: 46000, videos: 410 },
    ],
    growthComps: {
      intro: "Example: each window's panel is the category brands within 2x of this shop's GMV in the earlier window.",
      rows: [
        { label: "Aug → Sep", self: 0.05, p25: -0.08, median: 0.06, p75: 0.2, percentile: 0.47, n: 120 },
        { label: "Sep → Oct", self: 0.1, p25: -0.02, median: 0.08, p75: 0.25, percentile: 0.55, n: 131 },
      ],
      note: "Example: marketplace GMV is a different basis from the shop's own, so this compares changes, never levels.",
    },
    yoy: {
      intro: "Example: last year's daily rate in each period against last year's version of the run-rate window.",
      rows: [
        { label: "Nov 21-30", index: 1.4, used: false, note: "Example: last year was inside the launch ramp, so it is shown but not used" },
        { label: "Dec", index: 1.2, used: false, note: "Example: same reason" },
      ],
    },
    trend: [
      { label: "Aug", gmv: 40000, affiliate: 20000, videos: 200, adSpend: 7000 },
      { label: "Sep", gmv: 50000, affiliate: 30000, videos: 300, adSpend: 8000 },
      { label: "Oct", gmv: 54000, affiliate: 32400, videos: 320, adSpend: 9000 },
    ],    narrative: {
      heroDek: "Next month's GMV and contribution, built from the creator cohort.",
      heroStats: [
        { label: "Next month GMV", value: "$52K", note: "base case" },
        { label: "Affiliate share", value: "60%", note: "Sep" },
        { label: "Active creators", value: "180", note: "Sep" },
        { label: "Retention", value: "22%", note: "Sep vs Aug" },
      ],
      read: { headline: "example read", body: "Example body.", tone: "" },
      cohortIntro: "Example cohort intro.",
      cohortBanner: "Example cohort banner.",
      compsIntro: "Example comps intro.",
      compsBanner: "Example comps banner.",
      trendNote: "Example trend note.",
      reasons: [
        { title: "Down", tone: "down", gap: "Why it falls.", todo: "What prevents it." },
        { title: "Base", tone: "base", gap: "Why it holds.", todo: "What keeps it there." },
        { title: "Up", tone: "up", gap: "Why it grows.", todo: "What unlocks it." },
      ],
      pnlIntro: "Example P&L intro.",
      scenarioBanner: "Example scenario banner.",
      confidence: "Example confidence note.",
    },
    paidLayer: {
      campaign: "Example campaign",
      rows: [
        { label: "Sep", spend: 8000, revenue: 20000, orders: 800 },
        { label: "Oct", spend: 9000, revenue: 22500, orders: 900 },
      ],
      spend: [8000, 9000, 9500, 9800],
      note: "Example: GMV Max spend holds at the recent daily pace in every case.",
      response: { organicPerDay: 1200, perDollar: 1.8, r2: 0.82, months: 6, maxSpendPerDay: 400, marginalPerDollar: 1.8 },
    },
    footerBasis: "Example data",  },
  render(d, doc) {
    const a = d.assumptions;
    const N = d.narrative;
    const pls = d.months.map((m) => ({ m, pl: pnl(m, a) }));
    const fc = d.months.filter((m) => !m.actual);
    const next = pls.find((x) => x.m.next) ?? pls.find((x) => !x.m.actual) ?? pls[0]!;
    const isCurrent = next.m.booked != null;
    const byLabel = Object.fromEntries(pls.map((x) => [x.m.label, x.pl]));
    const hasAff = d.months.some((m) => m.affiliate != null);
    const sMoney = (n: number) => (n < 0 ? "−" + money(-n) : money(n));
    const sMoneyK = (n: number) => (n < 0 ? "−" + moneyK(-n) : moneyK(n));
    const sPct = (x: number | null) => (x == null ? "-" : (x >= 0 ? "+" : "−") + Math.abs(x * 100).toFixed(1) + "%");
    const adsAt = (i: number) => (d.paidLayer ? d.paidLayer.spend[i] ?? 0 : 0);
    const lastAct = [...pls].reverse().find((x) => x.m.actual);

    const heroBlock = hero({
      eyebrow: "TikTok Shop · Affiliate Program Forecast",
      title: `${esc(d.brand)}: Affiliate P&L Forecast`,
      dek: esc(N.heroDek),
      metaline: `<b>${esc(d.brand)}</b> &nbsp;·&nbsp; as of ${esc(d.asOf)} &nbsp;·&nbsp; ${isCurrent ? "current month" : "next month"}: ${esc(next.m.label)}`,
      extra: kpiRow(N.heroStats.map((s) => kpiTile({ label: s.label, value: s.value, note: s.note }))),
    });
    const read = banner(`<span class="bh">The read: ${esc(N.read.headline)}</span>${esc(N.read.body)}`, (["", "warn", "alert"].includes(N.read.tone) ? N.read.tone : "") as "" | "warn" | "alert");

    // 1 cohort
    const cohortRows = d.cohort
      .map((c) => `<tr${c.peak ? ' class="hl"' : ""}><td class="text"><b>${esc(c.m)}</b></td><td class="num">${fmt(c.active)}</td><td class="num">${money(c.perActive)}</td><td class="num">${pct(c.ret)}</td><td class="num">${nn(c.neu, fmt)}</td><td class="num">${esc(c.top50 ?? "-")}</td></tr>`)
      .join("");
    const s1 = `${numberedH2(1, "Creator retention and efficiency")}
<p class="sub">${esc(N.cohortIntro)}</p>
${tableWrap(`<table><thead><tr><th class="text">Month</th><th class="num">Posting creators</th><th class="num">Affiliate GMV / creator</th><th class="num">Retained vs prior</th><th class="num">New creators</th><th class="num">Top-50 kept</th></tr></thead><tbody>${cohortRows}</tbody></table>`, { fit: true })}
${trajectory({ points: d.cohort.map((c) => ({ label: c.m, bar: c.active, line: c.perActive })), barLabel: "Posting creators", lineLabel: "Affiliate GMV per creator", fmtBar: compact, fmtLine: moneyK })}
${banner(esc(N.cohortBanner), "warn")}`;

    // 2 comps
    const comps = d.comps.slice().sort((x, y) => y.gmv - x.gmv);
    const showCreators = comps.some((c) => c.creators != null);
    const compRows = comps
      .map((c) => `<tr${c.self ? ' class="hl"' : ""}><td class="text"><b>${esc(c.name)}</b>${c.note ? `<span class="cap">${esc(c.note)}</span>` : ""}</td><td class="num">${moneyK(c.gmv)}</td>${showCreators ? `<td class="num">${nn(c.creators, fmt)}</td>` : ""}<td class="num">${fmt(c.videos)}</td><td class="num">${c.videos ? money(c.gmv / c.videos) : "-"}</td>${showCreators ? `<td class="num">${c.creators ? money(c.gmv / c.creators) : "-"}</td>` : ""}</tr>`)
      .join("");
    const G = d.growthComps;
    const growthTable = G
      ? `<h3>Growth against scale-matched peers</h3>
<p class="sub">${esc(G.intro)}</p>
${tableWrap(`<table><thead><tr><th class="text">Window</th><th class="num">This shop</th><th class="num">Peers p25</th><th class="num">Peers median</th><th class="num">Peers p75</th><th class="num">Gap to median</th><th class="num">Percentile</th><th class="num">Peers</th></tr></thead><tbody>${G.rows
          .map((r) => {
            const gap = r.self != null && r.median != null ? r.self - r.median : null;
            const cls = (x: number | null) => (x == null ? "muted" : x >= 0 ? "delta-pos" : "delta-neg");
            return `<tr><td class="text"><b>${esc(r.label)}</b></td><td class="num ${cls(r.self)}">${sPct(r.self)}</td><td class="num">${sPct(r.p25)}</td><td class="num">${sPct(r.median)}</td><td class="num">${sPct(r.p75)}</td><td class="num ${cls(gap)}">${gap == null ? "-" : (gap >= 0 ? "+" : "−") + Math.abs(gap * 100).toFixed(1) + " pts"}</td><td class="num">${r.percentile == null ? "-" : Math.round(r.percentile * 100) + "th"}</td><td class="num">${fmt(r.n)}</td></tr>`;
          })
          .join("")}</tbody></table>`, { fit: true })}
<p class="legend">${esc(G.note)} ${basisTag("marketplace-attributed")}</p>`
      : "";
    const Y = d.yoy;
    const yoyTable = Y
      ? `<h3>Same period last year</h3>
<p class="sub">${esc(Y.intro)}</p>
${tableWrap(`<table><thead><tr><th class="text">Forecast period</th><th class="num">Last year's index</th><th class="text">In the forecast?</th><th class="text">Why</th></tr></thead><tbody>${Y.rows
          .map((r) => `<tr><td class="text"><b>${esc(r.label)}</b></td><td class="num">${r.index == null ? "-" : r.index.toFixed(2) + "x"}</td><td class="text">${r.used ? "<b>Used</b>" : "Not used"}</td><td class="text muted">${esc(r.note)}</td></tr>`)
          .join("")}</tbody></table>`, { fit: true })}`
      : "";
    const s2 = `${numberedH2(2, G || Y ? "Competitor comps" : "Competitor funnel matrix")}
<p class="sub">${esc(N.compsIntro)}</p>
${growthTable}${yoyTable}${G || Y ? `<h3>Funnel matrix</h3>` : ""}
${tableWrap(`<table><thead><tr><th class="text">Brand</th><th class="num">GMV</th>${showCreators ? `<th class="num">Creators</th>` : ""}<th class="num">Videos</th><th class="num">GMV / video</th>${showCreators ? `<th class="num">GMV / creator</th>` : ""}</tr></thead><tbody>${compRows}</tbody></table>`, { fit: true })}
<p class="legend">Every row from the same marketplace window and basis. ${basisTag("marketplace-attributed · 30 days")}</p>
${banner(esc(N.compsBanner), "")}`;

    // 3 trend + assumptions + reasons
    const showAds = d.trend.some((t) => t.adSpend != null);
    const trendRows = d.trend
      .map((t, i) => {
        const prev = d.trend[i - 1];
        const mom = prev && prev.gmv ? (t.gmv - prev.gmv) / prev.gmv : null;
        const adCells = showAds ? `<td class="num">${nn(t.adSpend, moneyK)}</td><td class="num">${t.adSpend ? "$" + (t.gmv / t.adSpend).toFixed(2) : "-"}</td>` : "";
        return `<tr><td class="text"><b>${esc(t.label)}</b></td><td class="num">${moneyK(t.gmv)}</td><td class="num">${moneyK(t.affiliate)}</td><td class="num">${fmt(t.videos)}</td><td class="num">${t.videos ? money(t.affiliate / t.videos) : "-"}</td>${adCells}<td class="num ${mom == null ? "muted" : mom >= 0 ? "delta-pos" : "delta-neg"}">${mom == null ? "-" : (mom >= 0 ? "+" : "") + (mom * 100).toFixed(0) + "%"}</td></tr>`;
      })
      .join("");
    const noteRows = d.assumptionNotes.map((n) => `<tr><td class="text"><b>${esc(n.label)}</b></td><td class="num">${esc(n.value)}</td><td class="text muted">${esc(n.source)}</td></tr>`).join("");
    const s3 = `${numberedH2(3, "Revenue trend and assumptions")}
<p class="sub">${esc(N.trendNote)}</p>
${tableWrap(`<table><thead><tr><th class="text">Month</th><th class="num">Total GMV</th><th class="num">Affiliate GMV</th><th class="num">Videos posted</th><th class="num">Affiliate GMV / video</th>${showAds ? `<th class="num">GMV Max spend</th><th class="num">Total GMV per ad $</th>` : ""}<th class="num">MoM total</th></tr></thead><tbody>${trendRows}</tbody></table>`, { fit: true })}
${tableWrap(`<table><thead><tr><th class="text">Assumption</th><th class="num">Value</th><th class="text">Source</th></tr></thead><tbody>${noteRows}</tbody></table>`, { fit: true })}
${strategyCards(N.reasons.map((r) => ({ title: r.title, chip: r.tone === "base" ? "Base case" : r.tone === "up" ? "Upside" : "Downside", chipTone: SCEN_TONE[r.tone], gap: r.gap, todo: r.todo })))}`;

    // 4 P&L
    const line = (label: string, f: (p: PL) => number, cls = "", neg = true) =>
      `<tr${cls ? ` class="${cls}"` : ""}><td class="text">${label}</td>${pls.map((x) => `<td class="num">${neg && f(x.pl) ? "(" + money(f(x.pl)) + ")" : sMoney(f(x.pl))}</td>`).join("")}</tr>`;
    const head = pls.map((x) => `<th class="num">${esc(x.m.label)}${x.m.actual ? " (act)" : x.m.next ? (isCurrent ? " ▸ current" : " ▸ next") : ""}${x.m.bookedNote ? `<span class="cap">${esc(x.m.bookedNote)}</span>` : ""}</th>`).join("");
    const hasBooked = d.months.some((m) => m.booked != null);
    const s4 = `${numberedH2(4, "Monthly P&L, base case")}
<p class="sub">${esc(N.pnlIntro)}</p>
${tableWrap(`<table><thead><tr><th class="text">Line</th>${head}</tr></thead><tbody>
${line("<b>Total GMV</b>", (p) => p.gross, "hl", false)}
${hasBooked ? `<tr><td class="text">&nbsp;&nbsp;of which booked to date</td>${pls.map((x) => `<td class="num">${x.m.booked != null ? money(x.m.booked) : ""}</td>`).join("")}</tr>` : ""}
${hasAff ? line("&nbsp;&nbsp;of which affiliate", (p) => p.affiliate, "", false) : ""}
${line("Returns", (p) => p.returns)}
${line("Platform referral fee", (p) => p.referral)}
${line("Product cost", (p) => p.cogs)}
${line("Shipping", (p) => p.shipping)}
${line("Sampling", (p) => p.samples)}
${line("Affiliate commission", (p) => p.commission)}
${line("<b>Contribution margin</b>", (p) => p.contribution, "hl", false)}
${d.paidLayer ? `<tr><td class="text">GMV Max spend</td>${pls.map((x, i) => `<td class="num">(${money(adsAt(i))})</td>`).join("")}</tr><tr class="hl"><td class="text"><b>Contribution after GMV Max</b></td>${pls.map((x, i) => `<td class="num${x.pl.contribution - adsAt(i) < 0 ? " delta-neg" : ""}">${sMoney(x.pl.contribution - adsAt(i))}</td>`).join("")}</tr>` : ""}
<tr><td class="text muted">Margin</td>${pls.map((x) => `<td class="num muted">${pct(x.pl.marginPct, 1)}</td>`).join("")}</tr>
${d.paidLayer ? `<tr><td class="text muted">Margin after GMV Max</td>${pls.map((x, i) => `<td class="num muted">${x.pl.gross ? pct((x.pl.contribution - adsAt(i)) / x.pl.gross, 1) : "-"}</td>`).join("")}</tr>` : ""}
</tbody></table>`, { fit: true })}
<p class="legend">Every per-order cost runs on total GMV; commission only on the affiliate slice. ${d.paidLayer ? "GMV Max spend sits below contribution because its attributed revenue overlaps the GMV above (section 8)." : "Ad spend is not in this P&L (section 8)."}</p>`;

    // 5 where each dollar goes (the flagged month)
    const p = next.pl;
    const nextAds = adsAt(pls.indexOf(next));
    const after = p.contribution - nextAds;
    // When costs exceed GMV the bar is scaled to total cost, so the segments still sum to 100%.
    const totalOut = p.returns + p.referral + p.cogs + p.shipping + p.samples + p.commission + nextAds;
    const whole = Math.max(p.gross, totalOut);
    const share = (v: number) => (whole ? (100 * v) / whole : 0);
    const s5 = `${numberedH2(5, `Where each GMV dollar goes, ${esc(next.m.label)}`)}
${stackBar([
      { label: d.paidLayer ? "Contribution after GMV Max" : "Contribution", pct: share(Math.max(0, after)), tone: "good" },
      ...(d.paidLayer ? [{ label: "GMV Max spend", pct: share(nextAds), tone: "bad" as const }] : []),
      { label: "Product cost", pct: share(p.cogs), tone: "ink" },
      { label: "Commission", pct: share(p.commission), tone: "accent" },
      { label: "Shipping", pct: share(p.shipping), tone: "hold" },
      { label: "Referral", pct: share(p.referral), tone: "warn" },
      { label: "Returns", pct: share(p.returns), tone: "bad" },
      { label: "Sampling", pct: share(p.samples), tone: "gray" },
    ])}
${after < 0 ? `<p class="legend">Costs exceed GMV by ${money(-after)} this month, so the bar is drawn against total cost (${money(totalOut)}) and there is no contribution segment.</p>` : ""}`;

    // 6 waterfall
    const s6 = `${numberedH2(6, `${isCurrent ? "Current-month" : "Next-month"} waterfall, ${esc(next.m.label)}`)}
${rankedBars(
      [
        { label: "Total GMV", value: p.gross, display: money(p.gross), tone: "ink" },
        { label: "− Returns", value: p.returns, display: "(" + money(p.returns) + ")", tone: "bad" },
        { label: "− Referral fee", value: p.referral, display: "(" + money(p.referral) + ")", tone: "warn" },
        { label: "− Product cost", value: p.cogs, display: "(" + money(p.cogs) + ")", tone: "muted" },
        { label: "− Shipping", value: p.shipping, display: "(" + money(p.shipping) + ")", tone: "hold" },
        { label: "− Sampling", value: p.samples, display: "(" + money(p.samples) + ")", tone: "muted" },
        { label: "− Commission", value: p.commission, display: "(" + money(p.commission) + ")", tone: "accent" },
        ...(d.paidLayer
          ? [
              { label: "= Before ads", value: Math.abs(p.contribution), display: sMoney(p.contribution), tone: (p.contribution < 0 ? "bad" : "good") as Tone },
              { label: "− GMV Max spend", value: nextAds, display: "(" + money(nextAds) + ")", tone: "bad" as Tone },
              { label: "= After GMV Max", value: Math.abs(after), display: sMoney(after), tone: (after < 0 ? "bad" : "good") as Tone },
            ]
          : [{ label: "= Contribution", value: Math.abs(p.contribution), display: sMoney(p.contribution), tone: (p.contribution < 0 ? "bad" : "good") as Tone }]),
      ],
      { max: p.gross },
    )}`;

    // 7 scenarios: affiliate + commission scale off the aligned base month, as in the engine
    const scen = (perMonth: number[]) =>
      perMonth.reduce(
        (acc, g, j) => {
          const base = byLabel[(fc[j] ?? fc[fc.length - 1])?.label ?? ""];
          const sh = base && base.gross ? base.affiliate / base.gross : 1;
          const cpg = base && base.gross ? base.commission / base.gross : 0;
          const ads = d.paidLayer ? d.paidLayer.spend[d.months.indexOf(fc[j] ?? fc[fc.length - 1]!)] ?? 0 : 0;
          return { gmv: acc.gmv + g, contrib: acc.contrib + pnl({ gross: g, affiliate: g * sh, commission: g * cpg }, a).contribution - ads };
        },
        { gmv: 0, contrib: 0 },
      );
    const s7 = `${numberedH2(7, "Scenario bottom line")}
<p class="sub">Forward contribution${d.paidLayer ? " after GMV Max spend" : ""} summed over ${fc.map((m) => esc(m.label)).join(", ")}.</p>
${scoreTiles(
      d.scenarios.map((s) => {
        const r = scen(s.perMonth);
        return { label: s.title, value: sMoneyK(r.contrib), sub: `${s.name}${s.growth != null ? ` · ${rateLabel(s.growth)}` : ""} · ${moneyK(r.gmv)} GMV`, chip: s.base ? "Base case" : undefined, tone: SCEN_TONE[s.tone] };
      }),
    )}
${tableWrap(`<table><thead><tr><th class="text">Total GMV by month</th><th class="num">${esc(lastAct?.m.label ?? "Actual")} (act)</th>${fc.map((m) => `<th class="num">${esc(m.label)}</th>`).join("")}<th class="num">Monthly rate</th></tr></thead><tbody>${d.scenarios
      .map((s) => `<tr><td class="text"><b>${esc(s.title)}</b></td><td class="num muted">${money(lastAct?.pl.gross ?? 0)}</td>${s.perMonth.map((g) => `<td class="num">${money(g)}</td>`).join("")}<td class="num ${s.growth == null ? "muted" : s.growth > 0 ? "delta-pos" : s.growth < 0 ? "delta-neg" : "delta-flat"}">${s.growth == null ? "-" : rateLabel(s.growth)}</td></tr>`)
      .join("")}</tbody></table>`, { fit: true })}
${banner(esc(N.scenarioBanner), "warn")}`;

    const P = d.paidLayer;
    const paidRows = P
      ? P.rows.map((r) => `<tr><td class="text"><b>${esc(r.label)}</b></td><td class="num">${money(r.spend)}</td><td class="num">${money(r.revenue)}</td><td class="num">${r.spend ? (r.revenue / r.spend).toFixed(2) + "x" : "-"}</td><td class="num">${fmt(r.orders)}</td><td class="num">${r.orders ? "$" + (r.spend / r.orders).toFixed(2) : "-"}</td></tr>`).join("")
      : "";
    // The next $1,000 of spend: GMV from the marginal response, contribution at the flagged month's cost structure.
    const R = P?.response;
    let responseBlock = "";
    if (R) {
      const perDollar = R.marginalPerDollar ?? R.perDollar;
      const halved = R.marginalPerDollar != null && R.marginalPerDollar < R.perDollar;
      const dG = 1000 * perDollar;
      const scale = p.gross ? (p.gross + dG) / p.gross : 1;
      const dC = pnl({ gross: p.gross + dG, affiliate: p.affiliate * scale, commission: p.commission * scale }, a).contribution - p.contribution;
      const net = dC - 1000;
      responseBlock = `<p class="sub">Across ${R.months} settled months, each extra $1 of daily GMV Max spend has come with <b>$${R.perDollar.toFixed(2)}</b> of shop GMV, on top of about <b>${money(R.organicPerDay)}/day</b> that arrived regardless (fit R² ${R.r2.toFixed(2)}). Above ${money(R.maxSpendPerDay)}/day, the highest month measured, the forecast assumes half that response.</p>
${banner(`<span class="bh">At the margin:</span> an extra $1,000 of spend in ${esc(next.m.label)} brings about ${money(dG)} of GMV${halved ? ` ($${perDollar.toFixed(2)} per dollar, because the planned spend is already above the highest month measured)` : ""} and ${sMoney(dC)} of contribution before ads, so each extra $1,000 ${net >= 0 ? "adds" : "loses"} about ${money(Math.abs(net))} after its own cost. This is a correlation across months, not a lift test, and it uses the cost inputs in section 3.`, net >= 0 ? "" : "warn")}`;
    }
    const s8 = P
      ? `${numberedH2(8, "Paid layer: GMV Max")}
<p class="sub">Campaign <b>${esc(P.campaign)}</b>, measured monthly. Attributed revenue overlaps the affiliate and organic GMV above, so it is never added to it.</p>
${tableWrap(`<table><thead><tr><th class="text">Month</th><th class="num">Spend</th><th class="num">Attributed revenue</th><th class="num">ROAS</th><th class="num">Orders</th><th class="num">Cost / order</th></tr></thead><tbody>${paidRows}</tbody></table>`, { fit: true })}
${trajectory({ points: P.rows.map((r) => ({ label: r.label, bar: r.spend, line: r.spend ? r.revenue / r.spend : null })), barLabel: "GMV Max spend", lineLabel: "ROAS", fmtBar: moneyK, fmtLine: (x) => x.toFixed(1) + "x" })}
${responseBlock}
${banner(esc(P.note), "")}${N.paid ? banner(esc(N.paid), "quiet") : ""}`
      : N.paid ? `${numberedH2(8, "Paid layer, a separate channel")}${banner(esc(N.paid), "quiet")}` : "";
    // 9 sensitivity: the same compounding the engine used, re-run per growth rate × product cost
    const S = d.sensitivity;
    const act = pls.find((x) => x.m.actual);
    let s9 = "";
    const pathMode = fc.length > 0 && fc.every((m) => m.steps != null);
    if (S && (act || pathMode)) {
      const baseRate = d.scenarios.find((s) => s.base)?.growth ?? 0;
      const g0 = act?.m.gross ?? 0, a0 = act?.m.affiliate ?? g0, c0 = act?.m.commission ?? a.commission * a0 * (1 - a.returns);
      const cell = (r: number, cogs: number) =>
        fc.reduce((sum, m, j) => {
          const ads = adsAt(d.months.indexOf(m));
          const am = m.affiliate ?? m.gross;
          const cm = m.commission ?? a.commission * am * (1 - a.returns);
          const row = pathMode
            ? (() => {
                const f = ((1 + r) / (1 + baseRate)) ** m.steps!;
                return { gross: m.gross * f, affiliate: am * f, commission: cm * f };
              })()
            : { gross: g0 * (1 + r) ** (j + 1), affiliate: a0 * (1 + r) ** (j + 1), commission: c0 * (1 + r) ** (j + 1) };
          return sum + pnl(row, { ...a, cogsPctMsrp: cogs }).contribution - ads;
        }, 0);
      const same = (x: number, y: number) => Math.abs(x - y) < 1e-9;
      const marks = (r: number, cogs: number) => (same(cogs, a.cogsPctMsrp) ? d.scenarios.filter((s) => s.growth != null && same(s.growth, r)) : []);
      // Every scenario's rate gets a row, so each card has a cell to read against.
      const rates = [...S.growth, ...d.scenarios.flatMap((s) => (s.growth == null ? [] : [s.growth]))]
        .filter((r, i, all) => all.findIndex((x) => same(x, r)) === i)
        .sort((x, y) => x - y);
      const rows = rates
        .map((r) => `<tr><td class="text"><b>${rateLabel(r)}</b></td>${S.cogs
          .map((c) => {
            const v = cell(r, c);
            const mk = marks(r, c);
            const cls = `num${mk.length ? " strong" : ""}${v < 0 ? " delta-neg" : ""}`;
            return `<td class="${cls}">${v < 0 ? "(" + moneyK(-v) + ")" : moneyK(v)}${mk.length ? ` <span class="muted">${mk.map((s) => esc(s.key)).join("/")}</span>` : ""}</td>`;
          })
          .join("")}</tr>`)
        .join("");
      s9 = `${numberedH2(9, "Sensitivity: growth rate and product cost")}
<p class="sub">Forward contribution${d.paidLayer ? " after GMV Max spend" : ""} over ${fc.map((m) => esc(m.label)).join(", ")}, ${pathMode ? "moving every GMV line off the base path at one monthly rate (booked days do not move)" : `compounding every GMV line from the ${esc(act!.m.label)} actual at one monthly rate`}. Letters mark the scenario cards above, at the product cost the P&L uses.</p>
${tableWrap(`<table><thead><tr><th class="text">Monthly growth</th>${S.cogs.map((c) => `<th class="num">Product cost ${pct(c)}${same(c, a.cogsPctMsrp) ? " (used)" : ""}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>`, { fit: true })}
${banner(esc(S.note), "")}`;
    }
    const conf = `<p class="legend"><b>Confidence.</b> ${esc(N.confidence)}</p>`;

    return houseDocument({
      title: `${d.brand}: Affiliate P&L Forecast ${d.asOf}`,
      body: `${heroBlock}${read}${s1}${s2}${s3}${s4}${s5}${s6}${s7}${s8}${s9}${conf}`,
      skin: doc.skin,
      brand: doc.brand,
      footer: { label: "Affiliate P&L forecast · scenarios, not promises", basis: `As of ${d.asOf} · ${d.footerBasis}` },
    });
  },
};

export default page;
