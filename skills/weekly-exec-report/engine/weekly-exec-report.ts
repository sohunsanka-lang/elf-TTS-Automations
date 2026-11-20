#!/usr/bin/env bun
/**
 * /weekly-exec-report engine: the Monday exec report for one TikTok Shop client, on Cruva.
 * Produces the 10-message thread text and the facts.json that the deck is built from,
 * as files; never posts anything itself.
 *
 *   bun skills/weekly-exec-report/engine/weekly-exec-report.ts --client <slug> [--end YYYY-MM-DD]
 *   (or --config <path to weekly-exec-report.json>)
 *
 * Writes:
 *   data/weekly-exec-report/<W end>/facts.json         every number, with its basis
 *   deliverables/weekly-exec-report-<W end>/messages.md the 10 messages, human-readable
 *   deliverables/weekly-exec-report-<W end>/messages.json the same, one string per Slack post
 *
 * Two parts are written by the in-session agent, never invented here:
 *   data/weekly-exec-report/<W end>/trending.json   Cruva MCP marketplace pull (SKILL.md Step 3)
 *   data/weekly-exec-report/<W end>/insights.json   {hookClusters, takeaways}  (SKILL.md Step 5)
 * Until both exist, the messages carry a visible [[AGENT: …]] slot and the run
 * reports itself as a DRAFT. `--final` refuses to finish with any slot left.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadCruvaConfig, type CruvaConfig } from "./lib/cruva/client.ts";
import { configPathFromArgs, loadReportConfig, type ReportConfig } from "./config.ts";
import { buildTrending } from "./trending.ts";
import { usd, int, pct, signed, md, span, shortName, monthName, retentionRead, winningTraits, shownCohorts, cohortCell, type Trending, type Insights } from "./format.ts";
export { usd, int, pct, signed, md, span, shortName, monthName, retentionRead, type Trending, type Insights } from "./format.ts";
import { shopStats, shopSps, sampleFunnel, videosSnapshot, productsInWindow, shopDaily, lastDays, STAT_KEYS, type DailySeries, type StatKey, type StatRow } from "./lib/cruva/endpoints.ts";
import { loadVideoHistory, type HistVideo } from "./lib/cruva/video-history.ts";
import { firstPosts, windowRetention, monthlyCohorts, settledCohorts, mondayWeeks, activeIn, inWin, type Win, type WindowRetention, type CohortRow } from "./lib/cruva/retention.ts";
import { post } from "./lib/cruva/client.ts";
import { adTotalsByDay, fetchCampaigns, readCreativesCsv, spendLayers, type ShopAdTotals, type SpendLayers } from "./lib/cruva/gmvmax.ts";
import { comparePatterns, MIN_ANALYSED, type PatternBlock, type PatternInput } from "./lib/cruva/patterns.ts";
import { videoIdOf, canonicalUrl } from "./lib/media/tiktok.ts";
import { resolveBuckets, type Buckets, type Group, type MediaLedger, type Pick, type VideoRef } from "./lib/media/buckets.ts";
export type { VideoRef } from "./lib/media/buckets.ts";

const ROOT = resolve(import.meta.dir, "../../..");

/** Cruva's tone / integration / face fields as short card tags, in that order. */
export function analysisTags(tone: string | null, integration: string | null, face: boolean | null): string[] {
  const t: string[] = [];
  if (tone) t.push(tone.replace(/_/g, " ").toLowerCase());
  if (integration) t.push(integration.replace(/_/g, " ").toLowerCase());
  if (face != null) t.push(face ? "face on camera" : "faceless");
  return t;
}

/** One Cruva search_videos row (MCP) as the card's analysis: top hook, overview, top 2 selling points, tags. Null when Cruva has not analysed it. */
export function analysisFromRow(r: Record<string, any>): { hook?: string; overview?: string; points?: string[]; tags?: string[] } | null {
  if (!r || !r.analysis_time) return null;
  const arr = (x: unknown): any[] => (Array.isArray(x) ? x : typeof x === "string" && x.trim().startsWith("[") ? (() => { try { return JSON.parse(x); } catch { return []; } })() : []);
  const hook = arr(r.hooks).filter((h) => h?.hook).sort((a, b) => Number(b.score ?? 0) - Number(a.score ?? 0))[0]?.hook;
  const points = arr(r.top_selling_points).filter((p) => p?.selling_point).sort((a, b) => Number(b.score ?? 0) - Number(a.score ?? 0)).slice(0, 2).map((p) => String(p.selling_point));
  const face = r.face_visible === true || r.face_visible === "true" ? true : r.face_visible === false || r.face_visible === "false" ? false : null;
  const tags = analysisTags(r.tone ? String(r.tone) : null, r.product_integration_type ? String(r.product_integration_type) : null, face);
  const out = { ...(hook ? { hook: String(hook) } : {}), ...(r.content_overview ? { overview: String(r.content_overview) } : {}), ...(points.length ? { points } : {}), ...(tags.length ? { tags } : {}) };
  return Object.keys(out).length ? out : null;
}
const MAX_CHARS = 3500;

// ─── windows ──────────────────────────────────────────────────────────────── //

/** Yesterday in the client's timezone (config `timezone`), as YYYY-MM-DD. */
export function laYesterday(now = new Date(), timeZone = "America/Los_Angeles"): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
}
const shift = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const weekEnding = (end: string): Win => ({ from: shift(end, -6), to: end });

// ─── data ─────────────────────────────────────────────────────────────────── //

export interface Facts {
  generatedAt: string;
  shop: { name: string; cruvaShopId: string };
  W: Win;
  P: Win;
  L30: Win;
  statsW: Record<StatKey, StatRow>;
  statsP: Record<StatKey, StatRow>;
  sps: number | null;
  topCreatorsW: { handle: string; gmv: number; videos: number; earning: number }[];
  retentionW: WindowRetention;
  retentionP: WindowRetention;
  weeks: { week: Win; active: number; new: number; returning: number; affiliateGmv: number }[];
  cohorts: CohortRow[];
  settled: CohortRow[];
  historyFirstMonth: string;
  historyVideos: number;
  funnel: Awaited<ReturnType<typeof sampleFunnel>>;
  ads: { campaigns: number; creatives: number; adSpendStat: number; detail: AdsDetail | null };
  topCreativesL30: Creative[];
  topEfficientL30: Creative[];
  newInW: Creative[];
  crossCheck: { activeHandles: number; distinctCreatorsStat: number; newHandles: number; firstTimePostersStat: number };
  /** "What's working": Cruva content-analysis patterns, ad creatives vs organic affiliate videos. */
  working: { ads: PatternBlock | null; affiliates: PatternBlock };
  /**
   * Video-led slides. `videoBuckets` is written by gather (ranked candidates); the fields after it are
   * the picks, settled against media.json by applyMedia() and written back, so messages.md and the
   * deck always show the same videos. All absent in facts.json written before 2026-11-09.
   */
  videoBuckets?: Buckets;
  spotlights?: Spotlight[];
  creatorCards?: { handle: string; gmv: number; videos: number; earning: number; best: VideoRef | null }[];
  productsW?: { id: string; name: string; gmv: number; gmvP: number | null; affiliateShare: number | null; best: VideoRef | null }[];
  /** Creators who posted in L30, ranked by GMV from those posts and cut into levels. */
  /** The creatives slide: ad creatives by spend when the GMV Max export was supplied, else L30 videos by GMV. */
  creativePicks?: { kind: "ads" | "gmv"; video: VideoRef; meta: Group["meta"] }[];
  competitorPicks?: { video: VideoRef; meta: Group["meta"] }[];
  levels?: LevelRow[];
  media?: MediaSummary;
  /** Day-by-day shop stats for the 28 days ending END (W = the last 7). Absent in facts written before 2026-11-10. */
  daily?: DailyFacts;
  /** The top 5 products of W by GMV, each with its daily GMV over the same 28 days. Absent before 2026-11-10. */
  productBoard?: BoardProduct[];
}

export interface DailyFacts {
  dates: string[];
  /** Index of the first day of W in dates. */
  highlightFrom: number;
  series: DailySeries["series"];
  /** The last 7 daily values summed, against the W total from the same endpoint. */
  check: Array<{ key: StatKey; weekSum: number; weekStat: number; diffPct: number }>;
  /** GMV Max revenue per day (one /ads/campaigns call per day with spend); null on days not requested. Absent when the shop has no campaigns. */
  adRevenue?: Array<number | null>;
  /** Set when enabled campaigns exist but spend is exactly 0 on the last days of W after earlier spend: the feed may have stopped, so no week-over-week ad claim is made. */
  adsStale?: AdsStale | null;
  /** Set when the daily ad spend and the campaign total for W disagree by more than 2%: one Cruva feed lags. */
  adSpendGap?: { daily: number; campaigns: number } | null;
}
export interface AdsStale {
  /** Last day in the 28-day window with spend. */
  lastSpendDay: string;
  /** Days at the end of W with exactly 0 spend. */
  zeroDays: number;
  /** Campaigns whose status is ENABLE. */
  enabled: number;
}

/** Spend that stops dead while campaigns stay enabled reads like a stalled feed, not a pause. Needs 3+ trailing zero days in W. */
export function adsStaleOf(dates: string[], spend: Array<number | null>, highlightFrom: number, enabled: number): AdsStale | null {
  let z = 0;
  for (let i = spend.length - 1; i >= highlightFrom && (spend[i] ?? 0) === 0; i--) z++; // a missing row counts as zero: a stalled feed can drop rows instead of reporting 0
  let last = -1;
  for (let i = spend.length - 1; i >= 0; i--) if ((spend[i] ?? 0) > 0) { last = i; break; }
  return enabled > 0 && z >= 3 && last >= 0 ? { lastSpendDay: dates[last]!, zeroDays: z, enabled } : null;
}
export interface BoardProduct {
  id: string;
  name: string;
  price: number | null;
  gmv: number;
  gmvP: number | null;
  units: number;
  unitsP: number | null;
  /** Percent of the product's GMV from affiliates, 0-100. */
  affiliateShare: number | null;
  /** GMV Max spend and ROI on this product in W (ad-account currency; ROI is a ratio). Null when no GMV Max spend. */
  adSpend: number | null;
  adRoi: number | null;
  /** Daily GMV for the product, same dates as daily.dates. */
  daily: Array<number | null>;
}

/** Summable daily keys and their W totals must agree: the chart and the KPI tiles describe the same week. */
export const DAILY_KEYS = [
  "total_gmv", "affiliate_gmv", "videos_posted", "distinct_creators", "ad_spend",
  "total_units_sold", "video_views", "first_time_posters", "samples_shipped", "daily_active_affiliates",
] as const satisfies readonly StatKey[];
/** distinct_creators and daily_active_affiliates are per day: a creator posting on 3 days counts 3 times, so they never sum to the week. */
const SUMMABLE: StatKey[] = ["total_gmv", "affiliate_gmv", "videos_posted", "ad_spend", "total_units_sold", "video_views", "first_time_posters", "samples_shipped"];

/** Compare the last 7 daily values with the W totals. Throws when they disagree by more than 2% (the series would not describe the reported week). */
export function checkDaily(d: DailySeries, statsW: Record<StatKey, StatRow>): DailyFacts["check"] {
  const out: DailyFacts["check"] = [];
  for (const key of SUMMABLE) {
    const weekSum = lastDays(d.series[key], 7);
    const weekStat = statsW[key].total_count;
    const diffPct = weekStat ? (Math.abs(weekSum - weekStat) / Math.abs(weekStat)) * 100 : weekSum ? 100 : 0;
    out.push({ key, weekSum, weekStat, diffPct });
    if (diffPct > 2 && Math.abs(weekSum - weekStat) > 1) throw new Error(`daily ${key}: the last 7 days sum to ${weekSum.toFixed(2)} but the week total is ${weekStat.toFixed(2)} (${diffPct.toFixed(1)}% apart). The daily series does not describe the reported week.`);
  }
  return out;
}

export interface Spotlight extends VideoRef {
  /** Why this video was picked, e.g. "#1 new video this week". */
  tag: string;
}
export interface LevelRow {
  level: string;
  creators: number;
  gmv: number;
  gmvShare: number;
  medianVideos: number;
  /** Share of the level's creators who also posted in W, 0-100. */
  postedInW: number;
}
export interface MediaSummary {
  /** False when config video_media is false: nothing was checked and no frames exist. */
  checkedAvailability: boolean;
  /** Videos the download tool was asked about (media.json). */
  checked: number;
  /** "No download URL found": private, deleted or region-blocked. Left out of every video slide. */
  unavailable: number;
  /** The tool or the download failed; also left out, counted apart from unavailable. */
  errors: number;
  /** Videos a bucket still needs that were never checked. --final refuses while this is above 0. */
  unresolved: number;
  /** video id -> frame files relative to the data dir ([opening, mid-video]). */
  frames: Record<string, string[]>;
  /** Ids the tool said are unavailable, or that failed: dropped from every video list, text included. */
  excluded?: string[];
  /** Set when the run closed the media step at its call limit (media.ts close): slots left empty. */
  unfilled?: number;
}

interface CampaignLine {
  name: string;
  target: number | null;
  dailyCap: number | null;
  spend: number;
  orders: number;
  revenue: number;
  roi: number;
  costPerOrder: number | null;
  pacingPct: number | null;
}

interface AdCreative {
  /** absent in facts.json written before 2026-11-09 */
  id?: string;
  handle: string;
  spend: number;
  revenue: number;
  roi: number | null;
  orders: number;
  holdPct: number | null;
  status: string;
  product: string;
  hook: string | null;
  url: string;
}

interface AdsDetail {
  totalsW: ShopAdTotals;
  layersW: SpendLayers;
  listedOrdersW: number;
  listedOrdersP: number;
  lines: CampaignLine[];
  zeroSpend: number;
  /** null when the L30 creative export was not supplied */
  topBySpend: AdCreative[] | null;
  topByRoi: AdCreative[] | null;
  creativesL30Count: number | null;
  /** Every L30 creative with at least ROI_FLOOR spend, ranked by ROI (top 5), and how many cleared the floor. Absent in facts written before 2026-11-12. */
  roiRanked?: { rows: Array<{ id: string; handle: string; roi: number; spend: number; orders: number }>; qualify: number } | null;
}

interface Creative {
  /** absent in facts.json written before 2026-11-09 */
  id?: string;
  handle: string;
  gmv: number;
  views: number;
  units: number;
  posted: string;
  product: string;
  url: string;
  hook: string | null;
  overview: string | null;
}

async function adsCreativeCount(cfg: CruvaConfig) {
  const k = await post<any>(cfg, "/ads/creatives", { page: 1, page_size: 1 });
  return Number(k.data?.total_count ?? 0);
}

export async function gather(cfg: CruvaConfig, rc: ReportConfig, end: string, log = console.log, dataDir?: string): Promise<Facts> {
  const W = weekEnding(end);
  const P = weekEnding(shift(end, -7));
  const PP = weekEnding(shift(end, -14));
  const L30 = { from: shift(end, -29), to: end };

  log("stats W, P");
  const statsW = await shopStats(cfg, W, STAT_KEYS);
  const statsP = await shopStats(cfg, P, STAT_KEYS);
  const sps = await shopSps(cfg);
  const funnel = await sampleFunnel(cfg);
  log("GMV Max campaigns W, P");
  const campW = await fetchCampaigns(cfg, W);
  const campP = await fetchCampaigns(cfg, P);
  const creativeCount = await adsCreativeCount(cfg);

  log("video history");
  const hist = await loadVideoHistory(cfg, { through: end, log });
  const videos = hist.videos.filter((v) => v.posted && v.posted <= end);
  const first = firstPosts(videos);

  const l30 = videos.filter((v) => inWin(v.posted, L30));

  // Top creators: videos POSTED in W, grouped by handle, ranked on GMV to date.
  const byHandle = new Map<string, { gmv: number; videos: number; earning: number }>();
  for (const v of videos) {
    if (!inWin(v.posted, W)) continue;
    const r = byHandle.get(v.handle) ?? { gmv: 0, videos: 0, earning: 0 };
    r.gmv += v.gmv; r.videos++; if (v.gmv > 0) r.earning++;
    byHandle.set(v.handle, r);
  }
  const topCreatorsW = [...byHandle].map(([handle, r]) => ({ handle, ...r })).filter((r) => r.gmv > 0).sort((a, b) => b.gmv - a.gmv).slice(0, 10);

  const retentionW = windowRetention(videos, first, W, P);
  const retentionP = windowRetention(videos, first, P, PP);

  log("8-week trend");
  const weekWins = mondayWeeks(end, 8);
  const weeks: Facts["weeks"] = [];
  for (const wk of weekWins) {
    const s = await shopStats(cfg, wk, ["affiliate_gmv"]);
    const prevWk = weekEnding(shift(wk.from, -1));
    const r = windowRetention(videos, first, wk, prevWk);
    weeks.push({ week: wk, active: r.active, new: r.new, returning: r.returning, affiliateGmv: s.affiliate_gmv.total_count });
  }

  // Cohorts: the first month with data is left-censored and never a cohort.
  const firstFullMonth = (() => {
    const [y, m] = hist.firstMonth.split("-").map(Number) as [number, number];
    const t = y * 12 + m; // next month
    return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
  })();
  // A month with a handful of posts (2025-09 had 6) is not a real start; skip past it.
  const realStart = hist.months.find((m) => m.serverCount >= 500)?.month ?? firstFullMonth;
  const cohortStart = realStart >= firstFullMonth ? (() => {
    const [y, m] = realStart.split("-").map(Number) as [number, number];
    const t = y * 12 + m;
    return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
  })() : firstFullMonth;
  const cohorts = monthlyCohorts(videos, first, { firstFullMonth: cohortStart, currentMonth: end.slice(0, 7) });
  const settled = settledCohorts(cohorts, 3, 2);

  log("creatives (hooks from the video snapshot, names from products)");
  // Hooks only: every creative shown earned GMV in L30, so the L30 window covers them (3 pages, not 10).
  const snap = await videosSnapshot(cfg, { range: L30, cap: 2000 });
  const hooks = new Map(snap.map((s) => [String(s.video_id), s]));
  const products = await productsInWindow(cfg, { from: shift(end, -364), to: end });
  const names = new Map(products.map((p) => [String(p.product_id), p.product_name]));
  const toCreative = (v: HistVideo): Creative => {
    const s = hooks.get(v.id);
    const best = (s?.hooks ?? []).slice().sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
    return {
      id: v.id, handle: v.handle, gmv: v.gmv, views: v.views, units: v.units, posted: v.posted,
      product: shortName((v.product && names.get(v.product)) || "product not matched"),
      url: v.url, hook: best?.hook ?? null, overview: s?.content_overview ?? null,
    };
  };
  const topCreativesL30 = l30.filter((v) => v.gmv > 0).sort((a, b) => b.gmv - a.gmv).slice(0, 5).map(toCreative);
  const topIds = new Set(topCreativesL30.map((c) => c.url));
  const topEfficientL30 = l30
    .filter((v) => v.views >= 5000 && v.gmv > 0)
    .sort((a, b) => b.gmv / b.views - a.gmv / a.views)
    .map(toCreative)
    .filter((c) => !topIds.has(c.url))
    .slice(0, 2);
  // 8 kept so the lists still show 5 after applyMedia drops unavailable ones.
  const newInW = l30.filter((v) => inWin(v.posted, W) && v.gmv > 0).sort((a, b) => b.gmv - a.gmv).slice(0, 8).map(toCreative);

  // GMV Max. Totals (== /shop/stats ad_spend) come with the prior window in `prev`.
  // Listed campaign rows fall short of totals on this shop (p18); the gap is stated unlabelled.
  let detail: AdsDetail | null = null;
  let creativesL30: ReturnType<typeof readCreativesCsv> | null = null;
  if (campW.total_count > 0) {
    const lines: CampaignLine[] = campW.campaigns
      .filter((c) => c.ad_spend > 0)
      .sort((a, b) => b.ad_spend - a.ad_spend)
      .map((c) => ({
        name: c.campaign_name, target: c.roas_target || null, dailyCap: rc.budget_sentinel ? null : c.budget || null,
        spend: c.ad_spend, orders: c.orders, revenue: c.ad_revenue, roi: c.ad_roi,
        costPerOrder: c.orders ? c.ad_spend / c.orders : null,
        pacingPct: !rc.budget_sentinel && c.budget ? (c.ad_spend / 7 / c.budget) * 100 : null,
      }));
    const csvPath = dataDir ? resolve(dataDir, "gmvmax-creatives-L30.csv") : null;
    const cr = csvPath && existsSync(csvPath) ? readCreativesCsv(csvPath) : null;
    creativesL30 = cr;
    const toAd = (c: ReturnType<typeof readCreativesCsv>[number]): AdCreative => {
      const snapRow = hooks.get(c.video_id);
      const best = (snapRow?.hooks ?? []).slice().sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
      return {
        id: c.video_id, handle: c.handle, spend: c.ad_spend, revenue: c.gross_revenue, roi: c.roi, orders: c.orders,
        holdPct: c.view_rate_2s && c.view_rate_6s != null ? (c.view_rate_6s / c.view_rate_2s) * 100 : null,
        status: c.status, product: shortName((c.product_id && names.get(c.product_id)) || "product not matched"),
        hook: best?.hook ?? null, url: c.video_link ?? `https://www.tiktok.com/@${c.handle}/video/${c.video_id}`,
      };
    };
    const spent = cr ? cr.filter((c) => c.ad_spend > 0) : null;
    const bySpend = spent ? spent.slice().sort((a, b) => b.ad_spend - a.ad_spend).slice(0, 5) : null;
    const topIdsAd = new Set((bySpend ?? []).map((c) => c.video_id));
    const byRoi = spent ? spent.filter((c) => c.ad_spend >= 100 && c.roi != null && !topIdsAd.has(c.video_id)).sort((a, b) => (b.roi ?? 0) - (a.roi ?? 0)).slice(0, 2) : null;
    detail = {
      totalsW: campW.totals,
      layersW: spendLayers(campW),
      listedOrdersW: campW.campaigns.reduce((a, c) => a + c.orders, 0),
      listedOrdersP: campP.campaigns.reduce((a, c) => a + c.orders, 0),
      lines,
      zeroSpend: campW.campaigns.filter((c) => c.ad_spend <= 0).length,
      topBySpend: bySpend ? bySpend.map(toAd) : null,
      topByRoi: byRoi ? byRoi.map(toAd) : null,
      creativesL30Count: spent ? spent.length : null,
      roiRanked: csvPath ? roiRanking(dataDir!) : null,
    };
  }
  const ads = { campaigns: campW.total_count, creatives: creativeCount, adSpendStat: statsW.ad_spend.total_count, detail };

  // What's working: Cruva's content analysis joined to the two cohorts.
  const byId = new Map(videos.map((v) => [v.id, v]));
  const adsCohort: PatternInput[] | null = creativesL30
    ? creativesL30.filter((c) => c.ad_spend >= 100 && c.roi != null).map((c) => ({
        handle: c.handle, url: c.video_link ?? `https://www.tiktok.com/@${c.handle}/video/${c.video_id}`,
        metric: c.roi!, ...(byId.get(c.video_id)?.an ? { an: byId.get(c.video_id)!.an } : {}),
      }))
    : null;
  // All earning affiliate posts. GMV Max promotes nearly every video that sells (on 2026-09-24 only 53
  // earning L30 posts had no ad spend), so an organic-only cohort would be too thin to read.
  const affCohort: PatternInput[] = l30
    .filter((v) => v.gmv > 0)
    .map((v) => ({ handle: v.handle, url: v.url, metric: v.gmv, ...(v.an ? { an: v.an } : {}) }));
  const working = { ads: adsCohort ? comparePatterns(adsCohort) : null, affiliates: comparePatterns(affCohort) };

  // ─── video-led sections: ranked candidates only. Which of them are still available is settled by
  // the media step (media.ts + the Cruva download tool), then applyMedia() picks the top available. ─── //
  const ref = (v: HistVideo): VideoRef => {
    const c = toCreative(v);
    // the hook falls back to the video's own analysis when the separate hooks pull has none for it
    const anHook = (v.an?.hooks ?? []).slice().sort((a, b) => b.score - a.score)[0]?.hook ?? null;
    return { id: v.id, handle: v.handle, url: canonicalUrl(v.url), gmv: v.gmv, views: v.views, posted: v.posted, product: c.product, hook: c.hook ?? anHook, overview: c.overview, points: (v.an?.sellingPoints ?? []).slice().sort((a, b) => b.score - a.score).slice(0, 3).map((x) => x.point), tags: analysisTags(v.an?.tone ?? null, v.an?.integration ?? null, v.an?.faceVisible ?? null) };
  };
  const CANDIDATES = 8;
  const earningL30 = l30.filter((v) => v.gmv > 0).sort((a, b) => b.gmv - a.gmv);
  const single = (v: HistVideo): Group => ({ key: v.id, meta: {}, videos: [ref(v)] });
  const newW = earningL30.filter((v) => inWin(v.posted, W));

  log("products W, P");
  const prodW = await productsInWindow(cfg, W);
  const prodP = await productsInWindow(cfg, P);
  const pPrev = new Map(prodP.map((x) => [String(x.product_id), x]));

  const videoBuckets: Buckets = {
    newW: newW.slice(0, CANDIDATES).map(single),
    l30: earningL30.slice(0, CANDIDATES).map(single),
    // each creator's videos, best first (this week's posts ahead of older ones)
    creators: topCreatorsW.slice(0, CANDIDATES).map((c) => ({
      key: c.handle,
      meta: { handle: c.handle, gmv: c.gmv, videos: c.videos, earning: c.earning },
      videos: [...earningL30.filter((v) => v.handle === c.handle && inWin(v.posted, W)), ...earningL30.filter((v) => v.handle === c.handle && !inWin(v.posted, W))].slice(0, 4).map(ref),
    })).filter((g) => g.videos.length),
    products: prodW
      .filter((x) => x.total_gmv > 0)
      .sort((a, b) => b.total_gmv - a.total_gmv)
      .slice(0, 5)
      .map((x) => {
        const id = String(x.product_id);
        return {
          key: id,
          meta: { id, name: shortName(names.get(id) || String(x.product_name ?? "Product")), gmv: x.total_gmv, gmvP: pPrev.get(id)?.total_gmv ?? null, affiliateShare: x.total_gmv ? (x.affiliate_gmv / x.total_gmv) * 100 : null },
          videos: earningL30.filter((v) => v.product === id).slice(0, 4).map(ref),
        };
      })
      .filter((g) => g.videos.length),
  };
  if (detail?.topBySpend) {
    const byId = new Map(videos.map((v) => [v.id, v]));
    videoBuckets.ads = [...detail.topBySpend, ...(detail.topByRoi ?? [])].slice(0, CANDIDATES).flatMap((c) => {
      if (!c.id) return [];
      const h = byId.get(c.id);
      const v: VideoRef = h ? ref(h) : { id: c.id, handle: c.handle, url: canonicalUrl(c.url), gmv: 0, views: 0, posted: "", product: c.product, hook: c.hook, overview: null, points: [] };
      return [{ key: c.id, meta: { spend: c.spend, roi: c.roi, orders: c.orders }, videos: [v] }];
    });
  }
  const comp = dataDir ? competitorBucket(dataDir) : null;
  if (comp) videoBuckets.competitors = comp;

  const levels = creatorLevels(l30, W, rc.creator_levels ?? [10, 50]);

  log("daily series: shop, 28 days; top 5 products");
  const D28 = { from: shift(end, -27), to: end };
  const dRaw = await shopDaily(cfg, D28, DAILY_KEYS);
  const daily: DailyFacts = { dates: dRaw.dates, highlightFrom: dRaw.dates.indexOf(W.from), series: dRaw.series, check: checkDaily(dRaw, statsW) };
  if (campW.total_count > 0) {
    const sp = dRaw.series.ad_spend ?? [];
    log(`daily GMV Max revenue: ${sp.filter((v) => (v ?? 0) > 0).length} days with spend, one call each`);
    const byDay = await adTotalsByDay(cfg, dRaw.dates, (i) => !((sp[i] ?? 0) > 0));
    const wkSpend = byDay.slice(-7).reduce((a, x) => a + (x?.spend ?? 0), 0);
    // The two feeds can disagree when one lags (Nov 2-8: /shop/stats said $0, /ads/campaigns later $18.0K).
    // That is a data gap, not a reason to stop an unattended run: the campaign totals still lead the paid
    // slide, and the daily ad line is left off rather than drawn from partial days.
    if (Math.abs(wkSpend - campW.totals.ad_spend) > Math.max(1, campW.totals.ad_spend * 0.02)) {
      daily.adSpendGap = { daily: Math.round(wkSpend * 100) / 100, campaigns: Math.round(campW.totals.ad_spend * 100) / 100 };
      log(`  WARNING: daily GMV Max spend sums to ${wkSpend.toFixed(2)} in W but the campaign total is ${campW.totals.ad_spend.toFixed(2)} (one feed is lagging). The daily ad line is left off; campaign totals stand.`);
    } else daily.adRevenue = byDay.map((x, i) => (x ? x.revenue : sp[i] === 0 ? 0 : null));
    const enabled = campW.campaigns.filter((c) => c.operation_status === "ENABLE").length;
    daily.adsStale = adsStaleOf(dRaw.dates, sp, daily.highlightFrom, enabled);
    if (daily.adsStale) log(`  WARNING: no GMV Max spend reported after ${daily.adsStale.lastSpendDay} (${daily.adsStale.zeroDays} days at the end of W) with ${enabled} campaigns enabled. Ad week-over-week claims are suppressed; confirm in Seller Center.`);
  }
  const numOr = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const productBoard: BoardProduct[] = [];
  for (const x of prodW.filter((r) => r.total_gmv > 0).sort((a, b) => b.total_gmv - a.total_gmv).slice(0, 5)) {
    const id = String(x.product_id);
    const pd = await shopDaily(cfg, D28, ["total_gmv"], { productId: id });
    const prev = pPrev.get(id);
    const spend = numOr(x.gmv_max_ad_spend);
    productBoard.push({
      id, name: shortName(names.get(id) || String(x.product_name ?? "Product")), price: numOr(x.price),
      gmv: x.total_gmv, gmvP: prev?.total_gmv ?? null, units: x.units_sold, unitsP: prev?.units_sold ?? null,
      affiliateShare: x.total_gmv ? (x.affiliate_gmv / x.total_gmv) * 100 : null,
      adSpend: spend && spend > 0 ? spend : null, adRoi: spend && spend > 0 ? numOr(x.gmv_max_roi) : null,
      daily: pd.series.total_gmv ?? [],
    });
    const wk = lastDays(pd.series.total_gmv, 7);
    if (x.total_gmv && Math.abs(wk - x.total_gmv) / x.total_gmv > 0.05) log(`  note: product ${id}: daily GMV sums to ${wk.toFixed(0)} in W, the product list says ${x.total_gmv.toFixed(0)} (two Cruva sources; the board shows the list figure, the line shows the trend)`);
  }

  const activeHandles = activeIn(videos, W).size;
  return {
    generatedAt: new Date().toISOString(),
    shop: { name: rc.brand, cruvaShopId: cfg.shopId },
    W, P, L30, statsW, statsP, sps,
    topCreatorsW, retentionW, retentionP, weeks, cohorts, settled,
    historyFirstMonth: hist.firstMonth, historyVideos: videos.length,
    funnel, ads, topCreativesL30, topEfficientL30, newInW, working,
    videoBuckets, levels, daily, productBoard,
    crossCheck: {
      activeHandles,
      distinctCreatorsStat: statsW.distinct_creators.total_count,
      newHandles: retentionW.new,
      firstTimePostersStat: statsW.first_time_posters.total_count,
    },
  };
}

/** The competitor-video slots from the agent's competitor-videos.json (SKILL.md Step 3), or null when the file is absent. */
/** Spend floor for the ROI ranking: below it one or two orders swing ROI wildly. */
export const ROI_FLOOR = 50;
/** The whole L30 creative export ranked by ROI, spend at least ROI_FLOOR. null when the export is missing. */
export function roiRanking(dataDir: string): NonNullable<AdsDetail["roiRanked"]> | null {
  const p = resolve(dataDir, "gmvmax-creatives-L30.csv");
  if (!existsSync(p)) return null;
  const q = readCreativesCsv(p).filter((c) => c.ad_spend >= ROI_FLOOR && c.roi != null).sort((a, b) => (b.roi ?? 0) - (a.roi ?? 0));
  return { rows: q.slice(0, 5).map((c) => ({ id: c.video_id, handle: c.handle, roi: c.roi!, spend: c.ad_spend, orders: c.orders })), qualify: q.length };
}

export function competitorBucket(dataDir: string): Group[] | null {
  const compPath = resolve(dataDir, "competitor-videos.json");
  if (!existsSync(compPath)) return null;
  const comp = JSON.parse(readFileSync(compPath, "utf8")) as { brand?: string; handle?: string; gmv?: number; views?: number; hook?: string | null; product?: string; url?: string }[];
  return comp.flatMap((x) => {
    const id = x.url ? videoIdOf(x.url) : null;
    if (!id || !x.url) return [];
    return [{ key: id, meta: { brand: x.brand ?? null, views: x.views ?? null, gmv: x.gmv ?? null, product: x.product ?? null }, videos: [{ id, handle: (x.handle ?? "").replace(/^@/, ""), url: canonicalUrl(x.url), gmv: x.gmv ?? 0, views: x.views ?? 0, posted: "", product: x.product ?? "", hook: x.hook ?? null, overview: null, points: [] }] }];
  });
}

/**
 * Settle the video picks against media.json and write them onto the facts (returns a new object).
 * Run after gather and again after the media step (--render-only), so every later reader sees the
 * same videos. Spotlight 1 is the first available new video with a Cruva hook (the cards explain
 * why a video works, which needs Cruva's analysis), else the first available; spotlight 2 is the
 * first available L30 video that is not spotlight 1.
 */
export function applyMedia(f: Facts, ledger: MediaLedger, checkAvailability: boolean, closed = false): Facts {
  if (!f.videoBuckets) return f;
  const r = resolveBuckets(f.videoBuckets, ledger, checkAvailability);
  const p = r.picks;
  const spotlights: Spotlight[] = [];
  const s1 = p.newW.find((x) => x.video.hook) ?? p.newW[0];
  if (s1) spotlights.push({ tag: `#${s1.rank} new video this week`, ...s1.video });
  const s2 = p.l30.find((x) => x.video.id !== s1?.video.id);
  if (s2) spotlights.push({ tag: `#${s2.rank} video, last 30 days`, ...s2.video });
  const num = (v: unknown) => (typeof v === "number" ? v : 0);
  const numOrNull = (v: unknown) => (typeof v === "number" ? v : null);
  const creatorCards = p.creators.map((x: Pick) => ({ handle: String(x.group.meta.handle ?? x.video.handle), gmv: num(x.group.meta.gmv), videos: num(x.group.meta.videos), earning: num(x.group.meta.earning), best: x.video }));
  const productsW = p.products.map((x: Pick) => ({ id: String(x.group.meta.id), name: String(x.group.meta.name), gmv: num(x.group.meta.gmv), gmvP: numOrNull(x.group.meta.gmvP), affiliateShare: numOrNull(x.group.meta.affiliateShare), best: x.video }));
  const creativePicks = p.ads.length
    ? p.ads.map((x) => ({ kind: "ads" as const, video: x.video, meta: x.group.meta }))
    : p.l30.map((x) => ({ kind: "gmv" as const, video: x.video, meta: x.group.meta }));
  const competitorPicks = p.competitors.map((x) => ({ video: x.video, meta: x.group.meta }));
  const vals = Object.values(ledger);
  const frames: Record<string, string[]> = {};
  for (const [id, e] of Object.entries(ledger)) if (e.status === "available" && e.frames.length) frames[id] = e.frames;
  const media: MediaSummary = {
    checkedAvailability: checkAvailability,
    checked: vals.length,
    unavailable: vals.filter((e) => e.status === "unavailable").length,
    errors: vals.filter((e) => e.status === "error").length,
    // closed: the step stopped at its call limit; still-unchecked slots stay empty instead of blocking --final
    unresolved: closed ? 0 : r.unresolved,
    ...(closed && r.unresolved ? { unfilled: r.unresolved } : {}),
    frames,
    excluded: Object.entries(ledger).filter(([, e]) => e.status !== "available").map(([id]) => id),
  };
  return { ...f, spotlights, creatorCards, productsW, creativePicks, competitorPicks, media };
}

/** Creators who posted in L30, ranked by GMV from those posts, cut at the `cuts` ranks ([10, 50] = top 10, 11-50, the rest). */
export function creatorLevels(l30: { handle: string; gmv: number; posted: string }[], W: Win, cuts: [number, number]): LevelRow[] {
  const by = new Map<string, { gmv: number; videos: number; inW: boolean }>();
  for (const v of l30) {
    const r = by.get(v.handle) ?? { gmv: 0, videos: 0, inW: false };
    r.gmv += v.gmv; r.videos++; if (inWin(v.posted, W)) r.inW = true;
    by.set(v.handle, r);
  }
  const ranked = [...by.values()].sort((a, b) => b.gmv - a.gmv);
  const total = ranked.reduce((a, r) => a + r.gmv, 0);
  const earners = ranked.filter((r) => r.gmv > 0);
  const zero = ranked.filter((r) => r.gmv <= 0);
  const [a, b] = cuts;
  const groups: [string, typeof ranked][] = [
    [`Top ${a}`, earners.slice(0, a)],
    [`Ranks ${a + 1} to ${b}`, earners.slice(a, b)],
    ["Other earners", earners.slice(b)],
    ["Posted, no sales yet", zero],
  ];
  const median = (xs: number[]) => { const s = xs.slice().sort((x, y) => x - y); const m = s.length >> 1; return s.length ? (s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2) : 0; };
  return groups.filter(([, g]) => g.length).map(([level, g]) => {
    const gmv = g.reduce((x, r) => x + r.gmv, 0);
    return { level, creators: g.length, gmv, gmvShare: total ? (gmv / total) * 100 : 0, medianVideos: median(g.map((r) => r.videos)), postedInW: (g.filter((r) => r.inW).length / g.length) * 100 };
  });
}

// ─── render ───────────────────────────────────────────────────────────────── //

const line = (label: string, w: StatRow, p: StatRow, fmt: (n: number) => string) =>
  `- ${label}: ${fmt(w.total_count)} vs ${fmt(p.total_count)} (P), ${signed(w.percent_change)} WoW`;

const slot = (what: string) => `[[AGENT: ${what}]]`;

export function render(f: Facts, trending: Trending | null, ins: Insights | null, rc: ReportConfig): string[] {
  const s = f.statsW, p = f.statsP;
  const m: string[] = [];
  const per = (a: number, b: number) => (b ? a / b : null);

  // 1. Root
  const gmvPerVidW = per(s.affiliate_gmv.total_count, s.affiliate_videos_posted.total_count);
  const gmvPerVidP = per(p.affiliate_gmv.total_count, p.affiliate_videos_posted.total_count);
  const revPerCreatorW = per(s.affiliate_gmv.total_count, s.distinct_creators.total_count);
  const revPerCreatorP = per(p.affiliate_gmv.total_count, p.distinct_creators.total_count);
  const saleRateW = per(s.videos_with_sales.total_count, s.affiliate_videos_posted.total_count);
  const saleRateP = per(p.videos_with_sales.total_count, p.affiliate_videos_posted.total_count);
  m.push([
    `*${rc.brand_short} TikTok Shop weekly report, week of ${span(f.W)}, ${f.W.to.slice(0, 4)} (W), vs ${span(f.P)} (P)*`,
    ...(rc.recipient ? [`For ${rc.recipient}`] : []),
    ``,
    `:bar_chart: Program Performance (W)`,
    line("Shop GMV", s.total_gmv, p.total_gmv, (n) => usd(n)),
    line("Units sold", s.total_units_sold, p.total_units_sold, int) + ". Cruva reports units, not orders.",
    line("Live GMV", s.live_gmv, p.live_gmv, (n) => usd(n)),
    line("Affiliate GMV", s.affiliate_gmv, p.affiliate_gmv, (n) => usd(n)),
    `- Affiliate GMV per affiliate video posted: ${usd(gmvPerVidW, true)} vs ${usd(gmvPerVidP, true)} (P)`,
    line("Affiliate commission", s.commission, p.commission, (n) => usd(n)),
    line("Video views", s.video_views, p.video_views, int),
    line("GMV per 1k views", s.gpm, p.gpm, (n) => usd(n, true)),
    `- Videos with a sale: ${int(s.videos_with_sales.total_count)} of ${int(s.affiliate_videos_posted.total_count)} affiliate videos posted, ${pct(saleRateW == null ? null : saleRateW * 100)} vs ${pct(saleRateP == null ? null : saleRateP * 100)} (P)`,
    line("Active creators (posted in W)", s.distinct_creators, p.distinct_creators, int),
    line("First-time posters", s.first_time_posters, p.first_time_posters, int),
    `- Affiliate GMV per active creator: ${usd(revPerCreatorW, true)} vs ${usd(revPerCreatorP, true)} (P)`,
    line("Sample requests", s.sample_requests, p.sample_requests, int),
    line("Samples approved", s.samples_approved, p.samples_approved, int),
    line("Samples shipped", s.samples_shipped, p.samples_shipped, int),
    line("Samples delivered", s.samples_delivered, p.samples_delivered, int),
    s.dms_sent.total_count || p.dms_sent.total_count
      ? line("DMs sent through Cruva", s.dms_sent, p.dms_sent, int)
      : `- DMs sent through Cruva: none recorded in W or P. Outreach sent from other tools is not counted here.`,
    ``,
    `Note: affiliate GMV and commission count sales that happened in W. Creator and video counts count posts made in W.`,
  ].join("\n"));

  // 2. Top creators
  m.push([
    `:trophy: Top creators by GMV (videos posted in W, GMV to date)`,
    ...(f.topCreatorsW.length
      ? f.topCreatorsW.map((c, i) => `${i + 1}. ${c.handle}, ${usd(c.gmv, true)}, ${c.videos} video${c.videos === 1 ? "" : "s"} posted (${c.earning} earning)`)
      : [`No video posted in W has earned GMV yet.`]),
    ``,
    `These videos are at most a week old, so their GMV is still accruing. No WoW delta per creator: P's videos have had twice as long to earn.`,
  ].join("\n"));

  // 3. Shop health
  m.push([
    `:stethoscope: Shop Health`,
    `- Shop performance score: ${f.sps == null ? "unavailable" : `${f.sps.toFixed(1)}/5`}. Cruva's score endpoint returns the score only, no tier, percentile or pillar sub-scores.`,
    f.sps != null && f.sps < 3.5 ? `- Below 3.5: TikTok restricts the shop from messaging creators at this level.` : `- Above the 3.5 floor below which TikTok restricts creator messaging.`,
  ].join("\n"));

  // 4. Retention — the upgraded section
  const rw = f.retentionW, rp = f.retentionP;
  const t0 = f.weeks[0], tn = f.weeks[f.weeks.length - 1];
  const peak = f.weeks.reduce((a, b) => (b.active > a.active ? b : a), f.weeks[0]!);
  const settled = f.settled;
  const improving = retentionRead(shownCohorts(f).slice(-3)); // the same rows the deck shows
  const shown = shownCohorts(f);
  const filling = shown.length - settled.length;
  const overdue = f.funnel.by_status.find((b) => /overdue/i.test(b.status));
  const pending = f.funnel.by_status.find((b) => /content pending/i.test(b.status));
  m.push([
    `Retention (Section B)`,
    ``,
    `:busts_in_silhouette: Creator retention, W (${span(f.W)}) vs P (${span(f.P)}), by named creator`,
    `- Active creators (posted): ${int(rw.active)} vs ${int(rp.active)} (P)`,
    `- New (first post ever): ${int(rw.new)} vs ${int(rp.new)} (P)`,
    `- Returning: ${int(rw.returning)} vs ${int(rp.returning)} (P)`,
    `- Retained from the week before: ${int(rw.retained)} vs ${int(rp.retained)} (P)`,
    `- Reactivated (back after a week or more off): ${int(rw.reactivated)} vs ${int(rp.reactivated)} (P)`,
    `- Churned (posted the week before, not this week): ${int(rw.churned)} vs ${int(rp.churned)} (P)`,
    `- Week-over-week retention: ${pct(rw.retentionPct)} vs ${pct(rp.retentionPct)} (P)`,
    ``,
    `:chart_with_upwards_trend: 8-week trend (Monday-start weeks, oldest first)`,
    ...f.weeks.map((w) => `${w.week.from.slice(5).replace("-", "/")}: ${int(w.active)} active, ${int(w.new)} new, ${int(w.returning)} returning, affiliate GMV ${usd(w.affiliateGmv)}`),
    t0 && tn
      ? `Active creators went from ${int(t0.active)} to ${int(tn.active)} over 8 weeks, ${signed(t0.active ? ((tn.active - t0.active) / t0.active) * 100 : null)}; peak was the week of ${peak!.week.from.slice(5).replace("-", "/")} at ${int(peak!.active)}.`
      : ``,
    ``,
    `:repeat: Monthly cohorts by first post month, last ${settled.length} settled${filling > 0 ? ` plus ${filling} still filling in ("so far" = that month is not over)` : ""} (posted again / earned again)`,
    ...(shown.length
      ? shown.map((c) => `- ${monthName(c.cohort)} cohort (${int(c.size)} creators): +1mo ${cohortCell(c, "posted", 1)} posted / ${cohortCell(c, "earned", 1)} earned, +2mo ${cohortCell(c, "posted", 2)} posted / ${cohortCell(c, "earned", 2)} earned`)
      : [`- No settled cohorts yet.`]),
    `Retention is ${improving}. "Earned" means a video posted that month has made at least one sale to date.`,
    ``,
    `:package: Sample pipeline (all time)`,
    `- Biggest drop-off: ${f.funnel.biggest_bottleneck ? `${f.funnel.biggest_bottleneck.label}, ${pct(f.funnel.biggest_bottleneck.conversion_pct)} convert, ${int(f.funnel.biggest_bottleneck.dropped)} dropped` : "unavailable"}`,
    overdue ? `- Overdue (sample delivered, no post): ${int(overdue.count)}, average ${Math.round(overdue.avg_age_days ?? 0)} days old` : ``,
    pending ? `- Content pending: ${int(pending.count)}, average ${Math.round(pending.avg_age_days ?? 0)} days old` : ``,
  ].filter((x, i, a) => !(x === "" && a[i - 1] === "")).join("\n"));

  // 5. Ads
  const d = f.ads.detail;
  const roas = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "unavailable" : `${x.toFixed(2)}x`);
  const delta = (a: number, b: number) => signed(b ? ((a - b) / b) * 100 : null);
  if (!d) {
    m.push([
      `Ads / GMV Max (Section C)`,
      ``,
      `:moneybag: GMV Max: Cruva returned no campaigns for this shop in W, so there is no ads section this week.`,
    ].join("\n"));
  } else {
    const t = d.totalsW;
    const pace = (x: number | null) => (x == null ? "" : x >= 90 ? ", at its daily cap" : x < 25 ? ", well under its daily cap" : "");
    m.push([
      `Ads / GMV Max (Section C)`,
      ``,
      ...(f.daily?.adsStale ? [
        `:warning: DATA GAP: Cruva reports no GMV Max spend after ${md(f.daily.adsStale.lastSpendDay)} (${f.daily.adsStale.zeroDays} days at the end of W) while ${f.daily.adsStale.enabled} campaigns are enabled. This reads like a stalled ad feed, not a pause. Do NOT state that spend fell, that ROAS rose, or any pacing, cap or ROAS-attainment figure for W. Say only: "No GMV Max spend reported after ${md(f.daily.adsStale.lastSpendDay)}; ${f.daily.adsStale.enabled} campaigns enabled."`,
        ``,
      ] : []),
      `:moneybag: Ads overview, W vs P (Cruva shop totals)`,
      `- Spend: ${usd(t.ad_spend)} vs ${usd(t.prev.ad_spend)} (P), ${delta(t.ad_spend, t.prev.ad_spend)} WoW`,
      `- Ad revenue: ${usd(t.ad_revenue)} vs ${usd(t.prev.ad_revenue)} (P), ${delta(t.ad_revenue, t.prev.ad_revenue)} WoW`,
      `- ROAS: ${roas(t.ad_roi)} vs ${roas(t.prev.ad_roi)} (P)`,
      `- Orders, listed campaigns only: ${int(d.listedOrdersW)} vs ${int(d.listedOrdersP)} (P)`,
      ``,
      `:clipboard: Campaigns with spend in W`,
      ...d.lines.map((c, i) =>
        `${i + 1}. ${c.name} (target ${roas(c.target)}, ${usd(c.dailyCap)}/day cap): spend ${usd(c.spend)}, ${int(c.orders)} orders, revenue ${usd(c.revenue)}, ROI ${roas(c.roi)}` +
        `${c.target ? ` (attainment ${Math.round((c.roi / c.target) * 100)}%)` : ""}, cost/order ${usd(c.costPerOrder, true)}, ${c.spend ? ((c.orders / c.spend) * 1000).toFixed(1) : "0"} orders/$1k. ` +
        `Pacing ${pct(c.pacingPct)} of daily cap${pace(c.pacingPct)}.`),
      ``,
      `Listed campaigns account for ${usd(d.layersW.listedCampaigns)} of ${usd(d.layersW.totals)} total spend. ${usd(d.layersW.unlisted)} is not attributed to any listed campaign in Cruva.`,
      `${d.zeroSpend} campaign${d.zeroSpend === 1 ? "" : "s"} had no spend in W and ${d.zeroSpend === 1 ? "is" : "are"} not listed.`,
    ].join("\n"));
  }

  // A video the download tool could not return is left out of every list, text included.
  const excluded = new Set(f.media?.excluded ?? []);
  const kept = <T extends { id?: string; url: string }>(xs: T[]): T[] => xs.filter((x) => !excluded.has(x.id ?? videoIdOf(x.url) ?? ""));
  const dropNote = (before: number, after: number) => before > after ? [`(${before - after} left out: private, deleted or region-blocked.)`] : [];

  // 6. Top creatives, part 1
  const cLine = (c: Creative, i: number) =>
    `${i + 1}. @${c.handle}, ${usd(c.gmv, true)} GMV to date, ${int(c.views)} views, ${int(c.units)} units, posted ${md(c.posted)}, ${c.product}.${c.hook ? ` Hook: "${c.hook}"` : " No Cruva hook analysis yet."} ${c.url}`;
  const adLine = (c: AdCreative, i: number) =>
    `${i + 1}. @${c.handle}, ${usd(c.spend)} spend, ROI ${roas(c.roi)}, ${int(c.orders)} orders, hold ${pct(c.holdPct)} (6s/2s view rate), ${c.product}.${c.hook ? ` Hook: "${c.hook}"` : ""} ${c.url}`;
  if (d?.topBySpend) {
    m.push([
      `Top Creatives (Section D, part 1 of 2)`,
      ``,
      `:clapper: GMV Max creatives, ad metrics summed over the last 30 days (${span(f.L30)}). ${int(d.creativesL30Count)} creatives spent in that window.`,
      ``,
      `Top 5 by ad spend:`,
      ...kept(d.topBySpend).map(adLine),
      ...dropNote(d.topBySpend.length, kept(d.topBySpend).length),
      ``,
      `Top 2 by ROI (at least $100 spend, not already above):`,
      ...(d.topByRoi?.length ? kept(d.topByRoi).map(adLine) : [`- None cleared the spend floor.`]),
      ...dropNote(d.topByRoi?.length ?? 0, kept(d.topByRoi ?? []).length),
      ...(f.creativePicks?.length ? [``, `The creatives slide shows: ${f.creativePicks.map((c) => `@${c.video.handle}`).join(", ")} (checked available, in this order).`] : []),
      ``,
      ins?.hookClusters ?? slot(f.creativePicks?.length
        ? `hook clusters across the ${f.creativePicks.length} creatives the slide shows (named above), from their hooks above only; say how many have no hook analysis yet. Client-facing: never name a tool or vendor`
        : "hook clusters and recurring selling points across these 7 creatives, from the hooks shown above only; say how many have no Cruva hook"),
    ].join("\n"));
  } else {
    m.push([
      `Top Creatives (Section D, part 1 of 2)`,
      ``,
      `:clapper: Ranked on GMV to date of videos posted in the last 30 days (${span(f.L30)}). The GMV Max creative export was not supplied this run, so this ranks organic and ad-driven sales together.`,
      ``,
      `Top 5 by GMV:`,
      ...f.topCreativesL30.map(cLine),
      ``,
      `Top 2 by GMV per view (at least 5,000 views, not already above):`,
      ...(f.topEfficientL30.length ? f.topEfficientL30.map((c, i) => cLine(c, i) + ` (${usd((c.gmv / c.views) * 1000, true)} per 1k views)`) : [`- None cleared the view floor.`]),
      ``,
      ins?.hookClusters ?? slot("hook clusters and recurring selling points across these 7 videos, from the hooks and overviews above only"),
    ].join("\n"));
  }

  // 7. New this week + trending
  const tr: string[] = [];
  if (trending) {
    const own = trending.products.filter((x) => x.isOwn);
    const comp = trending.products.filter((x) => !x.isOwn);
    tr.push(
      `:mag: Trending, Cruva marketplace, query "${trending.query}", ${span(trending.window)} (the returned sample, not the whole market)`,
      `- Returned products: ${trending.products.length}, ${rc.brand} ${own.length}, competitors ${comp.length}`,
      `- GMV in the sample: ${rc.brand} ${usd(own.reduce((a, b) => a + b.gmv, 0))} vs competitors ${usd(comp.reduce((a, b) => a + b.gmv, 0))}`,
      `Top competitor products:`,
      ...comp.slice(0, 4).map((x) => `- ${x.brand}: ${shortName(x.name)}, ${usd(x.gmv)}${x.units != null ? `, ${int(x.units)} units` : ""}`),
      `${rc.brand} SKUs in the sample:`,
      ...(own.length ? own.slice(0, 4).map((x) => `- ${shortName(x.name)}, ${usd(x.gmv)}`) : [`- None returned.`]),
    );
    if (trending.competitorVideos?.length) {
      tr.push(`Top competitor videos posted in the window:`, ...trending.competitorVideos.slice(0, 4).map((v) => `- ${v.brand}, @${v.handle}${v.gmv != null ? `, ${usd(v.gmv, true)}` : ""}${v.views != null ? `, ${int(v.views)} views` : ""}.${v.hook ? ` Hook: "${v.hook}"` : " Not yet analysed by Cruva, no hook available."} ${v.url}`));
    }
    if (trending.note) tr.push(trending.note);
  } else {
    tr.push(slot("Trending: run SKILL.md Step 3 and save trending.json; if the marketplace tools fail, write the line 'Trending: marketplace data unavailable this run'"));
  }
  m.push([
    `Top Creatives (Section D, part 2 of 2) and Trending (Section E)`,
    ``,
    `:new: Top videos posted in W, by GMV to date`,
    ...(f.newInW.length ? kept(f.newInW).slice(0, 5).map(cLine) : [`- No video posted in W has a sale yet.`]),
    ...dropNote(f.newInW.slice(0, 5).length, kept(f.newInW.slice(0, 5)).length),
    ``,
    ...tr,
  ].join("\n"));

  // 8. What's working — Cruva content-analysis patterns
  // Exec framing: the three winning traits (winningTraits in format.ts), stated as a share of top
  // performers, never as a comparison with the rest.
  const patternLines = (b: PatternBlock): string[] => {
    if (!b.enough) return [`- Only ${b.analysed} of ${b.total} have Cruva content analysis, too few to read a pattern (needs ${MIN_ANALYSED}).`];
    const traits = winningTraits(b).map((t) =>
      t.kind === "attr" ? `- ${t.label}: ${t.value}, in ${pct(t.win! * 100)} of top performers`
      : t.kind === "flag" ? `- ${t.label}: ${pct(t.win! * 100)} of top performers`
      : `- Product on screen for ${t.sec}s at the median`);
    const out = traits.length ? traits : [`- No style trait sets the top performers apart this period. Their hooks and selling points are below.`];
    if (b.hooks.length) out.push(`Hooks that are working (Cruva's score out of 10):`, ...b.hooks.map((h, i) => `${i + 1}. "${h.hook}" @${h.handle}, ${h.score}/10 ${h.url}`));
    if (b.points.length) out.push(`Selling points that are working:`, ...b.points.map((p, i) => `${i + 1}. ${p.point} (@${p.handle}, ${p.score}/10)`));
    return out;
  };
  const wk = f.working;
  const note = `Top performers are the top half of the videos Cruva has analysed in each group. Three traits are listed per group: first those top performers show more often than the other analysed videos, then the ones most common among top performers.`;
  m.push([
    `What's Working (Section F, part 1 of 2): ad creatives, from Cruva's content analysis`,
    ``,
    wk.ads
      ? `:moneybag: What the best-returning ad creatives share, last 30 days (top half by ROI of ${wk.ads.analysed} analysed creatives with $100+ spend, of ${wk.ads.total})`
      : `:moneybag: Ad creatives: the GMV Max creative export was not supplied this run, so there is no ad-creative comparison.`,
    ...(wk.ads ? patternLines(wk.ads) : []),
    ...(wk.ads?.enough ? [ins?.workingAds ?? slot("workingAds: two sentences under 220 characters on what is working in ad creatives and what to brief next, from the lines above only")] : []),
    ``,
    note,
  ].join("\n"));
  m.push([
    `What's Working (Section F, part 2 of 2): affiliate videos, from Cruva's content analysis`,
    ``,
    `:sparkles: What the top-earning affiliate videos share, posted in the last 30 days (top half by GMV of ${wk.affiliates.analysed} analysed earning videos, of ${wk.affiliates.total}). GMV Max also promotes many of these.`,
    ...patternLines(wk.affiliates),
    ...(wk.affiliates.enough ? [ins?.workingAffiliates ?? slot("workingAffiliates: two sentences under 220 characters on what is working in affiliate videos and what to brief creators on, from the lines above only")] : []),
    ``,
    note,
  ].join("\n"));

  // 8b. Video deep dives (deck spotlights, products, creator levels). Only public videos appear here.
  if (f.spotlights?.length || f.productsW?.length || f.productBoard?.length || f.levels?.length) {
    const vref = (v: VideoRef) => `@${v.handle}, ${usd(v.gmv)} GMV to date, ${int(v.views)} views, posted ${v.posted}, product ${v.product}. ${v.url}`;
    const sp = (f.spotlights ?? []).flatMap((v, i) => [
      `Spotlight ${i + 1} (${v.tag}): ${vref(v)}`,
      `- Hook: ${v.hook ? `"${v.hook}"` : "none returned by Cruva"}`,
      `- Overview: ${v.overview ?? "none returned by Cruva"}`,
      `- Selling points: ${v.points.length ? v.points.map((x) => `"${x}"`).join("; ") : "none returned by Cruva"}`,
      ins?.spotlights?.[i]?.why?.length === 2
        ? ins.spotlights[i]!.why.map((w) => `- Why it works: ${w.title}. ${w.body}`).join("\n")
        : slot(`spotlights[${i}].why: two {title, body} cards on why this video works, from its hook, overview and selling points above only`),
      ``,
    ]);
    const bestOf = new Map((f.productsW ?? []).map((x) => [x.id, x.best]));
    const ch = (a: number, b: number | null) => (b ? signed(((a - b) / b) * 100) : "n/a");
    // the board (top 5 by GMV, every product, with units, ads and the daily trend) when present; else the video-led product list
    const pr = f.productBoard?.length
      ? f.productBoard.map((x) => {
          const b = bestOf.get(x.id);
          const prior3 = x.daily.slice(0, -7).filter((v): v is number => v != null);
          const avgPrior = prior3.length ? prior3.reduce((a, v) => a + v, 0) / prior3.length : null;
          const avgW = x.daily.slice(-7).reduce<number>((a, v) => a + (v ?? 0), 0) / 7;
          return `- ${x.name}${x.price != null ? ` (${usd(x.price)})` : ""}: ${usd(x.gmv)} GMV in W (${ch(x.gmv, x.gmvP)} vs P), ${int(x.units)} units (${ch(x.units, x.unitsP)}), ${x.affiliateShare != null ? `${pct(x.affiliateShare)} from affiliates` : "affiliate share n/a"}, ${x.adRoi != null ? `GMV Max ${usd(x.adSpend ?? 0)} spend at ${x.adRoi.toFixed(1)}x ROI` : "no GMV Max spend"}. Daily GMV averaged ${usd(avgW)} in W${avgPrior != null ? ` vs ${usd(avgPrior)} over the 3 weeks before` : ""}.${b ? ` Best video: @${b.handle}, ${usd(b.gmv)}, hook ${b.hook ? `"${b.hook}"` : "none"}` : " No available video in the last 30 days."}`;
        })
      : (f.productsW ?? []).map((x) => `- ${x.name}: ${usd(x.gmv)} GMV in W${x.gmvP != null ? ` (${signed(x.gmvP ? ((x.gmv - x.gmvP) / x.gmvP) * 100 : null)} vs P)` : ""}${x.affiliateShare != null ? `, ${pct(x.affiliateShare)} from affiliates` : ""}${x.best ? `. Best video: @${x.best.handle}, ${usd(x.best.gmv)}, hook ${x.best.hook ? `"${x.best.hook}"` : "none"}` : ""}`);
    const lv = (f.levels ?? []).map((r) => `- ${r.level}: ${int(r.creators)} creators, ${usd(r.gmv)} (${pct(r.gmvShare)} of L30 creator GMV), median ${r.medianVideos} videos, ${pct(r.postedInW)} posted in W`);
    m.push([
      `Video deep dives`,
      ``,
      ...(f.media
        ? [f.media.checkedAvailability
            ? `:lock: ${int(f.media.checked)} videos checked with Cruva's download tool: ${int(f.media.unavailable)} private, deleted or region-blocked and ${int(f.media.errors)} failed checks, all left out of the video slides.${f.media.unresolved ? ` ${int(f.media.unresolved)} still unchecked: run media.ts next.` : ""}${f.media.unfilled ? ` The check stopped at its call limit, so ${int(f.media.unfilled)} video slot(s) are left empty.` : ""}`
            : `:lock: Video availability not checked (video_media is off): videos are shown as ranked.`, ``]
        : []),
      ...sp,
      ...(pr.length ? [`Top products in W:`, ...pr, ins?.productTakeaway ?? slot("productTakeaway: one sentence under 140 characters on what the top products show (growth, units, ads, trend, best video), numbers above only"), ``] : []),
      ...(lv.length ? [`Creator levels, creators who posted in L30 ranked by GMV from those posts:`, ...lv] : []),
    ].join("\n"));
  }

  // 9. Wrap-up
  m.push([
    `Wrap-up`,
    ``,
    ins?.takeaways ?? slot("3-4 sentences: what moved most and why, one campaign that deserves a budget increase, one campaign or creative to cut or review, and the one retention fact worth repeating. Numbers from this report only"),
    ``,
    `Source: Cruva, ${rc.brand} shop.`,
  ].join("\n"));

  return m.flatMap(splitLong);
}

/** Keep every Slack post under MAX_CHARS by splitting on line boundaries. */
export function splitLong(msg: string): string[] {
  if (msg.length <= MAX_CHARS) return [msg];
  const lines = msg.split("\n");
  const head = lines[0]!;
  const parts: string[] = [];
  let cur = "";
  for (const l of lines) {
    if ((cur + "\n" + l).length > MAX_CHARS - 20) {
      parts.push(cur);
      cur = `${head} (cont.)\n${l}`;
    } else cur = cur ? `${cur}\n${l}` : l;
  }
  if (cur) parts.push(cur);
  return parts;
}

// ─── main ─────────────────────────────────────────────────────────────────── //

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const arg = (k: string) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : undefined);
  const final = argv.includes("--final");
  const rc = loadReportConfig(configPathFromArgs(argv), ROOT);
  const end = arg("end") ?? laYesterday(new Date(), rc.timezone);
  const cfg = loadCruvaConfig({ shopId: rc.cruva_shop_id });
  const base = argv.includes("--client") ? `clients/${arg("client")}/` : "";
  const dataDir = resolve(ROOT, `${base}data/weekly-exec-report/${end}`);
  const outDir = resolve(ROOT, `${base}deliverables/weekly-exec-report-${end}`);
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(outDir, { recursive: true });

  const factsPath = resolve(dataDir, "facts.json");
  let facts: Facts = argv.includes("--render-only") && existsSync(factsPath)
    ? JSON.parse(readFileSync(factsPath, "utf8"))
    : await gather(cfg, rc, end, console.log, dataDir);
  // a re-render picks up a competitor-videos.json saved after the gather
  if (facts.videoBuckets) {
    const comp = competitorBucket(dataDir);
    if (comp) facts.videoBuckets.competitors = comp;
  }
  // and the ROI ranking from the creative export (added 2026-11-12)
  if (facts.ads.detail && !facts.ads.detail.roiRanked) facts.ads.detail.roiRanked = roiRanking(dataDir);
  // Settle the video picks against the media ledger (empty before the media step) and persist them.
  const ledgerPath = resolve(dataDir, "media.json");
  const ledger: MediaLedger = existsSync(ledgerPath) ? JSON.parse(readFileSync(ledgerPath, "utf8")) : {};
  facts = applyMedia(facts, ledger, rc.video_media !== false, existsSync(resolve(dataDir, "media-closed.json")));
  writeFileSync(factsPath, JSON.stringify(facts, null, 1));
  if (facts.media) console.log(`videos: checked ${facts.media.checked}, ${facts.media.unavailable} unavailable, ${facts.media.errors} errors, ${facts.media.unresolved} still to check${facts.media.unresolved ? " (run media.ts next)" : ""}${facts.media.unfilled ? `, ${facts.media.unfilled} slot(s) left empty (closed at the call limit)` : ""}`);

  buildTrending(dataDir, end, rc); // from trending-products.csv, when the marketplace pull has been saved
  const read = <T>(f: string): T | null => (existsSync(resolve(dataDir, f)) ? JSON.parse(readFileSync(resolve(dataDir, f), "utf8")) : null);
  const messages = render(facts, read<Trending>("trending.json"), read<Insights>("insights.json"), rc);
  const slots = messages.join("\n").match(/\[\[AGENT:[^\]]*\]\]/g) ?? [];
  const mdOut = [
    `# Weekly exec report, W ${facts.W.from}..${facts.W.to} ${slots.length ? "(DRAFT: agent slots open)" : ""}`,
    ``,
    ...messages.flatMap((msg, i) => [`## ${i + 1}.${i === 0 ? " Root message" : ""}`, ``, msg, ``]),
    `---`,
    `Cross-check: ${facts.crossCheck.activeHandles} active handles from the video history vs ${facts.crossCheck.distinctCreatorsStat} from /shop/stats; ${facts.crossCheck.newHandles} new vs ${facts.crossCheck.firstTimePostersStat} first-time posters. History: ${facts.historyVideos} videos since ${facts.historyFirstMonth}.`,
  ].join("\n");
  writeFileSync(resolve(outDir, "messages.md"), mdOut + "\n");
  writeFileSync(resolve(outDir, "messages.json"), JSON.stringify(messages, null, 1));
  const over = messages.filter((x) => x.length > MAX_CHARS).length;
  console.log(`\n${messages.length} messages → ${outDir}/messages.md${slots.length ? `  DRAFT: ${slots.length} agent slot(s) open` : ""}${over ? `  ${over} over ${MAX_CHARS} chars` : ""}`);
  console.log(`cross-check: handles ${facts.crossCheck.activeHandles} vs stat ${facts.crossCheck.distinctCreatorsStat}; new ${facts.crossCheck.newHandles} vs stat ${facts.crossCheck.firstTimePostersStat}`);
  if (final && slots.length) {
    console.error(`--final: ${slots.length} [[AGENT: …]] slot(s) still open. Fill trending.json / insights.json first.`);
    process.exit(1);
  }
}
