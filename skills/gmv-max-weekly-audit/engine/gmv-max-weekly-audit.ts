#!/usr/bin/env bun
/**
 * gmv-max-weekly-audit.ts — GMV Max Creative Fatigue Audit (media-buyer weekly routine).
 *
 * Brand-agnostic creative-fatigue audit. Pulls live from the Cruva
 * GMV Max endpoints for one brand and emits a client-ready HTML report carrying
 * the CLIENT's own identity — their logo, their accent, no vendor chrome.
 * Structured around what a media buyer evaluates every week in ads manager:
 *   1. Profitability & pacing — ROAS/CPA vs last week + budget utilization.
 *   2. Engagement efficiency — CTR / CPM / CVR (fatigue & funnel-friction read).
 *   3. Creative health       — pause / scale / replace, ranked on CPO.
 *   4. This week's moves      — ranked actions mapped to GMV Max levers.
 *
 * The verdict engine is CPO-centric and guarded by a min-orders floor, so it
 * stays correct whether or not a shop's creative-level revenue is capped (a real
 * observed quirk). Per-shop calibration (thresholds, roster statuses) lives in the
 * brand config; nothing brand-specific is baked in here.
 *
 * RE-PROBE EVERY NEW BRAND before trusting the run (see lib/cruva-gmvmax.ts and
 * docs/gmv-max-weekly-audit-spec.md): which statuses return rows, whether rates
 * are ratios or percents, whether creative revenue is capped, whether budgets bind.
 *
 * Posture: READ-ONLY. No DMs, no budget/campaign mutations, no Cruva writes.
 *
 * Env:
 *   CRUVA_API_KEY   Cruva read key (or pass --api-key-env <VAR> for a namespaced key)
 *
 * Usage:
 *   bun run gmv-max-weekly-audit --brand <slug>
 *   bun ../../skills/gmv-max-weekly-audit/engine/gmv-max-weekly-audit.ts --brand <client> --api-key-env CLIENT_CRUVA_API_KEY
 *   bun run gmv-max-weekly-audit --brand <slug> --out <path.html>
 */

import { resolveSkin, loadBrandTokens, type HouseSkin } from "./lib/house-skin/index.ts";
import { chassisCss } from "./lib/report-chassis/index.ts";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  anchorWeek,
  fetchCampaignsWoW,
  fetchCreatives,
  fetchRosterCounts,
  loadApiKey,
  type ClientConfig,
  type DateRange,
  type GmvMaxCampaign,
  type GmvMaxCreative,
} from "./lib/cruva-gmvmax.ts";

// --------------------------------------------------------------------------- //
// Paths
// --------------------------------------------------------------------------- //

const HERE = dirname(fileURLToPath(import.meta.url));
const CALIBRATION_DEFAULTS = join(HERE, "config.example.json");

// --------------------------------------------------------------------------- //
// Config
// --------------------------------------------------------------------------- //

/**
 * Per-client config, read from `clients/<client>/configs/gmv-max-weekly-audit.json`
 * (or a `--config` path). Carries the brand name + Cruva shop id, plus an optional
 * `calibration` block that overrides the bundled defaults after re-probing the shop.
 */
interface ClientConfigFile {
  brand: string;
  cruva_shop_id: string;
  url?: string;
  category?: string;
  calibration?: Partial<Calibration>;
  /** Client-owned marks, paths relative to this config file. The header falls
   *  back to the brand name as type when no logo is supplied. */
  brand_assets?: { header_logo?: string; footer_logo?: string; header_height?: number; footer_height?: number };
}

/**
 * Per-shop calibration. Defaults ship in config.example.json (calibrated on a mid-size CPG shop,
 * a reasonable starting point for a mid-size beauty/CPG shop); override per client
 * via the `calibration` block in configs/gmv-max-weekly-audit.json after re-probing.
 */
interface Calibration {
  materialSpendDrop: number; // ±X of shop WoW spend counts as "material"
  goodCpo: number; // efficient CPO (well under AOV)
  badCpo: number; // approaching AOV — unprofitable territory
  highSpend: number; // real budget behind it → bad CPO here = money pit
  scaleSpendCeil: number; // an efficient creative under this still has room to feed
  underfedSpendFloor: number; // below this, spend is negligible — let go
  minOrders: number; // fewer orders → CPO too noisy for a confident SCALE/CUT
  lowCtr: number; // click_rate < X% (percent scale, post-normalization)
  highCpm: number; // $/1k impressions watch line
  lowCvr: number; // conversion_rate < X%
  budgetBound: number; // util ≥ X of daily cap → budget-bound
  rosterStatuses: string[]; // statuses to count for the roster snapshot
}

// --------------------------------------------------------------------------- //
// CLI
// --------------------------------------------------------------------------- //

function arg(name: string): string | undefined {
  const i = Bun.argv.indexOf(`--${name}`);
  return i >= 0 ? Bun.argv[i + 1] : undefined;
}
function flag(name: string): boolean {
  return Bun.argv.includes(`--${name}`);
}

async function loadJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, "utf8")) as T;
}

async function resolveConfig(): Promise<{ brand: ClientConfigFile; cal: Calibration }> {
  // Flat client layout: run from clients/<client>/; config lives in configs/.
  const configPath = arg("config") ?? "configs/gmv-max-weekly-audit.json";
  CONFIG_PATH = configPath;
  if (!existsSync(configPath)) {
    throw new Error(`No client config at ${configPath} — create it with { "brand", "cruva_shop_id", "calibration"? }. See the engine's config.example.json for the calibration keys.`);
  }
  const brand = await loadJson<ClientConfigFile>(configPath);
  // LOCAL PATCH (2026-09-04): --fixture renders from a frozen file and makes no
  // HTTP call, so a shop id is not merely unnecessary there — requiring one forces
  // a fake 24-hex id into a test config, which is exactly the kind of stray id
  // scripts/check-shops.ts exists to catch. Only demand it when we will actually
  // call Cruva. Backport candidate.
  if (!arg("fixture") && (!brand.cruva_shop_id || brand.cruva_shop_id.startsWith("<"))) {
    throw new Error(`${configPath} has no real cruva_shop_id`);
  }
  // Calibration: bundled defaults, overridden by the client config's calibration block.
  const defaults = await loadJson<Calibration>(CALIBRATION_DEFAULTS);
  const cal: Calibration = { ...defaults, ...(brand.calibration ?? {}) };
  return { brand, cal };
}

// Module-scoped run context, set once in main() before any render call. This is a
// single-shot CLI, so module state is the simplest faithful port of the proven
// original engine (which used module-level consts).
let CAL: Calibration;
let BRAND = "";
/** Config path from resolveConfig(), so the brand kit is found next to it. */
let CONFIG_PATH = "";
/** Palette for this run — resolved from the canon + the client kit in main(). */
let skin: HouseSkin = resolveSkin(null);

// --------------------------------------------------------------------------- //
// Derived types
// --------------------------------------------------------------------------- //

interface ShopKpis {
  spend: number; spendPrev: number;
  revenue: number; revenuePrev: number;
  roas: number; roasPrev: number;
  orders: number; ordersPrev: number;
  cpa: number; cpaPrev: number;
}

interface PacingRow {
  name: string; status: string;
  spend: number; spendPrev: number | null;
  budget: number | null; dailySpend: number;
  util: number | null; bound: boolean;
  roas: number; target: number | null; attainment: number | null;
  cpa: number; cpaPrev: number | null;
}

type MatrixVerdict = "SCALE" | "MAINTAIN" | "REPLACE" | "CUT";

interface EngCreative {
  c: GmvMaxCreative;
  cpm: number | null;
  verdict: MatrixVerdict;
}

interface Efficiency {
  sampleN: number;
  ctr: number | null; cpm: number | null; cvr: number | null; cpc: number | null;
  aov: number | null; aovPrev: number | null;
}

interface AuditData {
  window: DateRange; prior: DateRange; generatedAt: string;
  wow: Awaited<ReturnType<typeof fetchCampaignsWoW>>;
  kpis: ShopKpis;
  pacing: PacingRow[];
  stranded: GmvMaxCampaign[];
  roster: { counts: Record<string, number>; total: number };
  efficiency: Efficiency;
  engagement: EngCreative[];
  rejectedCount: number;
}

// --------------------------------------------------------------------------- //
// Gather + analyze
// --------------------------------------------------------------------------- //

const sumOrders = (cs: GmvMaxCampaign[]) => cs.reduce((s, c) => s + c.orders, 0);
const cpmOf = (c: GmvMaxCreative): number | null =>
  c.impressions > 0 ? (c.ad_spend / c.impressions) * 1000 : null;

/**
 * Creative verdict — CPO-centric (robust whether or not creative revenue is
 * capped), guarded by a min-orders floor so thin-data creatives can't earn a
 * confident SCALE/CUT.
 */
function classify(c: GmvMaxCreative): MatrixVerdict {
  const spend = c.ad_spend;
  const cpo = c.cost_per_order;
  const orders = c.orders;
  if (spend < CAL.underfedSpendFloor) return "CUT"; // negligible spend
  if (spend >= CAL.highSpend && (cpo === null || cpo >= CAL.badCpo)) return "REPLACE"; // money pit
  if (orders < CAL.minOrders) return "MAINTAIN"; // insufficient data — hold
  if (cpo !== null && cpo <= CAL.goodCpo && spend <= CAL.scaleSpendCeil) return "SCALE";
  if (cpo !== null && cpo <= CAL.badCpo) return "MAINTAIN";
  return "CUT"; // enough orders, bad CPO, low spend
}

async function gather(cfg: ClientConfig, now: Date): Promise<AuditData> {
  const { current, prior } = anchorWeek(now);
  const [wow, roster, topSpend, topRoi] = await Promise.all([
    fetchCampaignsWoW(cfg, current, prior),
    fetchRosterCounts(cfg, CAL.rosterStatuses),
    fetchCreatives(cfg, { statuses: ["DELIVERING"], sortBy: "ad_spend", pageSize: 50 }),
    fetchCreatives(cfg, { statuses: ["DELIVERING"], sortBy: "cost_per_order", sortDirection: "ASC", pageSize: 25 }),
  ]);

  const t = wow.current.totals;
  const ordersCur = sumOrders(wow.current.campaigns);
  const ordersPrev = sumOrders(wow.prior.campaigns);
  const kpis: ShopKpis = {
    spend: t.ad_spend, spendPrev: t.prev.ad_spend,
    revenue: t.ad_revenue, revenuePrev: t.prev.ad_revenue,
    roas: t.ad_roi, roasPrev: t.prev.ad_roi,
    orders: ordersCur, ordersPrev,
    cpa: ordersCur ? t.ad_spend / ordersCur : 0,
    cpaPrev: ordersPrev ? t.prev.ad_spend / ordersPrev : 0,
  };

  const priorById = new Map(wow.prior.campaigns.map((c) => [c.campaign_id, c]));
  const pacing: PacingRow[] = wow.current.campaigns
    .filter((c) => c.ad_spend > 0)
    .sort((a, b) => b.ad_spend - a.ad_spend)
    .map((c) => {
      const p = priorById.get(c.campaign_id);
      const dailySpend = c.ad_spend / 7;
      const util = c.budget && c.budget > 0 ? dailySpend / c.budget : null;
      return {
        name: c.campaign_name, status: c.operation_status,
        spend: c.ad_spend, spendPrev: p?.ad_spend ?? null,
        budget: c.budget, dailySpend, util,
        bound: util !== null && util >= CAL.budgetBound,
        roas: c.ad_roi, target: c.roas_target,
        attainment: c.roas_target ? c.ad_roi / c.roas_target : null,
        cpa: c.cost_per_order, cpaPrev: p?.cost_per_order ?? null,
      };
    });

  let imp = 0, clk = 0, cspend = 0, cord = 0;
  for (const c of topSpend.creatives) { imp += c.impressions; clk += c.clicks; cspend += c.ad_spend; cord += c.orders; }
  const efficiency: Efficiency = {
    sampleN: topSpend.creatives.length,
    ctr: imp ? (clk / imp) * 100 : null,
    cpm: imp ? (cspend / imp) * 1000 : null,
    cvr: clk ? (cord / clk) * 100 : null,
    cpc: clk ? cspend / clk : null,
    aov: kpis.orders ? kpis.revenue / kpis.orders : null,
    aovPrev: kpis.ordersPrev ? kpis.revenuePrev / kpis.ordersPrev : null,
  };

  const stranded = wow.current.campaigns
    .filter((c) => c.ad_spend === 0 && (c.budget ?? 0) > 0)
    .sort((a, b) => (b.budget ?? 0) - (a.budget ?? 0));

  const byId = new Map<string, GmvMaxCreative>();
  for (const c of [...topSpend.creatives, ...topRoi.creatives]) if (!byId.has(c.video_id)) byId.set(c.video_id, c);
  const VERDICT_ORDER: Record<MatrixVerdict, number> = { SCALE: 0, REPLACE: 1, MAINTAIN: 2, CUT: 3 };
  const engagement: EngCreative[] = [...byId.values()]
    .filter((c) => c.ad_spend >= CAL.underfedSpendFloor)
    .map((c) => ({ c, cpm: cpmOf(c), verdict: classify(c) }))
    .sort((a, b) => VERDICT_ORDER[a.verdict] - VERDICT_ORDER[b.verdict] || b.c.ad_spend - a.c.ad_spend);

  return {
    window: current, prior,
    generatedAt: now.toISOString().slice(0, 16).replace("T", " ") + " UTC",
    wow, kpis, pacing, stranded,
    roster: { counts: roster.counts, total: roster.total },
    efficiency, engagement,
    rejectedCount: roster.counts.REJECTED ?? 0,
  };
}

// --------------------------------------------------------------------------- //
// Verdict + actions (media-buyer voice)
// --------------------------------------------------------------------------- //

interface Verdict { spendPct: number; headline: string; read: string; }

function verdict(d: AuditData): Verdict {
  const k = d.kpis;
  const spendPct = k.spendPrev ? (k.spend - k.spendPrev) / k.spendPrev : 0;
  const roasUp = k.roas > k.roasPrev;
  const cpaDown = k.cpa < k.cpaPrev;
  const boundCount = d.pacing.filter((p) => p.bound).length;
  let headline: string, read: string;
  if (Math.abs(spendPct) >= CAL.materialSpendDrop && spendPct < 0 && roasUp && cpaDown) {
    headline = "Efficiency held, volume pulled back";
    read =
      "GMV Max defended its ROAS targets and throttled spend as demand softened — ROAS rose and CPA fell while spend and orders dropped. That's the algorithm protecting the target, not creative fatigue. To buy volume back: raise the budget on any campaign that's budget-bound, or lower the ROAS target on the ones that aren't." +
      (boundCount ? ` ${boundCount} campaign${boundCount > 1 ? "s are" : " is"} bumping the daily budget ceiling (see pacing) — those are the raise-budget candidates.` : "");
  } else if (Math.abs(spendPct) >= CAL.materialSpendDrop && spendPct < 0) {
    headline = "Spend down — check budgets and the roster";
    read =
      "Spend fell materially WoW without a clean efficiency gain. Check for budget-bound campaigns leaving orders on the table and confirm creative supply before reading fatigue into individual ads.";
  } else if (Math.abs(spendPct) >= CAL.materialSpendDrop) {
    headline = "Spend scaled up";
    read =
      "Spend rose materially WoW — watch CPA and ROAS to confirm the extra budget bought efficient orders, and check whether the scaled campaigns are now budget-bound.";
  } else {
    headline = "Spend stable";
    read =
      "Spend held within ±" + Math.round(CAL.materialSpendDrop * 100) + "% WoW — per-creative movement can be read at face value. The creative-health table below is where fatigue shows up first.";
  }
  return { spendPct, headline, read };
}

interface ActionItem { rank: number; lever: "BUDGET" | "TARGET" | "SCALE" | "REPLACE" | "FIX"; action: string; why: string; href?: string | null; }

function actions(d: AuditData): ActionItem[] {
  const items: Omit<ActionItem, "rank">[] = [];
  const live = d.pacing.filter((p) => p.status === "ENABLE");
  const boundOnTarget = live.filter((p) => p.bound && p.attainment !== null && p.attainment >= 0.95).sort((a, b) => b.spend - a.spend)[0];
  const loosen = live.filter((p) => !p.bound && p.attainment !== null && p.attainment >= 0.98).sort((a, b) => b.spend - a.spend)[0];
  if (boundOnTarget) {
    items.push({
      lever: "BUDGET",
      action: `Raise the daily budget on "${short(boundOnTarget.name)}"`,
      why: `Spending ${money2(boundOnTarget.dailySpend)}/day against a ${money2(boundOnTarget.budget ?? 0)}/day cap (${pct(boundOnTarget.util ?? 0)} utilized) while holding ROAS ${boundOnTarget.roas.toFixed(2)} at ${pct(boundOnTarget.attainment ?? 0)} of target — it's profitable and budget-capped, so it's leaving orders on the table. Lift the ceiling before touching the target.`,
    });
  } else if (loosen) {
    items.push({
      lever: "TARGET",
      action: `Lower the ROAS target a step on "${short(loosen.name)}" to recover orders`,
      why: `Delivering ROAS ${loosen.roas.toFixed(2)} at ${pct(loosen.attainment ?? 0)} of its ${loosen.target?.toFixed(2)} target with budget headroom (${pct(loosen.util ?? 0)} utilized). Budget isn't binding, so the target is the throttle — easing it trades a little ROAS for orders.`,
    });
  }
  const scale = d.engagement.filter((e) => e.verdict === "SCALE").sort((a, b) => (a.c.cost_per_order ?? 9e9) - (b.c.cost_per_order ?? 9e9))[0];
  if (scale) {
    items.push({
      lever: "SCALE",
      action: `Feed more of @${scale.c.handle}'s creative`,
      href: scale.c.video_link,
      why: `CPO ${money2(scale.c.cost_per_order ?? 0)} on ${scale.c.orders} orders and only ${money(scale.c.ad_spend)} spent (CVR ${scale.c.conversion_rate?.toFixed(2) ?? "—"}%). Efficient and underfed — duplicate it into a higher-budget campaign / brief variants before it saturates.`,
    });
  }
  const replace = d.engagement.filter((e) => e.verdict === "REPLACE").sort((a, b) => b.c.ad_spend - a.c.ad_spend)[0];
  if (replace) {
    const wl = weakLink(replace.c);
    items.push({
      lever: "REPLACE",
      action: `Replace / refresh @${replace.c.handle}`,
      href: replace.c.video_link,
      why: `${money(replace.c.ad_spend)} spent at CPO ${money2(replace.c.cost_per_order ?? 0)} on just ${replace.c.orders} order${replace.c.orders === 1 ? "" : "s"}. Weakest signal: ${wl}. Biggest spender over the ${money(CAL.badCpo)} CPO line — cut it or brief a variant that fixes ${wl.toLowerCase()}.`,
    });
  }
  if (d.rejectedCount > 0) {
    items.push({
      lever: "FIX",
      action: `Clear the rejected queue (${d.rejectedCount})`,
      why: "Policy holds need a human to fix + replace; they never re-enter rotation on their own.",
    });
  }
  return items.map((it, i) => ({ ...it, rank: i + 1 }));
}

/** The creator handle, linked to the live TikTok video when Cruva returns one. */
function videoLink(c: GmvMaxCreative): string {
  const who = "@" + esc(c.handle);
  return c.video_link
    ? `<a class="vlink" href="${esc(c.video_link)}" target="_blank" rel="noopener">${who} \u2197</a>`
    : who;
}

/** Weakest of CTR / CPM / CVR for a creative — the fatigue/friction diagnosis. */
function weakLink(c: GmvMaxCreative): string {
  const flags: Array<[string, boolean]> = [
    ["CTR (relevance/fatigue)", (c.click_rate ?? 99) < CAL.lowCtr],
    ["CVR (PDP/checkout)", (c.conversion_rate ?? 99) < CAL.lowCvr],
    ["CPM (audience cost)", (cpmOf(c) ?? 0) > CAL.highCpm],
  ];
  const hit = flags.find((f) => f[1]);
  return hit ? hit[0] : "CPO (blended)";
}

// --------------------------------------------------------------------------- //
// Formatting
// --------------------------------------------------------------------------- //

const fmt = (n: number) => Math.round(n).toLocaleString();
const money = (n: number) => "$" + fmt(n);
const money2 = (n: number) => "$" + n.toFixed(2);
const moneyK = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e6) return "$" + (n / 1e6).toFixed(2).replace(/\.?0+$/, "") + "M";
  if (a >= 1e3) return "$" + (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
  return "$" + Math.round(n).toLocaleString();
};
const pct = (n: number) => (n * 100).toFixed(0) + "%";
const signPct = (n: number) => (n >= 0 ? "+" : "") + (n * 100).toFixed(1) + "%";
const short = (s: string) => (s.length > 44 ? s.slice(0, 44) + "…" : s);
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

function delta(cur: number, prev: number, goodWhen: "up" | "down"): string {
  if (!prev) return `<span class="delta-flat">—</span>`;
  const d = (cur - prev) / prev;
  const good = goodWhen === "up" ? d > 0 : d < 0;
  const cls = Math.abs(d) < 0.0005 ? "delta-flat" : good ? "delta-pos" : "delta-neg";
  const arrow = d > 0 ? "▲" : d < 0 ? "▼" : "—";
  return `<span class="${cls}">${arrow} ${signPct(d)}</span>`;
}

function effTile(lbl: string, tag: string, val: string, foot: string, note: string): string {
  return `<div class="eff"><div class="lbl">${lbl}<span class="tag">${tag}</span></div><div class="val">${val}</div><div class="d">${foot}</div><div class="note">${note}</div></div>`;
}

function benchDot(ok: boolean): string {
  return `<span class="dot ${ok ? "ok" : "bad"}">●</span> <span class="muted">${ok ? "on benchmark" : "below benchmark"}</span>`;
}

const VERDICT_CHIP: Record<MatrixVerdict, string> = { SCALE: "scale", MAINTAIN: "maintain", REPLACE: "replace", CUT: "cut" };

// Client marks, inlined at build time so the deliverable stays offline-safe.
// Set once in main() from the config's brand_assets block. The report carries
// the client's identity only — there is no vendor/product chrome to fall back to.
let BRAND_LOGO = "";
let BRAND_LOGO_FOOTER = "";
let BRAND_LOGO_H = 46;
let BRAND_LOGO_FOOTER_H = 24;

/** Read one client mark next to the config and inline it as a data URI. */
async function loadBrandAsset(rel: string | undefined, dir: string): Promise<string> {
  if (!rel) return "";
  const path = join(dir, rel);
  if (!existsSync(path)) return "";
  const ext = (path.split(".").pop() ?? "png").toLowerCase();
  if (ext === "svg") {
    return "data:image/svg+xml;base64," + Buffer.from(await Bun.file(path).text()).toString("base64");
  }
  const b64 = Buffer.from(await Bun.file(path).arrayBuffer()).toString("base64");
  return `data:image/${ext === "jpg" ? "jpeg" : ext};base64,${b64}`;
}


// --------------------------------------------------------------------------- //
// HTML
// --------------------------------------------------------------------------- //

function render(d: AuditData): string {
  const v = verdict(d);
  const k = d.kpis;
  const acts = actions(d);

  const kpiCard = (lbl: string, val: string, dChip: string, note: string) =>
    `<div class="kpi"><div class="lbl">${lbl}</div><div class="val">${val}</div><div class="d">${dChip}</div><div class="note">${note}</div></div>`;

  const pacingRows = d.pacing.slice(0, 8).map((p) => {
    const att = p.attainment;
    const attCls = att === null ? "delta-flat" : att >= 0.98 ? "delta-pos" : att >= 0.85 ? "delta-warn" : "delta-neg";
    const utilCls = p.bound ? "delta-neg" : "delta-flat";
    return `<tr>
      <td>${esc(short(p.name))}<br><span class="muted">${p.status}</span></td>
      <td class="num">${money(p.spend)}<br>${p.spendPrev !== null ? delta(p.spend, p.spendPrev, "up") : ""}</td>
      <td class="num">${p.budget ? money2(p.budget) + "/day" : "—"}</td>
      <td class="num"><span class="${utilCls}">${p.util !== null ? pct(p.util) : "—"}</span>${p.bound ? '<br><span class="muted">bound</span>' : ""}</td>
      <td class="num strong">${p.roas.toFixed(2)}</td>
      <td class="num">${p.target?.toFixed(2) ?? "—"}</td>
      <td class="num"><span class="${attCls}">${att !== null ? pct(att) : "—"}</span></td>
      <td class="num">${money2(p.cpa)}<br>${p.cpaPrev !== null ? delta(p.cpa, p.cpaPrev, "down") : ""}</td>
    </tr>`;
  }).join("");

  const engRows = d.engagement.slice(0, 14).map((e) => {
    const c = e.c;
    const ctrBad = (c.click_rate ?? 99) < CAL.lowCtr;
    const cvrBad = (c.conversion_rate ?? 99) < CAL.lowCvr;
    const cpmBad = (e.cpm ?? 0) > CAL.highCpm;
    return `<tr>
      <td>${videoLink(c)}<br><span class="muted">${esc((c.title ?? "").slice(0, 40))}</span></td>
      <td class="num strong">${c.cost_per_order !== null ? money2(c.cost_per_order) : "—"}</td>
      <td class="num">${fmt(c.orders)}</td>
      <td class="num">${money(c.ad_spend)}</td>
      <td class="num ${ctrBad ? "flag" : ""}">${c.click_rate?.toFixed(2) ?? "—"}%</td>
      <td class="num ${cpmBad ? "flag" : ""}">${e.cpm !== null ? money2(e.cpm) : "—"}</td>
      <td class="num ${cvrBad ? "flag" : ""}">${c.conversion_rate?.toFixed(2) ?? "—"}%</td>
      <td><span class="chip chip-${VERDICT_CHIP[e.verdict]}">${e.verdict}</span></td>
    </tr>`;
  }).join("");

  const q = { SCALE: 0, MAINTAIN: 0, REPLACE: 0, CUT: 0 } as Record<MatrixVerdict, number>;
  for (const e of d.engagement) q[e.verdict]++;

  const actRows = acts.map((a) => `<tr>
      <td class="num strong">${a.rank}</td>
      <td><span class="chip chip-lever-${a.lever.toLowerCase()}">${a.lever}</span></td>
      <td><strong>${esc(a.action)}</strong>${a.href ? ` <a class="vlink" href="${esc(a.href)}" target="_blank" rel="noopener">watch \u2197</a>` : ""}<br><span class="muted">${esc(a.why)}</span></td>
    </tr>`).join("");

  const boundCount = d.pacing.filter((p) => p.bound).length;
  const budgetsBind = boundCount > 0;
  const pacingLede = budgetsBind
    ? `On this shop some daily budgets are binding, so <b>utilization matters</b>: a campaign spending near its cap (<span class="delta-neg">bound</span>) while hitting its ROAS target is leaving orders on the table — the fix is <b>raise the budget</b>, not lower the target.`
    : `On this shop budgets aren't binding, so the <b>ROAS target</b> is the throttle: a campaign pinned at its target with budget headroom recovers orders by <b>easing the target</b>, not raising budget.`;

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Creative Fatigue Audit — ${esc(BRAND)} — ${d.window.from} → ${d.window.to}</title>
<style>
${chassisCss(skin)}
</style></head><body><div class="wrap">

<div class="brandbar"><span class="brand">${BRAND_LOGO
  ? `<img class="mark logo" src="${BRAND_LOGO}" alt="${esc(BRAND)}" style="height:${BRAND_LOGO_H}px">`
  : `<span class="brand-word">${esc(BRAND)}</span>`}</span></div>

<div class="hero">
  <div class="eyebrow">GMV Max · Creative Intelligence</div>
  <h1>Creative Fatigue Audit</h1>
  <div class="dek">Which TikTok Shop creatives to <b>scale</b>, <b>hold</b>, or <b>kill</b> this week — read straight from GMV Max ad delivery, not guesswork.</div>
  <div class="metaline"><b>${esc(BRAND)}</b> &nbsp;·&nbsp; ${d.window.from} → ${d.window.to} &nbsp;·&nbsp; vs ${d.prior.from} → ${d.prior.to}</div>
  <div class="kpis">
    ${kpiCard("ROAS", k.roas.toFixed(2), delta(k.roas, k.roasPrev, "up"), "ad revenue ÷ spend · WoW")}
    ${kpiCard("CPA", money2(k.cpa), delta(k.cpa, k.cpaPrev, "down"), "cost per order · WoW")}
    ${kpiCard("Ad spend", moneyK(k.spend), delta(k.spend, k.spendPrev, "up"), `${fmt(k.orders)} orders`)}
    ${kpiCard("Ad revenue", moneyK(k.revenue), delta(k.revenue, k.revenuePrev, "up"), "GMV Max attributed")}
  </div>
</div>

<div class="banner">
  <span class="bh">📋 The weekly read — ${esc(v.headline)}</span>
  ${esc(v.read)}
</div>

<h2><span class="n">1</span>Profitability &amp; pacing</h2>
<p class="sub">GMV Max is auto-managed — your levers are the <b>ROAS target</b>, the <b>daily budget</b>, and <b>which creatives feed</b>. ${pacingLede} Attainment = delivered ROAS ÷ target.</p>
<table><thead><tr><th>Campaign</th><th>Spend (WoW)</th><th>Daily budget</th><th>Utilization</th><th>ROAS</th><th>Target</th><th>Attain</th><th>CPA (WoW)</th></tr></thead><tbody>${pacingRows}</tbody></table>
<p class="legend">Utilization = (weekly spend ÷ 7) ÷ daily budget; <span class="delta-neg">bound</span> = ≥${pct(CAL.budgetBound)} of the daily cap. Attainment: <span class="delta-pos">≥98% on target</span> · <span class="delta-warn">85–98% chasing</span> · <span class="delta-neg">&lt;85% missing</span>. ${boundCount} campaign${boundCount === 1 ? " is" : "s are"} budget-bound this week. ${d.stranded.length} paused/disabled campaign${d.stranded.length === 1 ? "" : "s"} still hold a budget allocation (archive-pass candidates — not live spend).</p>

<h2><span class="n">2</span>Engagement efficiency</h2>
<p class="sub">The auction &amp; funnel read that surfaces fatigue and friction. <b>AOV is weekly</b> (campaign-level, real WoW). <b>CTR / CPM / CVR are blended lifetime</b> across the top ${d.efficiency.sampleN} delivering creatives by spend (impression/click-weighted). Benchmarks: CTR ≥ ${CAL.lowCtr}% healthy · CPM watch &gt; ${money(CAL.highCpm)} · CVR ≥ ${CAL.lowCvr}% healthy.</p>
<div class="effgrid">
  ${effTile("AOV", "weekly", d.efficiency.aov !== null ? money2(d.efficiency.aov) : "—", d.efficiency.aov !== null && d.efficiency.aovPrev !== null ? delta(d.efficiency.aov, d.efficiency.aovPrev, "up") : "", "revenue ÷ orders")}
  ${effTile("Link CTR", "life", d.efficiency.ctr !== null ? d.efficiency.ctr.toFixed(2) + "%" : "—", benchDot((d.efficiency.ctr ?? 0) >= CAL.lowCtr), "clicks ÷ impressions · relevance/fatigue")}
  ${effTile("CPM", "life", d.efficiency.cpm !== null ? money2(d.efficiency.cpm) : "—", benchDot((d.efficiency.cpm ?? 0) <= CAL.highCpm), "per 1k impressions · auction cost")}
  ${effTile("CVR", "life", d.efficiency.cvr !== null ? d.efficiency.cvr.toFixed(2) + "%" : "—", benchDot((d.efficiency.cvr ?? 0) >= CAL.lowCvr), "orders ÷ clicks · PDP/checkout")}
</div>
<p class="legend">Also blended: CPC ${d.efficiency.cpc !== null ? money2(d.efficiency.cpc) : "—"} (spend ÷ clicks). These are <b>volume-weighted</b> (high-impression creatives dominate). CTR/CPM/CVR are lifetime, not this week — a green dot means standing efficiency is healthy, not that it moved WoW.</p>

<h2><span class="n">3</span>Creative health — scale · hold · replace</h2>
<p class="sub">The fatigue verdict, ranked on <b>cost per order</b> (CPO is robust even where creative-level revenue is capped, so CPO + real order counts are the trustworthy signal). Every verdict is guarded by a <b>${CAL.minOrders}-order floor</b> — a creative with too few orders is held, never confidently scaled or cut. Pulled from the top ${d.efficiency.sampleN} by spend ∪ top 25 by CPO.</p>
<div class="matrix">
  <div class="mq scale"><div class="qn">${q.SCALE}</div><div class="ql" style="color:var(--green)">Scale ↑</div><div class="qd">Low CPO, underfed — feed more budget</div></div>
  <div class="mq maintain"><div class="qn">${q.MAINTAIN}</div><div class="ql" style="color:var(--blue)">Hold</div><div class="qd">Acceptable CPO or thin data — keep watching</div></div>
  <div class="mq replace"><div class="qn">${q.REPLACE}</div><div class="ql" style="color:var(--clay-deep)">Replace</div><div class="qd">Real spend, CPO &gt; ${money(CAL.badCpo)} — refresh or cut</div></div>
  <div class="mq cut"><div class="qn">${q.CUT}</div><div class="ql" style="color:var(--slate)">Cut / watch</div><div class="qd">Bad CPO, low spend — let go</div></div>
</div>
<table><thead><tr><th>Creative</th><th>CPO</th><th>Orders</th><th>Spend</th><th>CTR</th><th>CPM</th><th>CVR</th><th>Call</th></tr></thead><tbody>${engRows}</tbody></table>
<p class="legend">CPO, spend &amp; funnel rates are lifetime/attribution-based — use them to rank creatives against each other. Clay cell = weak vs benchmark: <b>CTR &lt; ${CAL.lowCtr}%</b> (relevance/fatigue) · <b>CPM &gt; ${money(CAL.highCpm)}</b> (audience cost) · <b>CVR &lt; ${CAL.lowCvr}%</b> (PDP/checkout friction). Roster: ${fmt(d.roster.counts.DELIVERING ?? 0)} delivering of ${fmt(d.roster.total)}; ${fmt(d.roster.counts.NOT_DELIVERYING ?? d.roster.counts.NOT_DELIVERING ?? 0)} benched, ${fmt(d.roster.counts.LEARNING ?? 0)} learning, ${fmt(d.roster.counts.IN_QUEUE ?? 0)} queued.</p>

<h2><span class="n">4</span>This week's moves</h2>
<p class="sub">Ranked by leverage. Each maps to one GMV Max lever — budget, ROAS target, or creative supply.</p>
<table><thead><tr><th>#</th><th>Lever</th><th>Move</th></tr></thead><tbody>${actRows}</tbody></table>

<div class="foot">
  <span class="fb">${BRAND_LOGO_FOOTER
    ? `<img class="mark logo" src="${BRAND_LOGO_FOOTER}" alt="" style="height:${BRAND_LOGO_FOOTER_H}px">`
    : `<b>${esc(BRAND)}</b>`} &nbsp;·&nbsp; GMV Max weekly audit · read-only</span>
  <span>Generated ${d.generatedAt} · ${esc(BRAND)} · campaign KPIs windowed (real WoW), creative KPIs lifetime</span>
</div>
</div></body></html>`;
}

// --------------------------------------------------------------------------- //
// Main
// --------------------------------------------------------------------------- //

/** Strip the standalone-document wrapper so the report can be published as a
 *  hosted Artifact (the host supplies its own <!doctype>/<html>/<head>/<body>). */
function toFragment(doc: string): string {
  const start = doc.indexOf("<title>");
  return doc.slice(start).replace("</style></head><body>", "</style>\n").replace(/<\/body><\/html>\s*$/, "").trim() + "\n";
}

export async function main(): Promise<void> {
  const { brand, cal } = await resolveConfig();
  CAL = cal;
  BRAND = brand.brand;
  skin = resolveSkin(CONFIG_PATH ? loadBrandTokens(join(dirname(CONFIG_PATH), "brand-tokens.json")) : null);
  const assets = brand.brand_assets;
  if (assets && CONFIG_PATH) {
    const dir = dirname(CONFIG_PATH);
    BRAND_LOGO = await loadBrandAsset(assets.header_logo, dir);
    BRAND_LOGO_FOOTER = await loadBrandAsset(assets.footer_logo, dir);
    if (assets.header_height) BRAND_LOGO_H = assets.header_height;
    if (assets.footer_height) BRAND_LOGO_FOOTER_H = assets.footer_height;
  }
  // Fixture mode: render from a frozen AuditData instead of the network. This is
  // what makes the golden check deterministic — every live input, including
  // generatedAt, is a field on this object, so replaying it reproduces the report
  // byte for byte. --dump-fixture captures one from a real run.
  const fixturePath = arg("fixture");
  let data: AuditData;
  if (fixturePath) {
    data = JSON.parse(await Bun.file(fixturePath).text()) as AuditData;
  } else {
    const apiKeyEnv = arg("api-key-env") ?? "CRUVA_API_KEY";
    const cfg: ClientConfig = { apiKey: loadApiKey(apiKeyEnv), shopId: brand.cruva_shop_id };
    data = await gather(cfg, new Date());
  }
  const dumpPath = arg("dump-fixture");
  if (dumpPath) {
    await Bun.write(dumpPath, JSON.stringify(data, null, 2) + "\n");
    console.error(`  captured fixture → ${dumpPath}`);
  }
  const html = render(data);

  // Flat client layout: write into the client's deliverables/ (relative to CWD).
  const outArg = arg("out");
  const base = outArg
    ? outArg.replace(/\.html$/, "")
    : `deliverables/gmv-max-weekly-audit-${data.window.to}`;
  const outPath = `${base}.html`;
  if (flag("dry-run")) {
    const v = verdict(data);
    console.log(`(dry-run) ${BRAND} — ${data.window.from} → ${data.window.to}: ROAS ${data.kpis.roas.toFixed(2)}, spend ${signPct(v.spendPct)} → ${v.headline}. Would write ${outPath}`);
    return;
  }
  await Bun.write(outPath, html);
  await Bun.write(`${base}.artifact.html`, toFragment(html));
  const v = verdict(data);
  const k = data.kpis;
  console.log(`✓ Creative Fatigue Audit — ${BRAND} — ${data.window.from} → ${data.window.to}`);
  console.log(`  ROAS ${k.roas.toFixed(2)} (${signPct((k.roas - k.roasPrev) / (k.roasPrev || 1))}) · CPA ${money2(k.cpa)} · spend ${signPct(v.spendPct)} → ${v.headline}`);
  console.log(`  wrote ${outPath}`);
}

if (import.meta.main) {
  try {
    await main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
