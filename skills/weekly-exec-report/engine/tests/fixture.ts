/** Shared test fixtures: facts that exercise every branch the renderers share (ads detail, cohorts, funnel, creatives, patterns). */
import { STAT_KEYS, type StatKey, type StatRow } from "../lib/cruva/endpoints.ts";
import type { Facts } from "../weekly-exec-report.ts";
import type { ReportConfig } from "../config.ts";

export const stats = (v: number): Record<StatKey, StatRow> =>
  Object.fromEntries(STAT_KEYS.map((k, i) => [k, { key: k, title: k, total_count: v + i * 17.5, percent_change: i % 3 ? -4.25 : 12.5 }])) as Record<StatKey, StatRow>;

/** Facts that exercise every branch the renderers share: ads detail, cohorts, funnel, creatives. */
export const facts = (): Facts => ({
  generatedAt: "x", shop: { name: "Example Brand", cruvaShopId: "x" },
  W: { from: "2026-09-18", to: "2026-09-24" }, P: { from: "2026-09-11", to: "2026-09-17" }, L30: { from: "2026-08-26", to: "2026-09-24" },
  statsW: stats(1234.5), statsP: stats(1100.25), sps: 4.2,
  topCreatorsW: [{ handle: "a", gmv: 152.81, videos: 7, earning: 3 }, { handle: "b", gmv: 12, videos: 1, earning: 1 }],
  retentionW: { window: { from: "2026-09-18", to: "2026-09-24" }, previous: { from: "2026-09-11", to: "2026-09-17" }, active: 1111, new: 250, returning: 861, retained: 237, reactivated: 624, churned: 1109, retentionPct: 17.6, activePrevious: 1346 },
  retentionP: { window: { from: "2026-09-11", to: "2026-09-17" }, previous: { from: "2026-09-04", to: "2026-09-10" }, active: 1346, new: 281, returning: 1065, retained: 300, reactivated: 765, churned: 1256, retentionPct: null, activePrevious: 0 },
  weeks: [
    { week: { from: "2026-08-31", to: "2026-09-06" }, active: 1614, new: 385, returning: 1229, affiliateGmv: 15092.4 },
    { week: { from: "2026-09-07", to: "2026-09-13" }, active: 1614, new: 308, returning: 1306, affiliateGmv: 14923.5 },
    { week: { from: "2026-09-14", to: "2026-09-20" }, active: 1260, new: 290, returning: 970, affiliateGmv: 14886.5 },
  ],
  // report month 2026-09: Jul is one month short of settled (month+2 = Sep is running), Aug has month+1 only
  cohorts: [
    { cohort: "2026-05", size: 889, posted: { 1: 20.0, 2: 13.2, 3: 9.0 }, earned: { 1: 1.2, 2: 1.3, 3: 0.8 }, partial: [] },
    { cohort: "2026-06", size: 719, posted: { 1: 21.4, 2: 21.6, 3: 8.1 }, earned: { 1: 1.8, 2: 1.4, 3: 0.4 }, partial: [3] },
    { cohort: "2026-07", size: 1900, posted: { 1: 24.5, 2: 10.3 }, earned: { 1: 1.6, 2: 0.9 }, partial: [2] },
    { cohort: "2026-08", size: 2400, posted: { 1: 13.5 }, earned: { 1: 0.7 }, partial: [1] },
  ],
  settled: [
    { cohort: "2026-05", size: 889, posted: { 1: 20.0, 2: 13.2, 3: 9.0 }, earned: { 1: 1.2, 2: 1.3, 3: 0.8 }, partial: [] },
    { cohort: "2026-06", size: 719, posted: { 1: 21.4, 2: 21.6, 3: 8.1 }, earned: { 1: 1.8, 2: 1.4, 3: 0.4 }, partial: [3] },
  ],
  historyFirstMonth: "2025-09", historyVideos: 133000,
  funnel: { funnel: [], by_status: [{ status: "Overdue", count: 10076, pct_of_total: 29.06, is_open: true, avg_age_days: 160.2 }, { status: "Content Pending", count: 1230, pct_of_total: 3.55, is_open: true, avg_age_days: 11.5 }], timing: [], biggest_bottleneck: { stage: "posted", label: "Posted", dropped: 11306, conversion_pct: 47.58 }, total_count: 34668 },
  ads: {
    campaigns: 24, creatives: 31349, adSpendStat: 19180.78,
    detail: {
      totalsW: { ad_spend: 19180.78, ad_revenue: 49165.32, ad_roi: 2.5633, prev: { ad_spend: 19480.34, ad_revenue: 49360.54, ad_roi: 2.5339 } },
      layersW: { totals: 19180.78, listedCampaigns: 13818.02, unlisted: 5362.76, creatives: null },
      listedOrdersW: 1236, listedOrdersP: 1132,
      lines: [
        { name: "CT OG + CT OG Bundles", target: 2.6, dailyCap: 4500, spend: 6114.76, orders: 409, revenue: 14238.23, roi: 2.3285, costPerOrder: 14.95, pacingPct: 19.41 },
        { name: "No target", target: null, dailyCap: null, spend: 10, orders: 0, revenue: 0, roi: 0, costPerOrder: null, pacingPct: null },
      ],
      zeroSpend: 1,
      topBySpend: [{ handle: "creator_a", spend: 10850.2, revenue: 13454.1, roi: 1.24, orders: 191, holdPct: 37.31, status: "DELIVERING", product: "Towels 6 pack", hook: "A \"quoted\" hook", url: "https://t/1" }],
      topByRoi: [], creativesL30Count: 5673,
    },
  },
  topCreativesL30: [], topEfficientL30: [],
  newInW: [{ handle: "c", gmv: 92.61, views: 4056, units: 3, posted: "2026-09-20", product: "Towels", url: "https://t/2", hook: null, overview: null }],
  crossCheck: { activeHandles: 1111, distinctCreatorsStat: 1111, newHandles: 250, firstTimePostersStat: 248 },
  working: {
    ads: {
      total: 120, analysed: 14, winnersN: 7, othersN: 7, enough: true,
      attrs: [{ label: "Product shown as", value: "demo", win: 5 / 7, other: 2 / 7 }, { label: "Tone", value: "casual", win: 1, other: 0.5 }, { label: "Lighting", value: "high", win: 0.4, other: 0.6 }],
      flags: [{ label: "Product on screen in the first 3 seconds", win: 6 / 7, other: 3 / 7 }, { label: "Creator's face on camera", win: 0.5, other: null }, { label: "On-screen text", win: null, other: 0.25 }, { label: "Level trait", win: 0.5, other: 0.5 }],
      screenSec: { win: 17.5, other: 8 },
      hooks: [{ hook: "Stop \"wasting\" money", score: 9, handle: "a", url: "https://t/a" }],
      points: [{ point: "Year's supply", score: 8.5, handle: "b" }],
    },
    affiliates: { total: 900, analysed: 5, winnersN: 3, othersN: 2, enough: false, attrs: [], flags: [], screenSec: { win: null, other: null }, hooks: [], points: [] },
  },
});

export const trending = { query: "face towel", window: { from: "2026-09-18", to: "2026-09-24" }, products: [
  { name: "Example Brand Towels XL, 4 Packs, 200 towels!", brand: "Example Brand", gmv: 3547.2, units: 56, videos: 10, isOwn: true },
  { name: "Unifree Disposable Face Towels, Ultra Soft", brand: "UnifreeUS", gmv: 11326.9, units: 601, videos: 30, isOwn: false },
], competitorVideos: [{ brand: "UnifreeUS", handle: "x", gmv: 59.25, views: 4396, hook: null, url: "https://t/3" }], note: "Note." };

/** A neutral client config: every client-specific string the engines read, none of them a real client's. */
export const rc: ReportConfig = {
  brand: "Example Brand", brand_short: "EB", cruva_shop_id: "shop-0001", tiktok_brand_id: "brand-0001",
  trending_query: "face towel", trending_kind: "disposable face towels", recipient: "Pat Example, Director of TikTok Shop",
  brand_color: "#003A66", brand_color_deep: "#00294A", slack_channel: "C0000000001", fallback_dm: "U0000000001",
  timezone: "America/Los_Angeles",
  budget_sentinel: false,
};

/** The shared fixture with its week-over-week % made consistent with its raw W and P values (the shared one is synthetic). */
export const consistentFacts = (): Facts => {
  const f = facts();
  for (const k of Object.keys(f.statsW) as Array<keyof typeof f.statsW>) {
    const w = f.statsW[k].total_count, p = f.statsP[k].total_count;
    f.statsW[k].percent_change = p ? ((w - p) / p) * 100 : null;
  }
  f.statsW.distinct_creators.total_count = f.retentionW.active;
  f.statsP.distinct_creators.total_count = f.retentionP.active;
  f.statsW.distinct_creators.percent_change = ((f.retentionW.active - f.retentionP.active) / f.retentionP.active) * 100;
  f.weeks.push({ week: f.W, active: f.retentionW.active, new: f.retentionW.new, returning: f.retentionW.returning, affiliateGmv: 1 });
  return f;
};
