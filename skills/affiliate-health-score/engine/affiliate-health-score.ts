#!/usr/bin/env bun
/**
 * affiliate-health-score.ts — one grade + five-pillar scorecard for a TikTok Shop
 * affiliate program, computed live from the Cruva REST API. Brand-agnostic.
 *
 * TWO MODES, auto-detected on the current window's /shop/stats:
 *
 *   Spec B (PRIMARY) — /shop/stats returns a non-empty stat set (production shops).
 *     Full model: each metric scored as a LEVEL vs the shop's own trailing-N-window
 *     baseline (ratio anchors, own norm ≈ 70 pts) plus a least-squares TREND slope,
 *     over five pillars (Acquisition / Activation / Efficiency / Retention /
 *     Concentration). Floor rule + fragility flag + a C1 GMV Max attribution
 *     guardrail (paid-GMV share + organic-only concentration cross-check). The
 *     lead-magnet render adds: a RADAR hero (pentagon vs the healthy-80 line) with
 *     an OVERVIEW box (key leaks / key fixes / analysis), 4 ranked ⚡ IMMEDIATE
 *     FIXES, a per-pillar CAUSAL BREAKOUT (cause → why → fix), and the
 *     model-computed OPTIMIZATION KEY (headroom-ranked levers; plays from config).
 *     Degenerate-stat guard: sale-rate goes N/A when videos_with_sales mirrors
 *     videos_posted on every window. /shop/sps shown as context, never scored.
 *
 *   Spec A (FALLBACK) — /shop/stats returns an EMPTY stat set (demo shops like
 *     shops). Structural-only score from /timeseries/affiliates: Concentration
 *     (top-10 GMV share), Activation (share of roster with GMV>0), Growth
 *     (is_fast_growing share), Efficiency (median GMV per 1k views). NO trend;
 *     Acquisition & Retention are excluded and disclosed. The report labels this
 *     clearly in the hero + footer.
 *
 * Config (flat client layout, copied from /gmv-max-weekly-audit):
 *   --config <path>        default configs/affiliate-health-score.json
 *                          = { brand, cruva_shop_id, brand_tokens?, brand_assets?,
 *                              calibration?, data_caveats? }
 *   --api-key-env <VAR>    default CRUVA_API_KEY
 *   --window <days>        default 30
 *   --out <path.html>      override output path
 *   --no-write             print the summary, write nothing
 * The client config's `calibration` block deep-merges over the bundled
 * config.example.json. Output → deliverables/affiliate-health-score-<YYYY-MM-DD>.html (+ .md).
 *
 * Posture: READ-ONLY. No DMs, no mutations. Every number traces to a Cruva call;
 * every weight/anchor lives in config.
 */

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  fetchAffiliates,
  fetchCampaigns,
  fetchShopStats,
  fetchSps,
  fetchVideos,
  throttle,
  type AffiliateRow,
  type ClientConfig,
  type DateRange,
  type StatRow,
} from "./lib/cruva-stats.ts";
import {
  avg,
  baseline,
  compositeIndex,
  hasRedPillar,
  isFragile,
  lerpScore,
  levelOf,
  makeBands,
  median,
  overallTrend as computeOverallTrend,
  percentileOf,
  pillarScore,
  resolveGrade,
  slopePctPerMonth,
  toneOf,
  trendArrow,
  trendWord,
  type Anchors,
  type BandCutoffs,
  type Metric,
  type Pillar,
} from "./lib/scorer.ts";
import { resolveSkin, loadBrandTokens } from "./lib/house-skin/index.ts";
import {
  DEFAULT_TOKENS,
  tokensFromSkin,
  renderHtml,
  renderMd,
  type BrandTokens,
  type CausalRow,
  type CreatorRow,
  type Fix,
  type HeadlineKpi,
  type Leak,
  type Lever,
  type ScoreModel,
} from "./lib/scorecard.ts";

// --------------------------------------------------------------------------- //
// Paths / CLI
// --------------------------------------------------------------------------- //

const HERE = dirname(fileURLToPath(import.meta.url));
const CALIBRATION_DEFAULTS = join(HERE, "config.example.json");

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

// --------------------------------------------------------------------------- //
// Config
// --------------------------------------------------------------------------- //

interface PillarWeights {
  acquisition: number;
  activation: number;
  efficiency: number;
  retention: number;
  concentration: number;
}
interface FallbackWeights {
  activation: number;
  growth: number;
  efficiency: number;
  concentration: number;
}
interface AnchorSet {
  ratio: Anchors;
  top10Share: Anchors;
  topSkuShare: Anchors;
  midTier: Anchors;
}
interface FallbackCal {
  weights: FallbackWeights;
  anchors: { top10Share: Anchors; activationShare: Anchors; growthShare: Anchors; efficiencyGpm: Anchors };
}
interface LeverPlay {
  title: string;
  play: string;
}
interface Calibration {
  n_trailing: number;
  pillar_weights: PillarWeights;
  band_cutoffs: BandCutoffs;
  floor_at_risk_max: number;
  stat_keys: string[];
  anchors: AnchorSet;
  /** One lever-play line per scored metric label — the optimization-key fix copy, tunable per client. */
  lever_plays: Record<string, LeverPlay>;
  fallback: FallbackCal;
}
interface ClientConfigFile {
  brand: string;
  cruva_shop_id: string;
  brand_tokens?: Partial<BrandTokens>;
  calibration?: Partial<Calibration>;
  /** Client chrome. `header_logo` is a path RELATIVE TO THE CLIENT CONFIG (so it
   * travels with the client folder, not the cwd) and is base64-inlined at build
   * time — the deliverable stays a single offline-safe file. Absent = the header
   * renders type-only, which is the correct look for an unbranded card. */
  brand_assets?: { header_logo?: string; header_height?: number };
  /** Data-completeness notes rendered as a banner under the hero (HTML + md).
   * Use for a source that is absent or mid-backfill: the grade still stands as
   * computed, but the reader is told what the diagnosis cannot yet see. */
  data_caveats?: string[];
}

function isObj(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}
/** Recursive merge for plain objects; arrays and scalars replace wholesale. */
function deepMerge<T>(base: T, over: unknown): T {
  if (!isObj(base) || !isObj(over)) return (over === undefined ? base : (over as T));
  const out: Record<string, unknown> = { ...base };
  for (const k of Object.keys(over)) {
    const b = (base as Record<string, unknown>)[k];
    out[k] = isObj(b) && isObj(over[k]) ? deepMerge(b, over[k]) : over[k];
  }
  return out as T;
}

async function resolveConfig(): Promise<{ client: ClientConfigFile; cal: Calibration }> {
  const configPath = arg("config") ?? "configs/affiliate-health-score.json";
  configPathUsed = configPath;
  if (!existsSync(configPath)) {
    throw new Error(
      `No client config at ${configPath} — create it with { "brand", "cruva_shop_id", "brand_tokens"?, "calibration"? }. See the engine's config.example.json for calibration keys.`,
    );
  }
  const client = await loadJson<ClientConfigFile>(configPath);
  // LOCAL PATCH (2026-09-04): --fixture renders from a frozen file and makes no
  // HTTP call, so a shop id is not merely unnecessary there — requiring one forces
  // a fake 24-hex id into a test config, which is exactly the kind of stray id
  // scripts/check-shops.ts exists to catch. Backport candidate.
  if (!arg("fixture") && (!client.cruva_shop_id || client.cruva_shop_id.startsWith("<"))) {
    throw new Error(`${configPath} has no real cruva_shop_id`);
  }
  const defaults = await loadJson<Calibration>(CALIBRATION_DEFAULTS);
  const cal = deepMerge<Calibration>(defaults, client.calibration ?? {});
  return { client, cal };
}

function loadApiKey(envVar: string): string {
  const v = (globalThis as { Bun?: { env?: Record<string, string | undefined> } }).Bun?.env?.[envVar] ?? process.env[envVar];
  if (!v) throw new Error(`${envVar} not set (put it in .env or pass --api-key-env <VAR>)`);
  return v;
}

// --------------------------------------------------------------------------- //
// Date windows
// --------------------------------------------------------------------------- //

const DAY = 864e5;
function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}
/** Current + N trailing back-to-back windows, oldest → current (last = current). */
function buildWindows(today: Date, windowDays: number, nTrailing: number): DateRange[] {
  const windows: DateRange[] = [];
  for (let i = nTrailing; i >= 0; i--) {
    const to = new Date(today.getTime() - i * windowDays * DAY);
    const from = new Date(to.getTime() - windowDays * DAY + DAY);
    windows.push({ from: iso(from), to: iso(to) });
  }
  return windows;
}

// --------------------------------------------------------------------------- //
// Formatting (display only)
// --------------------------------------------------------------------------- //

const fmt$ = (n: number): string => "$" + Math.round(n).toLocaleString();
const fmtPct = (n: number, d = 1): string => n.toFixed(d) + "%";
const ofNorm = (ratio: number | null): string => (ratio == null ? "" : (100 * ratio).toFixed(0) + "% of norm");

// --------------------------------------------------------------------------- //
// Shared roster structure (both modes)
// --------------------------------------------------------------------------- //

interface RosterShape {
  affs: AffiliateRow[];
  affGmv: AffiliateRow[];
  totalAffGmv: number;
  top3Share: number;
  top10Share: number;
  midTierDepth: number;
  topCreators: CreatorRow[];
  upAndComers: CreatorRow[];
  fastGrowers: number;
}

function rosterShape(affs: AffiliateRow[]): RosterShape {
  const affGmv = affs.filter((a) => a.gmv > 0);
  const totalAffGmv = affGmv.reduce((s, a) => s + a.gmv, 0) || 1;
  const gmvDesc = affGmv.map((a) => a.gmv).sort((x, y) => y - x);
  const shareOf = (n: number): number => (100 * gmvDesc.slice(0, n).reduce((s, v) => s + v, 0)) / totalAffGmv;
  const top10Share = shareOf(10);
  return {
    affs,
    affGmv,
    totalAffGmv,
    top3Share: shareOf(3),
    top10Share,
    midTierDepth: 100 - top10Share,
    topCreators: affGmv.slice(0, 8).map((a) => ({ handle: a.handle, gmv: a.gmv, videos: a.video_count, fast: a.is_fast_growing })),
    upAndComers: affs.filter((a) => a.is_fast_growing).slice(0, 6).map((a) => ({ handle: a.handle, gmv: a.gmv, videos: a.video_count, fast: true })),
    fastGrowers: affs.filter((a) => a.is_fast_growing).length,
  };
}

// --------------------------------------------------------------------------- //
// Optimization key + leaks (shared by both modes)
// --------------------------------------------------------------------------- //

/**
 * Model-computed headroom per lever:
 *   gain = (100 − metricScore) × metric share of pillar × pillar share of composite
 * — what the index picks up if that one metric scores a perfect 100 through the
 * same anchors. A score counterfactual, NOT a GMV forecast. Levers under 0.5 pts
 * are omitted (at or within noise of their ceiling); plays come from config.
 */
function computeLevers(pillars: Pillar[], plays: Record<string, LeverPlay>): Lever[] {
  const scoredP = pillars.filter((p) => p.score != null);
  const wsum = scoredP.reduce((s, p) => s + p.weight, 0) || 1;
  const levers: Lever[] = [];
  for (const p of scoredP) {
    const scoredM = p.metrics.filter((x) => x.score != null);
    const mw = scoredM.reduce((s, x) => s + (x.weight ?? 1), 0) || 1;
    for (const x of scoredM) {
      const lp = plays[x.label];
      if (!lp) continue;
      const gain = (100 - x.score!) * ((x.weight ?? 1) / mw) * (p.weight / wsum);
      if (gain < 0.5) continue;
      levers.push({ ...lp, pillar: p.name, metric: x.label, current: Math.round(x.score!), gain });
    }
  }
  return levers.sort((a, b) => b.gain - a.gain);
}

/** Key leaks = scored metrics under 70, weakest first (the overview box list). */
function computeLeaks(pillars: Pillar[]): Leak[] {
  return pillars
    .flatMap((p) => p.metrics.filter((x) => x.score != null).map((x) => ({ label: x.label, display: x.display, score: x.score!, pillar: p.name })))
    .sort((a, b) => a.score - b.score)
    .filter((x) => x.score < 70)
    .slice(0, 3);
}

// --------------------------------------------------------------------------- //
// Spec B — level-vs-baseline + trend
// --------------------------------------------------------------------------- //

async function runSpecB(
  cfg: ClientConfig,
  cal: Calibration,
  client: ClientConfigFile,
  windows: DateRange[],
  curStats: StatRow[],
  windowDays: number,
): Promise<ScoreModel> {
  const cur = windows[windows.length - 1]!;
  const A = cal.anchors;

  // All windows' stats (current already fetched; fetch the trailing ones
  // sequentially with a polite throttle — Cruva runs ~3 req/s).
  const trailing: StatRow[][] = [];
  for (const w of windows.slice(0, -1)) {
    trailing.push(await fetchShopStats(cfg, w, cal.stat_keys));
    await throttle();
  }
  const windowStats: Record<string, number>[] = [...trailing, curStats].map((rows) => {
    const m: Record<string, number> = {};
    for (const r of rows) m[r.key] = r.total_count;
    return m;
  });

  const S: Record<string, { v: number; mom: number | null; title: string }> = {};
  for (const r of curStats) S[r.key] = { v: r.total_count, mom: r.percent_change, title: r.title };
  const stat = (k: string): number => S[k]?.v ?? 0;
  const statMom = (k: string): number | null => S[k]?.mom ?? null;
  const series = (k: string): number[] => windowStats.map((m) => m[k] ?? 0);
  const base = (k: string): number | null => baseline(series(k));
  const lvl = (k: string) => levelOf(series(k), A.ratio, stat(k));
  const fmtBase = (b: number | null, digits = 0): string =>
    b == null ? "no baseline" : `${windows.length - 1}-window baseline ${b.toLocaleString(undefined, { maximumFractionDigits: digits })}`;

  // Structure (concentration, up-and-comers, per-creator GPM percentile).
  const affs = await fetchAffiliates(cfg, cur);
  const roster = rosterShape(affs);
  const perCreatorGpm = roster.affGmv.filter((a) => a.views > 0).map((a) => a.gmv / (a.views / 1000));

  // Videos (top-SKU share + organic-only concentration cross-check).
  const vids = await fetchVideos(cfg, cur);
  const vidTotal = vids.reduce((s, v) => s + v.gmv, 0) || 1;
  const skuMap = new Map<string, number>();
  for (const v of vids) {
    const pid = v.product_id ?? "?";
    skuMap.set(pid, (skuMap.get(pid) ?? 0) + v.gmv);
  }
  const topSkuShare = skuMap.size ? (100 * Math.max(...skuMap.values())) / vidTotal : 0;

  // Shop performance score — hero context only, never scored. 0/absent → n/a.
  let sps: number | null = null;
  try {
    sps = await fetchSps(cfg);
  } catch {
    /* sps surface optional */
  }

  // C1 GMV Max attribution guardrail — measure the exposure AND recompute top-10
  // concentration on the organic-only slice (videos with ad_spend = 0) as a
  // sensitivity check. If the organic slice is too thin (>80% of GMV boosted),
  // the cross-check isn't clean; the renderer says so instead of hiding it.
  let gmvMax = {
    paidGmvShare: 0,
    activeCampaigns: 0,
    activeSkus: 0,
    adSpend: 0,
    top10Organic: null as number | null,
  };
  try {
    const camp = await fetchCampaigns(cfg, cur);
    const active = camp.campaigns.filter((c) => c.operation_status === "ENABLE");
    const skus = new Set(active.flatMap((c) => c.item_group_ids.split(",").filter(Boolean)));
    const paidGmv = vids.filter((v) => v.ad_spend > 0).reduce((s, v) => s + v.gmv, 0);
    const organicByHandle = new Map<string, number>();
    for (const v of vids) {
      if (v.ad_spend === 0) organicByHandle.set(v.handle, (organicByHandle.get(v.handle) ?? 0) + v.gmv);
    }
    const orgDesc = [...organicByHandle.values()].sort((a, b) => b - a);
    const orgTotal = orgDesc.reduce((s, v) => s + v, 0);
    gmvMax = {
      paidGmvShare: (100 * paidGmv) / vidTotal,
      activeCampaigns: active.length,
      activeSkus: skus.size,
      adSpend: camp.adSpendTotal,
      top10Organic: orgTotal > 0 ? (100 * orgDesc.slice(0, 10).reduce((s, v) => s + v, 0)) / orgTotal : null,
    };
  } catch {
    /* ads surface optional — guardrail degrades to undisclosed-exposure note */
  }

  // ---- pillars ----------------------------------------------------------- //
  const p1: Metric[] = [];
  {
    const L = lvl("distinct_creators");
    p1.push({ label: "Active creators vs baseline", display: `${stat("distinct_creators").toLocaleString()} · ${ofNorm(L.ratio)}`, basis: fmtBase(L.base), score: L.score });
    const L2 = lvl("first_time_posters");
    p1.push({ label: "First-time posters vs baseline", display: `${stat("first_time_posters").toLocaleString()} · ${ofNorm(L2.ratio)}`, basis: `${fmtBase(L2.base)} · ${fmtPct((100 * stat("first_time_posters")) / (stat("distinct_creators") || 1))} of actives are new`, score: L2.score });
  }
  const p1Trend = slopePctPerMonth(series("distinct_creators"));

  const p2: Metric[] = [];
  {
    const L = lvl("samples_delivered");
    p2.push({ label: "Sample throughput vs baseline", display: `${stat("samples_delivered").toLocaleString()} · ${ofNorm(L.ratio)}`, basis: fmtBase(L.base), score: L.score });
    const L2 = lvl("sample_requests");
    p2.push({ label: "Sample demand vs baseline", display: `${stat("sample_requests").toLocaleString()} requests · ${ofNorm(L2.ratio)}`, basis: fmtBase(L2.base), score: L2.score });
  }
  p2.push({ label: "GMV per delivered sample", display: fmt$(stat("gmv_per_sample_delivered")), score: null, basis: "context only — derived ratio (GMV ÷ samples); rises mechanically when deliveries fall" });
  p2.push({ label: "True sample-to-post rate", display: "N/A", basis: "REST /samples/list is a live queue, not posted history — v1 gap", score: null });
  const p2Trend = slopePctPerMonth(series("samples_delivered"));

  // Degenerate-stat guard: on some shops videos_with_sales mirrors videos_posted
  // exactly across every window — Cruva doesn't differentiate the stat there, so
  // sale-rate is unmeasurable and must be N/A, not a flattering 100%-of-norm.
  const saleRateDegenerate = windowStats.every((m) => (m.videos_with_sales ?? 0) === (m.videos_posted ?? 0));
  const saleRateSeries = windowStats.map((m) => (100 * (m.videos_with_sales ?? 0)) / (m.videos_posted || 1));
  const saleRateCur = saleRateSeries[saleRateSeries.length - 1]!;
  const saleRateBase = saleRateSeries.slice(0, -1).reduce((s, v) => s + v, 0) / Math.max(1, saleRateSeries.length - 1);
  const p3: Metric[] = [];
  if (saleRateDegenerate) {
    p3.push({ label: "Sale-rate vs baseline", display: "N/A", score: null, basis: "videos with sales mirrors videos posted on this shop in every window; the data source does not separate the two here, so sale rate cannot be measured" });
  } else {
    p3.push({ label: "Sale-rate vs baseline", display: `${fmtPct(saleRateCur)} of videos sell · ${((100 * saleRateCur) / (saleRateBase || 1)).toFixed(0)}% of norm`, basis: `zero-sale ${fmtPct(100 - saleRateCur)} · baseline sale-rate ${fmtPct(saleRateBase)}`, score: saleRateBase > 0 ? lerpScore(saleRateCur / saleRateBase, A.ratio) : null });
  }
  {
    const L = lvl("gpm");
    p3.push({ label: "GPM vs baseline", display: `${fmt$(stat("gpm"))}/1k · ${ofNorm(L.ratio)}`, basis: `${fmtBase(L.base, 1)} · roster context: p${Math.round(100 * percentileOf(stat("gpm"), perCreatorGpm))} of active creators`, score: L.score });
    const L2 = lvl("avg_gmv_per_video");
    p3.push({ label: "GMV per video vs baseline", display: `${fmt$(stat("avg_gmv_per_video"))} · ${ofNorm(L2.ratio)}`, basis: fmtBase(L2.base), score: L2.score });
  }
  const p3Trend = slopePctPerMonth(series("avg_gmv_per_video"));

  const p4: Metric[] = [];
  {
    const L = lvl("avg_videos_per_creator");
    p4.push({ label: "Content velocity vs baseline", display: `${stat("avg_videos_per_creator").toFixed(2)} videos/creator · ${ofNorm(L.ratio)}`, basis: fmtBase(L.base, 2), score: L.score });
  }
  p4.push({ label: "Cohort M2 retention", display: "N/A", basis: "needs multi-month snapshot warehouse — v2", score: null });
  const p4Trend = slopePctPerMonth(series("avg_videos_per_creator"));

  const p5: Metric[] = [];
  p5.push({ label: "Top-10 creator GMV share", display: fmtPct(roster.top10Share), basis: `top-3 = ${fmtPct(roster.top3Share)} · structural (lifetime GMV)${gmvMax.top10Organic != null ? ` · organic-only sensitivity: ${fmtPct(gmvMax.top10Organic)}` : ""}`, score: lerpScore(roster.top10Share, A.top10Share) });
  p5.push({ label: "Top-SKU GMV share", display: fmtPct(topSkuShare), basis: `${skuMap.size} SKUs in mix`, score: lerpScore(topSkuShare, A.topSkuShare) });
  p5.push({ label: "Mid-tier depth (outside top-10)", display: fmtPct(roster.midTierDepth), basis: "GMV not concentrated in whales", score: lerpScore(roster.midTierDepth, A.midTier) });
  p5.push({ label: "GMV Max attribution exposure", display: `${fmtPct(gmvMax.paidGmvShare, 0)} of video GMV boosted`, score: null, basis: `guardrail, not scored — ${gmvMax.activeCampaigns} active campaigns / ${gmvMax.activeSkus} SKUs / ${fmt$(gmvMax.adSpend)} spend; boosted-video GMV blends paid+organic attribution${gmvMax.paidGmvShare > 80 ? `; organic-only slice is ${fmtPct(100 - gmvMax.paidGmvShare, 0)} of GMV, too thin for a clean concentration cross-check` : ""}` });

  const w = cal.pillar_weights;
  const pillars: Pillar[] = [
    { key: "acquisition", name: "Acquisition", weight: w.acquisition, metrics: p1, trend: p1Trend, ...pillarScore(p1) },
    { key: "activation", name: "Activation", weight: w.activation, metrics: p2, trend: p2Trend, ...pillarScore(p2) },
    { key: "efficiency", name: "Efficiency", weight: w.efficiency, metrics: p3, trend: p3Trend, ...pillarScore(p3) },
    { key: "retention", name: "Retention", weight: w.retention, metrics: p4, trend: p4Trend, ...pillarScore(p4) },
    { key: "concentration", name: "Concentration", weight: w.concentration, metrics: p5, trend: null, ...pillarScore(p5) },
  ];

  const index = compositeIndex(pillars);
  const overallTrend = computeOverallTrend(pillars);
  const bands = makeBands(cal.band_cutoffs);
  const grade = resolveGrade(index, pillars, bands, cal.floor_at_risk_max);

  // Retro trajectory: score each past window vs its OWN preceding baseline.
  const concScore = pillarScore(p5).score ?? 0;
  const trajectory: { label: string; index: number | null }[] = [];
  for (let iw = 0; iw < windowStats.length; iw++) {
    if (iw === 0) {
      trajectory.push({ label: windows[iw]!.to.slice(5), index: null });
      continue;
    }
    const curW = windowStats[iw]!;
    const basePast = (k: string): number | null => {
      const vals = windowStats.slice(0, iw).map((m) => m[k] ?? 0).filter((v) => v !== 0);
      return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
    };
    const lv = (k: string): number | null => {
      const b = basePast(k);
      return b == null ? null : lerpScore((curW[k] ?? 0) / b, A.ratio);
    };
    const srCur = (100 * (curW.videos_with_sales ?? 0)) / (curW.videos_posted || 1);
    const srBaseVals = windowStats.slice(0, iw).map((m) => (100 * (m.videos_with_sales ?? 0)) / (m.videos_posted || 1));
    const srBase = srBaseVals.reduce((s, v) => s + v, 0) / Math.max(1, srBaseVals.length);
    const parts: [number | null, number][] = [
      [avg([lv("distinct_creators"), lv("first_time_posters")]), w.acquisition],
      [avg([lv("samples_delivered"), lv("sample_requests")]), w.activation],
      [avg([!saleRateDegenerate && srBase > 0 ? lerpScore(srCur / srBase, A.ratio) : null, lv("gpm"), lv("avg_gmv_per_video")]), w.efficiency],
      [avg([lv("avg_videos_per_creator")]), w.retention],
      [concScore, w.concentration],
    ];
    const valid = parts.filter((p): p is [number, number] => p[0] != null);
    const idx = valid.reduce((s, [v, wt]) => s + v * wt, 0) / valid.reduce((s, [, wt]) => s + wt, 0);
    trajectory.push({ label: windows[iw]!.to.slice(5), index: Math.round(idx) });
  }

  // Roster segments for the fixes section (aggregates only, no PII).
  const posters = affs.filter((a) => a.video_count >= 1);
  const oneVidStoppers = posters.filter((a) => a.video_count === 1).length;
  const zeroEarnPosters = posters.filter((a) => a.gmv <= 0).length;
  const whales = posters.filter((a) => a.gmv >= 10000);
  const whaleGmvShare = (100 * whales.reduce((s, a) => s + a.gmv, 0)) / roster.totalAffGmv;
  const top1Share = (100 * (roster.affGmv[0]?.gmv ?? 0)) / roster.totalAffGmv;

  // Why-this-score narrative + fixes — DERIVED from the data (weakest pillars
  // first), never a scripted narrative.
  const gpvSeries = series("avg_gmv_per_video");
  const sampLevel = ((100 * stat("samples_delivered")) / (base("samples_delivered") || 1)).toFixed(0);
  const conc = pillars.find((p) => p.key === "concentration")!;
  const dyn = pillars.filter((p) => p.key !== "concentration" && p.score != null).sort((a, b) => a.score! - b.score!);
  const weakest = dyn[0];
  const strongest = dyn[dyn.length - 1];
  const pillarPhrase: Record<string, string> = {
    acquisition: `creator supply (${stat("distinct_creators").toLocaleString()} actives, ${stat("first_time_posters").toLocaleString()} first-timers)`,
    activation: `the sample engine (deliveries at ${sampLevel}% of norm)`,
    efficiency: `content economics (GMV/video ${fmt$(gpvSeries[0] ?? 0)} → ${fmt$(gpvSeries[gpvSeries.length - 1] ?? 0)} over ${gpvSeries.length} windows${saleRateDegenerate ? "" : `; ${fmtPct(saleRateCur)} of videos sell vs ${fmtPct(saleRateBase)} norm`})`,
    retention: `creator output (${stat("avg_videos_per_creator").toFixed(2)} videos/creator vs its norm)`,
  };
  const summary =
    `Graded against the shop's own trailing ${windows.length - 1} windows, not industry numbers. ` +
    (strongest && weakest
      ? `Strongest: ${strongest.name} ${Math.round(strongest.score!)} — ${pillarPhrase[strongest.key]}. ` +
        `Weakest: ${weakest.name} ${Math.round(weakest.score!)} — ${pillarPhrase[weakest.key]}. `
      : "") +
    `Structurally the program reads ${conc.tone === "green" ? "deep" : conc.tone === "amber" ? "moderately concentrated" : "fragile"} ` +
    `(Concentration ${Math.round(conc.score ?? 0)}: top-10 creators hold ${fmtPct(roster.top10Share, 0)} of GMV, top SKU ${fmtPct(topSkuShare, 0)}). ` +
    `Trend ${trendArrow(overallTrend)} ${trendWord(overallTrend)}.`;

  // ⚡ Immediate fixes — 4 ranked, each citing a pulled number; priority = the
  // owning pillar's score (weakest first). One-video reactivation is cheap GMV on
  // any roster, so its priority is capped at 55.
  const fixCandidates: { pri: number; title: string; body: string }[] = [
    { pri: pillars.find((p) => p.key === "efficiency")!.score ?? 100,
      title: "Rebuild briefs from the top-converting videos",
      body: `GMV per video ran ${fmt$(gpvSeries[0] ?? 0)} → ${fmt$(gpvSeries[gpvSeries.length - 1] ?? 0)} across ${gpvSeries.length} windows${saleRateDegenerate ? "" : ` and sale-rate is ${fmtPct(saleRateCur)} vs a ${fmtPct(saleRateBase)} norm`}. ${stat("videos_posted").toLocaleString()} videos posted this window — reverse-engineer the top GMV earners into the next brief.` },
    { pri: pillars.find((p) => p.key === "activation")!.score ?? 100,
      title: "Keep the sample engine at pace",
      body: `Deliveries run at ${sampLevel}% of the trailing norm (${stat("samples_delivered").toLocaleString()} vs ~${Math.round(base("samples_delivered") ?? 0).toLocaleString()}), on ${stat("sample_requests").toLocaleString()} requests. Clear the approval queue weekly; ignore the flattering GMV-per-sample ratio — it rises when deliveries fall.` },
    { pri: pillars.find((p) => p.key === "acquisition")!.score ?? 100,
      title: "Refill the top of the creator funnel",
      body: `${stat("distinct_creators").toLocaleString()} active creators this window (vs ~${Math.round(base("distinct_creators") ?? 0).toLocaleString()} norm) with ${stat("first_time_posters").toLocaleString()} first-time posters. New-creator supply is the input every other pillar consumes — keep outreach volume ahead of the norm.` },
    { pri: Math.min(pillars.find((p) => p.key === "retention")!.score ?? 100, 55),
      title: "Re-activate one-video creators",
      body: `${oneVidStoppers.toLocaleString()} creators stopped after one post${zeroEarnPosters > 0 ? ` (${zeroEarnPosters.toLocaleString()} posted and earned $0)` : ""}. A second-video nudge with their proven product is the cheapest GMV available.` },
    { pri: conc.score ?? 100,
      title: "Protect the top row",
      body: `${whales.length} creators earning $10K+ carry ${fmtPct(whaleGmvShare, 0)} of structural GMV. Lock usage rights and retainers on them — and note ${fmtPct(gmvMax.paidGmvShare, 0)} of video GMV sits on GMV Max-boosted posts, so read individual GMV with the paid-attribution caveat.` },
  ];
  const fixes: Fix[] = fixCandidates.sort((a, b) => a.pri - b.pri).slice(0, 4).map(({ title, body }) => ({ title, body }));

  // Causal breakout — per pillar: cause (weakest scored metric), why (the
  // downstream mechanism: supply feeds activation feeds efficiency;
  // concentration = key-man risk), fix (the driver metric's lever play).
  const WHY: Record<string, string> = {
    acquisition: `New creators are the raw input every other pillar consumes. ${stat("first_time_posters").toLocaleString()} first-timers arrived this window (${fmtPct((100 * stat("first_time_posters")) / (stat("distinct_creators") || 1), 0)} of actives); they become next window's sample requests and videos. When supply stalls, Activation and Retention follow a window later.`,
    activation: `Samples are the bridge from signed-up creator to posted video: ${stat("samples_delivered").toLocaleString()} deliveries on ${stat("sample_requests").toLocaleString()} requests this window. A delivery stall today reads as a posting stall next window, so this pillar leads Efficiency.`,
    efficiency: `Economics decide whether volume becomes GMV. At ${fmt$(stat("avg_gmv_per_video"))} per video and ${fmt$(stat("gpm"))} GPM, each incremental video is worth real money; if these fall while posting volume rises, the briefs are diluting and volume is masking decay.`,
    retention: `Repeat posting compounds: ${stat("avg_videos_per_creator").toFixed(2)} videos/creator this window. A second video from an existing creator costs no sample and no outreach, and the ${oneVidStoppers.toLocaleString()} one-video stoppers are the ceiling on velocity.`,
    concentration: `Concentration is key-man risk. The top 10 creators hold ${fmtPct(roster.top10Share, 0)} of GMV (single biggest: ${fmtPct(top1Share, 0)}) and the top SKU ${fmtPct(topSkuShare, 0)}; losing one whale or one SKU listing moves total GMV by that share overnight.`,
  };
  const diagnosis: CausalRow[] = pillars.map((p) => {
    const scoredM = p.metrics.filter((x) => x.score != null).sort((a, b) => a.score! - b.score!);
    const driver = scoredM[0];
    const lp = driver ? cal.lever_plays[driver.label] : undefined;
    return {
      name: p.name,
      tone: p.tone,
      score: p.score,
      trend: p.trend,
      cause: driver ? `${driver.label}: ${driver.display} (${Math.round(driver.score!)} pts, the pillar's weakest input). ${driver.basis}.` : "No scored metric in v1.",
      why: WHY[p.key] ?? "",
      fix: lp ? `${lp.title} — ${lp.play}` : "Structural in v1; see optimization key.",
    };
  });

  const levers = computeLevers(pillars, cal.lever_plays);
  const leaks = computeLeaks(pillars);

  const kpis: HeadlineKpi[] = [
    { label: `Affiliate GMV (${windowDays}d)`, value: fmt$(stat("affiliate_gmv")), delta: statMom("affiliate_gmv") },
    { label: "Samples delivered", value: stat("samples_delivered").toLocaleString(), delta: statMom("samples_delivered") },
    { label: "First-time posters", value: stat("first_time_posters").toLocaleString(), delta: statMom("first_time_posters") },
    { label: "Fast-growing creators", value: roster.fastGrowers.toLocaleString(), note: `${roster.affGmv.length.toLocaleString()} active w/ GMV` },
  ];

  return {
    brand: client.brand,
    mode: "spec-b",
    window: cur,
    windowDays,
    generatedAt: cur.to,
    index,
    grade: grade.grade,
    tone: grade.tone,
    fragile: isFragile(pillars),
    hasRedPillar: hasRedPillar(pillars),
    overallTrend,
    trajectory,
    pillars,
    kpis,
    sps,
    concentration: { top3Share: roster.top3Share, top10Share: roster.top10Share, midTierDepth: roster.midTierDepth },
    topCreators: roster.topCreators,
    upAndComers: roster.upAndComers,
    gmvMax,
    summary,
    fixes,
    diagnosis,
    levers,
    leaks,
    disclosures: [
      "GMV per sample (derived ratio)",
      "true sample-to-post rate",
      "time-to-first-video",
      "cohort M2 retention",
      "sample ROI (needs COGS)",
      "commission efficiency (needs target rate)",
    ],
    tokens: resolveTokens(client),
  };
}

// --------------------------------------------------------------------------- //
// Spec A — structural fallback (no /shop/stats)
// --------------------------------------------------------------------------- //

async function runSpecA(
  cfg: ClientConfig,
  cal: Calibration,
  client: ClientConfigFile,
  windows: DateRange[],
  windowDays: number,
): Promise<ScoreModel> {
  const cur = windows[windows.length - 1]!;
  const FA = cal.fallback.anchors;
  const FW = cal.fallback.weights;

  const affs = await fetchAffiliates(cfg, cur);
  const roster = rosterShape(affs);
  const rosterTotal = affs.length || 1;

  const activeShare = (100 * roster.affGmv.length) / rosterTotal;
  const growthShare = (100 * roster.fastGrowers) / rosterTotal;
  // Efficiency = median GMV per 1k views across earning creators (canonical, $/1k-views
  // scale). Cruva-native med_gmv_revenue / avg_gmv_per_view are read defensively for
  // operators who recalibrate `efficiencyGpm`, but the default anchor is GPM-scale.
  const gpmVals = roster.affGmv.filter((a) => a.views > 0).map((a) => a.gmv / (a.views / 1000));
  const medGpm = median(gpmVals) ?? 0;

  const pActivation: Metric[] = [
    { label: "Roster earning GMV", display: `${fmtPct(activeShare)} of ${rosterTotal.toLocaleString()} creators`, basis: `${roster.affGmv.length.toLocaleString()} of ${rosterTotal.toLocaleString()} have GMV>0`, score: lerpScore(activeShare, FA.activationShare) },
  ];
  const pGrowth: Metric[] = [
    { label: "Fast-growing share", display: `${fmtPct(growthShare)} flagged is_fast_growing`, basis: `${roster.fastGrowers.toLocaleString()} of ${rosterTotal.toLocaleString()} creators`, score: lerpScore(growthShare, FA.growthShare) },
  ];
  const pEfficiency: Metric[] = [
    { label: "Median GMV per 1k views", display: `${fmt$(medGpm)}/1k`, basis: `median across ${gpmVals.length.toLocaleString()} creators with views`, score: lerpScore(medGpm, FA.efficiencyGpm) },
  ];
  const pConcentration: Metric[] = [
    { label: "Top-10 creator GMV share", display: fmtPct(roster.top10Share), basis: `top-3 = ${fmtPct(roster.top3Share)} · structural (lifetime GMV)`, score: lerpScore(roster.top10Share, FA.top10Share) },
    { label: "Mid-tier depth (outside top-10)", display: fmtPct(roster.midTierDepth), basis: "GMV not concentrated in whales", score: lerpScore(roster.midTierDepth, cal.anchors.midTier) },
  ];

  const pillars: Pillar[] = [
    { key: "activation", name: "Activation", weight: FW.activation, metrics: pActivation, trend: null, ...pillarScore(pActivation) },
    { key: "growth", name: "Growth", weight: FW.growth, metrics: pGrowth, trend: null, ...pillarScore(pGrowth) },
    { key: "efficiency", name: "Efficiency", weight: FW.efficiency, metrics: pEfficiency, trend: null, ...pillarScore(pEfficiency) },
    { key: "concentration", name: "Concentration", weight: FW.concentration, metrics: pConcentration, trend: null, ...pillarScore(pConcentration) },
  ];

  const index = compositeIndex(pillars);
  const bands = makeBands(cal.band_cutoffs);
  const grade = resolveGrade(index, pillars, bands, cal.floor_at_risk_max);

  const conc = pillars.find((p) => p.key === "concentration")!;
  const summary =
    `Structural fallback — /shop/stats returned no windowed totals for this shop, so this grade reads roster shape only. ` +
    `Top-10 creators hold ${fmtPct(roster.top10Share)} of GMV (Concentration ${Math.round(conc.score ?? 0)}); ` +
    `${fmtPct(activeShare)} of the ${rosterTotal.toLocaleString()}-creator roster earns GMV and ${roster.fastGrowers.toLocaleString()} are flagged fast-growing. ` +
    `No trend and no level-vs-history; Acquisition & Retention are not scored.`;

  const kpis: HeadlineKpi[] = [
    { label: "Roster size", value: rosterTotal.toLocaleString(), note: "creators pulled" },
    { label: "Earning GMV", value: roster.affGmv.length.toLocaleString(), note: fmtPct(activeShare) + " of roster" },
    { label: "Fast-growing", value: roster.fastGrowers.toLocaleString(), note: fmtPct(growthShare) + " of roster" },
    { label: "Top-10 GMV share", value: fmtPct(roster.top10Share, 0), note: `top-3 ${fmtPct(roster.top3Share, 0)}` },
  ];

  return {
    brand: client.brand,
    mode: "fallback",
    window: cur,
    windowDays,
    generatedAt: cur.to,
    index,
    grade: grade.grade,
    tone: grade.tone,
    fragile: isFragile(pillars),
    hasRedPillar: hasRedPillar(pillars),
    overallTrend: null,
    pillars,
    kpis,
    concentration: { top3Share: roster.top3Share, top10Share: roster.top10Share, midTierDepth: roster.midTierDepth },
    topCreators: roster.topCreators,
    upAndComers: roster.upAndComers,
    summary,
    levers: computeLevers(pillars, cal.lever_plays),
    leaks: computeLeaks(pillars),
    disclosures: [
      "Acquisition (needs windowed /shop/stats history)",
      "Retention (needs windowed /shop/stats history)",
      "all level-vs-history and trend metrics (no windowed baseline on this shop)",
    ],
    tokens: resolveTokens(client),
  };
}

/** Set once in main() so resolveTokens can find the client's brand-tokens.json
 *  next to its config. Empty string = pure house render. */
let configPathUsed = "";

/**
 * Inline one client mark as a data URI so the deliverable stays offline-safe.
 * The path is relative to the CLIENT CONFIG, not the cwd, so it travels with the
 * client folder. Missing or unreadable → "" → the report falls back to the brand
 * name set in the house display face.
 */
async function loadBrandAsset(rel: string | undefined): Promise<string> {
  if (!rel || !configPathUsed) return "";
  const path = join(dirname(configPathUsed), rel);
  if (!existsSync(path)) return "";
  const ext = (path.split(".").pop() ?? "png").toLowerCase();
  if (ext === "svg") {
    return "data:image/svg+xml;base64," + Buffer.from(await readFile(path, "utf8")).toString("base64");
  }
  return `data:image/${ext === "jpg" ? "jpeg" : ext};base64,${(await readFile(path)).toString("base64")}`;
}

function resolveTokens(client: ClientConfigFile): BrandTokens {
  // PRESENTATION CANON: a client kit recolors the ACCENT only. Neutrals are
  // house-locked, so brand_tokens can no longer repaint the chassis.
  const kit = configPathUsed ? loadBrandTokens(join(dirname(configPathUsed), "brand-tokens.json")) : null;
  const accent = (client.brand_tokens as { accent?: string } | undefined)?.accent ?? kit?.accent;
  return tokensFromSkin(resolveSkin(accent ? { ...(kit ?? {}), accent } : kit));
}


// --------------------------------------------------------------------------- //
// Main
// --------------------------------------------------------------------------- //

/**
 * Everything after the model exists: brand chrome from the config, the optional
 * fixture dump, the console summary, and the two files. Shared by the live path
 * and the fixture path so a golden render goes through the same code a client
 * report does — a render that skipped this would prove nothing about the real one.
 */
async function emit(model: ScoreModel, client: ClientConfigFile): Promise<void> {
  const headerLogo = await loadBrandAsset(client.brand_assets?.header_logo);
  if (headerLogo) {
    model.headerLogo = headerLogo;
    model.headerLogoHeight = client.brand_assets?.header_height ?? 38;
  }
  if (client.data_caveats?.length) model.dataCaveats = client.data_caveats;
  const dumpPath = arg("dump-fixture");
  if (dumpPath) {
    await Bun.write(dumpPath, JSON.stringify(model, null, 2) + "\n");
    console.error(`  captured fixture → ${dumpPath}`);
  }

  // ---- console summary ---- //
  console.log(`\n${model.brand} — ${model.mode === "spec-b" ? "Spec B (level+trend)" : "Spec A (structural fallback)"}`);
  console.log(`Grade: ${model.grade} · Index: ${model.index}/100${model.overallTrend != null ? ` · Trend ${trendArrow(model.overallTrend)} ${model.overallTrend.toFixed(1)}%/mo` : ""} · Fragile: ${model.fragile}`);
  if (model.trajectory) console.log(`Trajectory: ${model.trajectory.map((x) => `${x.label}=${x.index ?? "—"}`).join("  ")}`);
  if (model.gmvMax) console.log(`GMV Max guardrail: ${model.gmvMax.paidGmvShare.toFixed(0)}% of video GMV boosted (${model.gmvMax.activeCampaigns} campaigns)${model.gmvMax.top10Organic != null ? ` · top-10 organic-only: ${model.gmvMax.top10Organic.toFixed(1)}%` : ""}`);
  for (const p of model.pillars) {
    console.log(`  ${p.tone.padEnd(6)} ${p.name.padEnd(14)} ${p.score == null ? "N/A" : Math.round(p.score) + "/100"}  ${trendArrow(p.trend)}`);
  }
  if (model.levers?.length) {
    console.log(`Top levers: ${model.levers.slice(0, 3).map((l) => `+${l.gain.toFixed(1)} ${l.title}`).join(" · ")}`);
  }

  if (flag("no-write")) return;

  const outArg = arg("out");
  const base = outArg ? outArg.replace(/\.html$/, "") : `deliverables/affiliate-health-score-${model.generatedAt}`;
  const htmlPath = `${base}.html`;
  const mdPath = `${base}.md`;
  await Bun.write(htmlPath, renderHtml(model));
  await Bun.write(mdPath, renderMd(model));
  console.log(`\nWrote:\n  ${htmlPath}\n  ${mdPath}`);
}

export async function main(): Promise<void> {
  const { client, cal } = await resolveConfig();
  const windowDays = Number(arg("window")) || 30;
  const windows = buildWindows(new Date(), windowDays, cal.n_trailing);
  const cur = windows[windows.length - 1]!;

  // Fixture mode: render from a frozen ScoreModel — generatedAt and every pulled
  // figure are fields on that object, so nothing here needs the network.
  //
  // LOCAL PATCH (2026-09-04): this used to load the API key and probe /shop/stats
  // BEFORE checking for --fixture, so a golden render both required a key it never
  // used and made a live call whose result it then threw away. That made the
  // "deterministic" golden depend on a working network and a valid key — it passed
  // locally and failed on a fresh clone, which is the wrong way round for a check
  // whose whole job is catching drift. Fixture mode now short-circuits everything.
  // Backport candidate.
  const fixturePath = arg("fixture");
  if (fixturePath) {
    const model = JSON.parse(await readFile(fixturePath, "utf8")) as ScoreModel;
    await emit(model, client);
    return;
  }

  const apiKeyEnv = arg("api-key-env") ?? "CRUVA_API_KEY";
  const cfg: ClientConfig = { apiKey: loadApiKey(apiKeyEnv), shopId: client.cruva_shop_id };

  console.error(`Pulling ${client.brand} affiliate data — window ${cur.from}..${cur.to} (${windowDays}d)…`);

  // Mode detection: does the CURRENT window's /shop/stats carry a non-empty stat set?
  // NOTE: /shop/stats requires the `stats` array in the request body (fetchShopStats sends it);
  // without it the endpoint returns empty on every shop. With it, production AND demo shops
  // return data, so Spec B is the usual path. --force-fallback forces the structural view.
  const curStats = Bun.argv.includes("--force-fallback")
    ? ([] as StatRow[])
    : await fetchShopStats(cfg, cur, cal.stat_keys).catch((e) => {
        console.error(`/shop/stats failed (${e instanceof Error ? e.message : e}) — falling back to structural mode.`);
        return [] as StatRow[];
      });
  const specB = curStats.length > 0;

  const model = specB
    ? await runSpecB(cfg, cal, client, windows, curStats, windowDays)
    : await runSpecA(cfg, cal, client, windows, windowDays);
  await emit(model, client);
}

if (import.meta.main) {
  try {
    await main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
