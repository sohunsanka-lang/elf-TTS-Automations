/**
 * Page: GMV Max weekly creative-fatigue audit. Skin B.
 *
 * Four sections and nothing else: profitability and pacing, engagement
 * efficiency, creative health, this week's moves. Ported from an earlier client-repo
 * renderer (2026-09-25), the reference implementation of the house look.
 */
import type { Page } from "../kit/page.ts";
import { banner, chip, esc, hero, houseDocument, kpiRow, kpiTile, numberedH2, tableWrap, verdictMatrix, type ChipTone } from "../kit/index.ts";
import { delta, fmt, money, money2, moneyK, nn, pct } from "../kit/format.ts";

export interface GmvMaxCampaign {
  name: string;
  status: string;
  products: number;
  spend: number;
  spendPrev: number | null;
  dailyBudget: number | null;
  utilization: number | null;
  bound: boolean;
  roas: number | null;
  belowBreakeven: boolean;
  target: number | null;
  attainment: number | null;
  cpa: number | null;
  cpaPrev: number | null;
}

export interface GmvMaxCreative {
  label: string;
  url?: string;
  retainer: boolean;
  cpo: number | null;
  orders: number;
  spend: number;
  ctr: number | null;
  cpm: number | null;
  cvr: number | null;
  call: string;
  fatiguing: boolean;
}

export interface GmvMaxMove {
  rank: number;
  lever: string;
  critical: boolean;
  action: string;
  number?: string;
  why: string;
}

export interface GmvMaxData {
  brand: string;
  window: { start: string; end: string; days: number };
  prior: { start: string; end: string };
  /** The client's break-even ROAS. Absent = not supplied: the page drops every break-even claim rather than guess one. */
  breakevenRoas?: number;
  generatedAt: string;
  kpis: {
    roas: number; roasPrev: number | null;
    cpa: number; cpaPrev: number | null;
    spend: number; spendPrev: number | null; orders: number;
    revenue: number; revenuePrev: number | null;
  };
  read: { headline: string; body: string; tone: "" | "warn" | "alert" };
  gaps: string[];
  campaigns: GmvMaxCampaign[];
  efficiency: {
    sample: number;
    ctr: number | null; cpm: number | null; cvr: number | null; cpo: number | null;
    benchmarks: { lowCtr: number; highCpm: number; lowCvr: number; goodCpo: number; badCpo: number; spendFloor: number; budgetBound: number; flatSlopePct: number };
  };
  counts: { scale: number; hold: number; drop: number; monitor: number };
  sparseNote?: string;
  creatives: GmvMaxCreative[];
  creativesTotal: number;
  moves: GmvMaxMove[];
  footerBasis: string;
}

const VERDICT_TONE: Record<string, ChipTone> = { SCALE: "scale", HOLD: "maintain", DROP: "replace", MONITOR: "warn", BOOST: "scale", "REMOVE FROM BOOST": "replace", "FLAG FOR CONTRACT REVIEW": "bad", LISTED: "maintain" };
const LEVER_TONE: Record<string, ChipTone> = { BUDGET: "scale", SCALE: "scale", TARGET: "ink", DROP: "replace", RETAINER: "replace", FIX: "warn" };

const page: Page<GmvMaxData> = {
  name: "gmv-max-weekly-audit",
  description: "Weekly GMV Max creative-fatigue audit: ROAS/CPA WoW, campaign pacing, engagement medians, scale/hold/drop verdicts, this week's moves.",
  skin: "B",
  shape: {
    brand: "string",
    window: { start: "string", end: "string", days: "number" },
    prior: { start: "string", end: "string" },
    breakevenRoas: "number?",
    generatedAt: "string",
    kpis: { roas: "number", roasPrev: "number?", cpa: "number", cpaPrev: "number?", spend: "number", spendPrev: "number?", orders: "number", revenue: "number", revenuePrev: "number?" },
    read: { headline: "string", body: "string", tone: "string" },
    gaps: ["string"],
    campaigns: [{ name: "string", status: "string", products: "number", spend: "number", spendPrev: "number?", dailyBudget: "number?", utilization: "number?", bound: "boolean", roas: "number?", belowBreakeven: "boolean", target: "number?", attainment: "number?", cpa: "number?", cpaPrev: "number?" }],
    efficiency: { sample: "number", ctr: "number?", cpm: "number?", cvr: "number?", cpo: "number?", benchmarks: { lowCtr: "number", highCpm: "number", lowCvr: "number", goodCpo: "number", badCpo: "number", spendFloor: "number", budgetBound: "number", flatSlopePct: "number" } },
    counts: { scale: "number", hold: "number", drop: "number", monitor: "number" },
    sparseNote: "string?",
    creatives: [{ label: "string", url: "string?", retainer: "boolean", cpo: "number?", orders: "number", spend: "number", ctr: "number?", cpm: "number?", cvr: "number?", call: "string", fatiguing: "boolean" }],
    creativesTotal: "number",
    moves: [{ rank: "number", lever: "string", critical: "boolean", action: "string", number: "string?", why: "string" }],
    footerBasis: "string",
  },
  example: {
    brand: "Example Brand",
    window: { start: "2026-09-14", end: "2026-09-20", days: 7 },
    prior: { start: "2026-09-07", end: "2026-09-13" },
    breakevenRoas: 2.0,
    generatedAt: "2026-09-21",
    kpis: { roas: 2.45, roasPrev: 2.48, cpa: 16.72, cpaPrev: 17.17, spend: 45012, spendPrev: 50180, orders: 2693, revenue: 110280, revenuePrev: 124430 },
    read: { headline: "spend down, check budgets and the roster", body: "Spend fell materially week over week without a clean efficiency gain. Check for budget-bound campaigns leaving orders on the table and confirm creative supply before reading fatigue into individual ads.", tone: "warn" },
    gaps: ["$52.03 sits on non-video placements and is excluded from the creative table"],
    campaigns: [
      { name: "Hero SKU - Target ROAS", status: "ENABLE", products: 3, spend: 12211, spendPrev: 12950, dailyBudget: 5000, utilization: 0.35, bound: false, roas: 2.48, belowBreakeven: false, target: 2.5, attainment: 0.99, cpa: 16.09, cpaPrev: 16.14 },
      { name: "Bundle - Target ROAS", status: "ENABLE", products: 6, spend: 9577, spendPrev: 10220, dailyBudget: 2000, utilization: 0.68, bound: false, roas: 2.46, belowBreakeven: false, target: 2.5, attainment: 0.98, cpa: 11.52, cpaPrev: 11.66 },
      { name: "Restock Promo", status: "ENABLE", products: 1, spend: 500, spendPrev: 487, dailyBudget: 100, utilization: 0.71, bound: false, roas: 1.22, belowBreakeven: true, target: 3.0, attainment: 0.41, cpa: 29.41, cpaPrev: 27.08 },
    ],
    efficiency: { sample: 50, ctr: 1.17, cpm: 13.05, cvr: 4.42, cpo: 14.9, benchmarks: { lowCtr: 1.0, highCpm: 30, lowCvr: 0.8, goodCpo: 30, badCpo: 66, spendFloor: 50, budgetBound: 0.85, flatSlopePct: 10 } },
    counts: { scale: 0, hold: 42, drop: 8, monitor: 0 },
    creatives: [
      { label: "@creator_one", url: "https://www.tiktok.com/", retainer: false, cpo: 50.6, orders: 448, spend: 22670, ctr: 1.3, cpm: 20.75, cvr: 2.37, call: "DROP", fatiguing: true },
      { label: "@creator_two", url: "https://www.tiktok.com/", retainer: true, cpo: 12.4, orders: 301, spend: 3730, ctr: 2.1, cpm: 25.12, cvr: 5.06, call: "BOOST", fatiguing: false },
      { label: "@creator_three", url: "https://www.tiktok.com/", retainer: false, cpo: 24.1, orders: 242, spend: 5832, ctr: 0.9, cpm: 49.78, cvr: 3.02, call: "HOLD", fatiguing: false },
    ],
    creativesTotal: 50,
    moves: [
      { rank: 1, lever: "TARGET", critical: true, action: "Raise the Restock Promo ROAS target before adding budget", number: "1.22x vs 2.00x", why: "Below break-even on real spend; the target is the throttle." },
      { rank: 2, lever: "DROP", critical: false, action: "Refresh or cut @creator_one", number: "$50.60 CPO", why: "Highest spend in the window at a CPO above the bad line, and rising." },
      { rank: 3, lever: "BUDGET", critical: false, action: "Feed the Bundle campaign", number: "68% utilization", why: "On target with headroom; the cheapest orders on the account." },
    ],
    footerBasis: "Example data · 4 windows from 2026-08-24 · break-even 2.00x",
  },
  render(d, doc) {
    const be = d.breakevenRoas;
    const belowLine = be != null && d.kpis.spend > 0 && d.kpis.roas < be;
    const b = d.efficiency.benchmarks;
    const link = (c: GmvMaxCreative) => (c.url ? `<a class="vlink" href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.label)}&nbsp;↗</a>` : esc(c.label));

    const heroBlock = hero({
      eyebrow: "GMV Max · Creative Intelligence",
      title: "Creative Fatigue Audit",
      dek: `Which TikTok Shop creatives to <b>scale</b>, <b>hold</b>, or <b>drop</b> this week, read straight from GMV Max delivery, not guesswork.`,
      metaline: `<b>${esc(d.brand)}</b> &nbsp;·&nbsp; ${esc(d.window.start)} to ${esc(d.window.end)} &nbsp;·&nbsp; vs ${esc(d.prior.start)} to ${esc(d.prior.end)}`,
      extra: kpiRow([
        kpiTile({ label: "ROAS", value: d.kpis.roas.toFixed(2) + "x", delta: delta(d.kpis.roas, d.kpis.roasPrev, "up"), note: be != null ? `vs ${be.toFixed(2)}x break-even · WoW` : "revenue ÷ ad spend · WoW" }),
        kpiTile({ label: "CPA", value: money2(d.kpis.cpa), delta: delta(d.kpis.cpa, d.kpis.cpaPrev, "down"), note: "cost per order · WoW" }),
        kpiTile({ label: "Ad spend", value: moneyK(d.kpis.spend), delta: delta(d.kpis.spend, d.kpis.spendPrev, "up"), note: `${fmt(d.kpis.orders)} orders` }),
        kpiTile({ label: "Ad revenue", value: moneyK(d.kpis.revenue), delta: delta(d.kpis.revenue, d.kpis.revenuePrev, "up"), note: "GMV Max attributed" }),
      ]),
    });

    const read = banner(`<span class="bh">The weekly read: ${esc(d.read.headline)}</span>${esc(d.read.body)}`, d.read.tone);
    const gapLine = d.gaps.length ? `<p class="legend">Known gaps this run: ${esc(d.gaps.join(" · "))}.</p>` : "";

    const pacingRows = d.campaigns
      .slice()
      .sort((a, c) => c.spend - a.spend)
      .map((p) => {
        const attain = p.attainment == null ? `<td class="num muted">-</td>` : `<td class="num ${p.attainment >= 0.98 ? "delta-pos" : p.attainment >= 0.85 ? "delta-warn" : "delta-neg"}">${pct(p.attainment)}</td>`;
        return `<tr>
  <td class="text"><b>${esc(p.name)}</b><span class="cap">${esc(p.status)}${p.products > 1 ? ` · ${p.products} products` : ""}</span></td>
  <td class="num">${money2(p.spend)}<br>${delta(p.spend, p.spendPrev, "up")}</td>
  <td class="num">${p.dailyBudget == null ? "-" : money2(p.dailyBudget) + "/day"}</td>
  <td class="num${p.bound ? " flag" : ""}">${pct(p.utilization)}${p.bound ? `<span class="cap">bound</span>` : ""}</td>
  <td class="num${p.belowBreakeven ? " flag" : ""}">${nn(p.roas, (x) => x.toFixed(2) + "x")}${p.belowBreakeven && be != null ? `<span class="cap">below ${be.toFixed(2)}x break-even</span>` : ""}</td>
  <td class="num">${nn(p.target, (x) => x.toFixed(2) + "x")}</td>
  ${attain}
  <td class="num">${nn(p.cpa, money2)}<br>${p.cpa == null ? "" : delta(p.cpa, p.cpaPrev, "down")}</td>
</tr>`;
      })
      .join("");
    const s1 = `${numberedH2(1, "Profitability and pacing")}
<p class="sub">GMV Max is auto-managed: your levers are the <b>ROAS target</b>, the <b>daily budget</b>, and <b>which creatives feed</b>. Attainment = delivered ROAS ÷ target.${be != null ? ` Break-even ${be.toFixed(2)}x (co-funding added back) applies to every campaign.` : ""}</p>
${d.campaigns.length
      ? tableWrap(`<table><thead><tr><th class="text">Campaign</th><th class="num">Spend (WoW)</th><th class="num">Daily budget</th><th class="num">Utilization</th><th class="num">ROAS</th><th class="num">Target</th><th class="num">Attain</th><th class="num">CPA (WoW)</th></tr></thead><tbody>${pacingRows}</tbody></table>`, { fit: true })
      : banner("No enabled campaign with a product this window.", "quiet")}
<p class="legend">Utilization = (window spend ÷ ${d.window.days}) ÷ daily budget; <span class="delta-neg">bound</span> = at or above ${pct(b.budgetBound)} of the cap. Attainment: <span class="delta-pos">at or above 98% on target</span> · <span class="delta-warn">85 to 98% chasing</span> · <span class="delta-neg">under 85% missing</span>.${be != null ? " A campaign below break-even gets its target raised before any budget." : ""}</p>`;

    const e = d.efficiency;
    const bench = (v: number | null, ok: (x: number) => boolean, okText: string, badText: string) => (v == null ? "" : `<span class="delta ${ok(v) ? "pos" : "neg"}">${ok(v) ? okText : badText}</span>`);
    const s2 = `${numberedH2(2, "Engagement efficiency")}
<p class="sub">The auction and funnel read that surfaces fatigue and friction. Medians across the ${fmt(e.sample)} creatives that spent at least ${money(b.spendFloor)} this window.</p>
${kpiRow([
      kpiTile({ label: "CTR", tag: `${d.window.days}D`, value: nn(e.ctr, (x) => x.toFixed(2) + "%"), delta: bench(e.ctr, (x) => x >= b.lowCtr, "on benchmark", `below ${b.lowCtr}%`), note: "clicks ÷ impressions · relevance / fatigue" }),
      kpiTile({ label: "CPM", tag: `${d.window.days}D`, value: nn(e.cpm, money2), delta: bench(e.cpm, (x) => x <= b.highCpm, "on benchmark", `above ${money(b.highCpm)}`), note: "per 1k impressions · auction cost" }),
      kpiTile({ label: "CVR", tag: `${d.window.days}D`, value: nn(e.cvr, (x) => x.toFixed(2) + "%"), delta: bench(e.cvr, (x) => x >= b.lowCvr, "on benchmark", `below ${b.lowCvr}%`), note: "orders ÷ clicks · PDP / checkout" }),
      kpiTile({ label: "CPO", tag: `${d.window.days}D`, value: nn(e.cpo, money2), delta: e.cpo == null ? "" : `<span class="delta ${e.cpo <= b.goodCpo ? "pos" : e.cpo < b.badCpo ? "flat" : "neg"}">${e.cpo <= b.goodCpo ? "good" : e.cpo < b.badCpo ? "acceptable" : "bad"}</span>`, note: `good at or under ${money(b.goodCpo)} · bad at or over ${money(b.badCpo)}` }),
    ])}
<p class="legend">Benchmarks: CTR at or above ${b.lowCtr}% healthy · CPM at or under ${money(b.highCpm)} · CVR at or above ${b.lowCvr}%. A creative below the judgement floor is MONITOR and is never scaled or dropped on noise.</p>`;

    const weak = (v: number | null, bad: (x: number) => boolean) => (v != null && bad(v) ? ' class="num flag"' : ' class="num"');
    const creativeRows = d.creatives
      .map(
        (c) => `<tr>
  <td>${link(c)}${c.retainer ? `<span class="cap">on retainer</span>` : ""}</td>
  <td class="num">${nn(c.cpo, money2)}</td>
  <td class="num">${fmt(c.orders)}</td>
  <td class="num">${money2(c.spend)}</td>
  <td${weak(c.ctr, (x) => x < b.lowCtr)}>${nn(c.ctr, (x) => x.toFixed(2) + "%")}</td>
  <td${weak(c.cpm, (x) => x > b.highCpm)}>${nn(c.cpm, money2)}</td>
  <td${weak(c.cvr, (x) => x < b.lowCvr)}>${nn(c.cvr, (x) => x.toFixed(2) + "%")}</td>
  <td>${chip(c.call, VERDICT_TONE[c.call] ?? "maintain")}${c.fatiguing ? ` <span class="tag">fatiguing</span>` : ""}</td>
</tr>`,
      )
      .join("");
    const s3 = `${numberedH2(3, "Creative health: scale · hold · drop")}
<p class="sub">The fatigue verdict, ranked on <b>cost per order</b>. First match wins: under the judgement floor is MONITOR; high spend with a bad CPO is DROP; thin orders HOLD; efficient and underfed SCALE. ${d.creatives.some((c) => c.retainer) ? "Creators on retainer are never dropped: BOOST / REMOVE FROM BOOST are their only calls. " : ""}${d.sparseNote ? `<b>${esc(d.sparseNote)}</b>` : ""}</p>
${verdictMatrix([
      { count: fmt(d.counts.scale), label: "Scale ↑", desc: "Low CPO, underfed: feed more budget", tone: "good" },
      { count: fmt(d.counts.hold), label: "Hold", desc: "Acceptable CPO or thin data: keep watching", tone: "hold" },
      { count: fmt(d.counts.drop), label: "Drop", desc: `Real spend, CPO at or over ${money(b.badCpo)}: refresh or cut`, tone: "accent" },
      { count: fmt(d.counts.monitor), label: "Monitor", desc: `Under ${money(b.spendFloor)} spend: too small to judge`, tone: "muted" },
    ])}
${d.creatives.length
      ? tableWrap(`<table><thead><tr><th>Creative</th><th class="num">CPO</th><th class="num">Orders</th><th class="num">Spend</th><th class="num">CTR</th><th class="num">CPM</th><th class="num">CVR</th><th>Call</th></tr></thead><tbody>${creativeRows}</tbody></table>`, { fit: true })
      : banner("No creative spent above the dust floor this window.", "quiet")}
<p class="legend">Top ${d.creatives.length} of ${fmt(d.creativesTotal)} creatives by window spend. Clay cell = weak vs benchmark.${d.creatives.some((c) => c.fatiguing) ? ` <b>fatiguing</b> = cost per order rising, or ROI falling, by more than ${b.flatSlopePct}% a month while still spending: brief the replacement now, while it still earns.` : ""}</p>`;

    const moveRows = d.moves
      .map((a) => `<tr><td class="n">${a.rank}</td><td>${chip(a.lever, LEVER_TONE[a.lever] ?? "maintain")}${a.critical ? `<br>${chip("Critical", "bad")}` : ""}</td><td class="text"><b>${esc(a.action)}</b>${a.number ? ` <span class="muted">· ${esc(a.number)}</span>` : ""}<span class="why">${esc(a.why)}</span></td></tr>`)
      .join("");
    const s4 = `${numberedH2(4, "This week's moves")}
<p class="sub">Ranked by leverage. Each maps to one GMV Max lever: budget, ROAS target, or creative supply. Critical rows go to the account director the same day.</p>
${d.moves.length
      ? tableWrap(`<table class="moves"><thead><tr><th>#</th><th>Lever</th><th class="text">Move</th></tr></thead><tbody>${moveRows}</tbody></table>`, { fit: true })
      : banner(`No move cleared its threshold this window.${belowLine ? ` The account is below break-even at ${d.kpis.roas.toFixed(2)}x: the ROAS column above says which campaigns to raise first.` : ""}`, "quiet")}`;

    return houseDocument({
      title: `${d.brand}: Creative Fatigue Audit ${d.window.end}`,
      body: `${heroBlock}${read}${gapLine}${s1}${s2}${s3}${s4}`,
      skin: doc.skin,
      brand: doc.brand,
      footer: { label: "GMV Max weekly audit · read-only", basis: `Generated ${d.generatedAt} · ${d.footerBasis}` },
    });
  },
};

export default page;
