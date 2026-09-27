/**
 * derive — RawPulls (the fixture) → DeckData (what the slides read).
 *
 * The fixture is the RAW API output plus the run's dates, so this math runs in
 * both live and golden mode. Nothing here invents a number: a KPI whose prior is
 * zero or missing gets a null delta ("n/a"), a route that returned nothing gets
 * an explicit null, and lifetime rows are flagged LIFE.
 */

import type { AdsResult, AffiliateRow, FunnelResult, StatRow, VideoRow } from "./cruva-deck.ts";
import type { BrandRow, PeerVideoRow } from "./cruva-intel.ts";
import { levers, pacing, selectCohort, type CohortSelection, type IntelPulls, type Levers, type Pacing } from "./competitors.ts";
import type { Strategy } from "./notion-strategies.ts";
import type { Thumb } from "./video-thumbs.ts";
import { inRange, type BiweeklyWindows, type DateRange } from "./windows.ts";

export type Basis = "WINDOW" | "LIFE";
export type Tone = "good" | "warn" | "bad";
export type Fmt = "money" | "int" | "pct" | "rate" | "x";

export interface Calibration {
  stat_keys: string[];
  cadence_anchor: string;
  materiality_pct: number;
  momentum_pct: number;
  concentration_top3_share: number;
  gpm_drift_pct: number;
  views_up_pct: number;
  post_rate_leak_delivered_pct: number;
  post_rate_leak_posted_pct: number;
  reply_ratio_floor: number;
  low_sale_rate: number;
  top_n: number;
  min_window_videos: number;
  cohort_size: number;
  leaders: number;
  scale_ratio: number;
  pace_ahead: number;
  pace_far_behind: number;
  thumb_width: number;
  maturity_days: number;
}

export interface StrategySource { source: "notion" | "narrative" | "generated"; items: Strategy[]; note: string | null }

/** Everything a run pulled, verbatim after row normalisation. This IS the fixture. */
export interface RawPulls {
  brand: string;
  preparedAt: string; // YYYY-MM-DD
  windows: BiweeklyWindows;
  stats: { current: StatRow[]; prior: StatRow[] };
  videos: VideoRow[];
  affiliates: AffiliateRow[];
  funnel: { current: FunnelResult | null; prior: FunnelResult | null };
  ads: { current: AdsResult | null; prior: AdsResult | null };
  caveats: string[];
  /** Routes that failed softly (recorded, rendered on the Method page). */
  degraded: string[];
  /** Marketplace (intelligence) pulls. Optional so older fixtures still render. */
  intel?: IntelPulls | null;
  /** Cover frames keyed by video id, as data URIs. Empty in the golden fixture. */
  thumbs?: Record<string, Thumb>;
  /** Account-manager strategies as read at gather time (Notion), if any. */
  strategies?: StrategySource | null;
}

export interface Kpi {
  key: string;
  label: string;
  value: number | null;
  prior: number | null;
  /** Percent, e.g. 12.5 for +12.5%. null when prior is 0/missing. */
  deltaPct: number | null;
  tone: Tone | null;
  basis: Basis;
  fmt: Fmt;
  note?: string;
}

export interface WeekBucket { label: DateRange; gmv: number; videos: number; current: boolean }

export interface FunnelStageView { name: string; count: number; prior: number | null; rateFromPrev: number | null; leak: boolean }

export interface DeckData {
  brand: string;
  preparedAt: string;
  windows: BiweeklyWindows;
  kpis: Kpi[];
  secondary: Kpi[];
  weeks: WeekBucket[];
  funnel: {
    stages: FunnelStageView[];
    timing: { step: string; days: number | null }[];
    bottleneck: string | null;
    basis: Basis;
    available: boolean;
  };
  concentration: { top3: number | null; mid7: number | null; rest: number | null; rosterSize: number; fastGrowing: number; basis: Basis };
  topCreators: { handle: string; gmv: number; videos: number; views: number; gpm: number | null; fast: boolean }[];
  topVideos: { handle: string; title: string; gmv: number; units: number; views: number; gpm: number | null; posted: string | null; url: string | null }[];
  topVideosBasis: Basis;
  windowVideoCount: number;
  windowCreatorCount: number;
  gmvMax:
    | { connected: false }
    | { connected: true; spend: number; revenue: number; roas: number; prior: { spend: number; revenue: number; roas: number } };
  caveats: string[];
  degraded: string[];
  cal: Calibration;
  /** Competitor section. null when the intelligence family was unavailable. */
  peers: null | {
    category: string;
    target: BrandRow & { levers: Levers };
    leaders: (BrandRow & { levers: Levers })[];
    rows: (BrandRow & { levers: Levers })[];
    selection: CohortSelection;
    pacing: Pacing;
    leaderVideos: { brand: string; rows: PeerVideoRow[] } | null;
    peerVideos: { brand: string; rows: PeerVideoRow[] } | null;
    error: string | null;
  };
  intelError: string | null;
  thumbs: Record<string, Thumb>;
  strategies: StrategySource;
  /** True when the current sample cohort is younger than the median request→post time. */
  cohortImmature: boolean;
}

// --------------------------------------------------------------------------- //

export function statOf(rows: StatRow[], key: string): StatRow | undefined {
  return rows.find((r) => r.key === key);
}

export function val(rows: StatRow[], key: string): number | null {
  const r = statOf(rows, key);
  return r ? r.total_count : null;
}

/** Percent delta; null when the prior is missing or zero (never "0%"). */
export function pctDelta(cur: number | null, prior: number | null): number | null {
  if (cur === null || prior === null || prior === 0) return null;
  return ((cur - prior) / Math.abs(prior)) * 100;
}

/** Cruva ratios arrive as either 0–1 or 0–100 depending on the key. Normalise to 0–1. */
export function asRatio(v: number | null): number | null {
  if (v === null) return null;
  return v > 1 ? v / 100 : v;
}

function toneFor(delta: number | null, materiality: number, upIsGood = true): Tone | null {
  if (delta === null) return null;
  if (Math.abs(delta) < materiality) return "warn";
  return (delta > 0) === upIsGood ? "good" : "bad";
}

function kpi(
  cur: StatRow[], prior: StatRow[], key: string, label: string, fmt: Fmt, cal: Calibration,
  opts: { upIsGood?: boolean; note?: string } = {},
): Kpi {
  const v = val(cur, key), p = val(prior, key);
  const d = pctDelta(v, p);
  return { key, label, value: v, prior: p, deltaPct: d, tone: toneFor(d, cal.materiality_pct, opts.upIsGood ?? true), basis: "WINDOW", fmt, note: opts.note };
}

function derivedKpi(key: string, label: string, v: number | null, p: number | null, fmt: Fmt, cal: Calibration, note?: string): Kpi {
  const d = pctDelta(v, p);
  return { key, label, value: v, prior: p, deltaPct: d, tone: toneFor(d, cal.materiality_pct), basis: "WINDOW", fmt, note };
}

function safeDiv(a: number | null, b: number | null): number | null {
  if (a === null || b === null || b === 0) return null;
  return a / b;
}

function sumDaily(rows: StatRow[], key: string, r: DateRange): number | null {
  const s = statOf(rows, key);
  if (!s || !s.daily_counts.length) return null;
  return s.daily_counts.filter((d) => inRange(d.date, r)).reduce((a, d) => a + d.count, 0);
}

/** "request_to_approval" → "Request → approval". */
export function humanStep(s: string): string {
  const parts = s.split(/_to_|\s*(?:→|->)\s*/).map((x) => x.replace(/_/g, " ").trim()).filter(Boolean);
  if (parts.length === 2) return `${parts[0]!.charAt(0).toUpperCase() + parts[0]!.slice(1)} → ${parts[1]}`;
  return s.replace(/_/g, " ");
}

export function derive(raw: RawPulls, cal: Calibration): DeckData {
  const cur = raw.stats.current, pri = raw.stats.prior;
  const W = raw.windows;

  // --- scorecard -------------------------------------------------------------
  const stageCount = (f: FunnelResult | null, k: string): number | null => {
    const s = f?.funnel.find((x) => x.stage.toLowerCase().startsWith(k));
    return s ? s.count : null;
  };
  const funnelRate = (f: FunnelResult | null) => safeDiv(stageCount(f, "post") ?? stageCount(f, "content"), stageCount(f, "deliver"));
  const haveFunnel = !!raw.funnel.current?.funnel.length;
  const postRate = haveFunnel
    ? derivedKpi("sample_to_post", "Sample-to-post rate", funnelRate(raw.funnel.current), funnelRate(raw.funnel.prior), "rate", cal, "sampled creators who posted ÷ samples delivered")
    : derivedKpi("sample_to_post", "Sample-to-post rate",
        safeDiv(val(cur, "videos_posted"), val(cur, "samples_delivered")),
        safeDiv(val(pri, "videos_posted"), val(pri, "samples_delivered")),
        "rate", cal, "videos posted ÷ samples delivered, same window (proxy)");
  const kpis: Kpi[] = [
    kpi(cur, pri, "affiliate_gmv", "Affiliate GMV", "money", cal),
    kpi(cur, pri, "affiliate_units_sold", "Affiliate units", "int", cal),
    kpi(cur, pri, "distinct_creators", "Active creators", "int", cal, { note: "creators who posted in the window" }),
    kpi(cur, pri, "first_time_posters", "New creators", "int", cal, { note: "first video ever, this window" }),
    kpi(cur, pri, "videos_posted", "Videos posted", "int", cal),
    postRate,
  ];
  const saleRate = derivedKpi(
    "sale_rate", "Videos that sold",
    safeDiv(val(cur, "videos_with_sales"), val(cur, "videos_posted")),
    safeDiv(val(pri, "videos_with_sales"), val(pri, "videos_posted")),
    "rate", cal,
  );
  const secondary: Kpi[] = [
    kpi(cur, pri, "total_gmv", "Total shop GMV", "money", cal),
    kpi(cur, pri, "avg_gmv_per_video", "GMV per video", "money", cal),
    saleRate,
    kpi(cur, pri, "gpm", "GMV per 1K views", "money", cal),
    kpi(cur, pri, "samples_delivered", "Samples delivered", "int", cal),
    kpi(cur, pri, "video_views", "Video views", "int", cal),
  ];

  // --- weekly buckets (daily_counts from both windows) ----------------------
  const weeks: WeekBucket[] = W.weeks.map((r, i) => {
    const src = i < 2 ? pri : cur;
    return {
      label: r,
      gmv: sumDaily(src, "affiliate_gmv", r) ?? 0,
      videos: sumDaily(src, "videos_posted", r) ?? 0,
      current: i >= 2,
    };
  });

  // --- funnel ----------------------------------------------------------------
  const fc = raw.funnel.current, fp = raw.funnel.prior;
  const identical = !!(fc && fp && JSON.stringify(fc.funnel) === JSON.stringify(fp.funnel));
  const stageOrder = ["requested", "approved", "shipped", "delivered", "content"];
  const stageName = (s: string) => {
    const k = s.toLowerCase();
    if (k.startsWith("content") || k.startsWith("post")) return "Posted";
    return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  };
  const orderedStages = (f: FunnelResult | null) =>
    f ? [...f.funnel].sort((a, b) => stageOrder.indexOf(a.stage.toLowerCase()) - stageOrder.indexOf(b.stage.toLowerCase())) : [];
  const stagesCur = orderedStages(fc), stagesPri = orderedStages(fp);
  const bottleneck = fc?.biggest_bottleneck ?? null;
  // The funnel route's stage list may carry "shipped" too; the deck shows four.
  const want = [["requested"], ["approved"], ["delivered"], ["posted", "content"]];
  const picked = want.map((keys) => stagesCur.find((x) => keys.some((k) => x.stage.toLowerCase().startsWith(k))) ?? null);
  const stages: FunnelStageView[] = picked.flatMap((s, i) => {
    if (!s) return [];
    const p = stagesPri.find((x) => x.stage.toLowerCase() === s.stage.toLowerCase());
    const prevShown = picked.slice(0, i).reverse().find((x) => x) ?? null;
    return [{
      name: stageName(s.stage),
      count: s.count,
      prior: identical ? null : (p?.count ?? null),
      rateFromPrev: prevShown ? safeDiv(s.count, prevShown.count) : null,
      leak: !!bottleneck && s.stage.toLowerCase() === bottleneck.toLowerCase(),
    }];
  });
  // Fall back to /shop/stats sample keys when the funnel route is unavailable.
  const fallbackStages: FunnelStageView[] = stages.length ? [] : ([
    ["sample_requests", "Requested"], ["samples_approved", "Approved"], ["samples_delivered", "Delivered"], ["videos_posted", "Posted"],
  ] as const).map(([k, name], i, arr) => {
    const c = val(cur, k), p = val(pri, k);
    const prevKey = i > 0 ? arr[i - 1]![0] : null;
    return { name, count: c ?? 0, prior: p, rateFromPrev: prevKey ? safeDiv(c, val(cur, prevKey)) : null, leak: false };
  });

  // --- concentration + top creators (LIFE) -----------------------------------
  const roster = [...raw.affiliates].filter((a) => a.gmv > 0).sort((a, b) => b.gmv - a.gmv);
  const total = roster.reduce((s, a) => s + a.gmv, 0);
  const share = (from: number, to: number) => (total > 0 ? roster.slice(from, to).reduce((s, a) => s + a.gmv, 0) / total : null);
  const concentration = {
    top3: share(0, 3), mid7: share(3, 10), rest: share(10, roster.length),
    rosterSize: raw.affiliates.length, fastGrowing: raw.affiliates.filter((a) => a.is_fast_growing).length, basis: "LIFE" as Basis,
  };
  const topCreators = roster.slice(0, cal.top_n).map((a) => ({
    handle: a.handle, gmv: a.gmv, videos: a.video_count, views: a.views,
    gpm: a.views > 0 ? (a.gmv / a.views) * 1000 : null, fast: a.is_fast_growing,
  }));

  // --- top videos: windowed by post_time when enough rows carry one ----------
  const inWindow = raw.videos.filter((v) => v.posted && inRange(v.posted, W.current));
  const useWindow = inWindow.length >= cal.min_window_videos;
  const pool = (useWindow ? inWindow : raw.videos).slice().sort((a, b) => b.gmv - a.gmv);
  const topVideos = pool.slice(0, cal.top_n).map((v) => ({
    handle: v.handle, title: v.title, gmv: v.gmv, units: v.units_sold, views: v.views,
    gpm: v.views > 0 ? (v.gmv / v.views) * 1000 : null, posted: v.posted, url: v.url,
  }));

  // --- GMV Max ---------------------------------------------------------------
  const ac = raw.ads.current, ap = raw.ads.prior;
  const anySpend = (x: AdsResult | null) => !!x && (x.totals.ad_spend > 0 || x.prev.ad_spend > 0 || x.campaignCount > 0);
  const gmvMax: DeckData["gmvMax"] = anySpend(ac) || anySpend(ap)
    ? {
        connected: true,
        spend: ac?.totals.ad_spend ?? 0, revenue: ac?.totals.ad_revenue ?? 0, roas: ac?.totals.ad_roi ?? 0,
        prior: { spend: ap?.totals.ad_spend ?? ac?.prev.ad_spend ?? 0, revenue: ap?.totals.ad_revenue ?? ac?.prev.ad_revenue ?? 0, roas: ap?.totals.ad_roi ?? ac?.prev.ad_roi ?? 0 },
      }
    : { connected: false };

  // --- competitors -----------------------------------------------------------
  const I0 = raw.intel ?? null;
  const extraCaveats: string[] = [];
  // A shop with no marketplace listing (new or demo) has no target row. When the config named a
  // category and the cohort came back, stand the target up from the shop's own stats over the
  // same window, and say so on the method page: creators here are windowed, not cumulative.
  let I = I0;
  if (I0 && !I0.target.current && I0.category && I0.cohort.current.length) {
    const selfRow = (rows: StatRow[]): BrandRow => ({
      brand_id: "self", brand_name: raw.brand, top_category: I0.category!, shop_name: raw.brand,
      gmv: val(rows, "affiliate_gmv") ?? 0, creator_count: val(rows, "distinct_creators"),
      video_count: val(rows, "videos_posted") ?? 0, views: val(rows, "video_views") ?? 0,
    });
    I = { ...I0, error: null, target: { current: selfRow(cur), prior: pri.length ? selfRow(pri) : null, resolvedBy: "category-page" } };
    extraCaveats.push(`${raw.brand} is not listed in marketplace search, so its competitor row is built from its own shop stats for the same window (affiliate GMV, videos posted, distinct creators). Peers use marketplace figures, where creators are cumulative.`);
  }
  let peersOut: DeckData["peers"] = null;
  if (I && I.target.current && I.cohort.current.length) {
    const sel = selectCohort(I, cal.cohort_size, cal.leaders, cal.scale_ratio);
    const priorOf = (id: string) => I.cohort.prior.find((r) => r.brand_id === id) ?? null;
    const pace = pacing(
      I.target.current, sel.peers, I.target.prior,
      sel.peers.map((p) => priorOf(p.brand_id)).filter((x): x is BrandRow => !!x),
      { ahead: cal.pace_ahead, farBehind: cal.pace_far_behind },
    );
    const withLevers = (r: BrandRow) => ({ ...r, levers: levers(r) });
    peersOut = {
      category: I.category ?? I.target.current.top_category,
      target: withLevers(I.target.current),
      leaders: sel.leaders.map(withLevers),
      rows: sel.peers.map(withLevers),
      selection: sel,
      pacing: pace,
      leaderVideos: I.videos.leader ? { brand: I.videos.leader.brand.brand_name, rows: I.videos.leader.rows } : null,
      peerVideos: I.videos.peer ? { brand: I.videos.peer.brand.brand_name, rows: I.videos.peer.rows } : null,
      error: I.error,
    };
  }

  // --- cohort maturity: the funnel binds on request date -------------------
  const totalDays = (fc?.timing ?? []).reduce((a, t) => a + (t.median_days ?? 0), 0);
  const cohortImmature = totalDays > 0 && totalDays > cal.maturity_days;

  return {
    brand: raw.brand,
    preparedAt: raw.preparedAt,
    windows: W,
    kpis,
    secondary,
    weeks,
    funnel: {
      stages: stages.length ? stages : fallbackStages,
      timing: (fc?.timing ?? []).map((t) => ({ step: humanStep(t.step), days: t.median_days })),
      bottleneck: bottleneck ? stageName(bottleneck) : null,
      basis: stages.length ? (identical ? "LIFE" : "WINDOW") : "WINDOW",
      available: stages.length > 0,
    },
    concentration,
    topCreators,
    topVideos,
    topVideosBasis: useWindow ? "WINDOW" : "LIFE",
    windowVideoCount: inWindow.length,
    windowCreatorCount: new Set(inWindow.map((v) => v.handle)).size,
    gmvMax,
    caveats: [...raw.caveats, ...extraCaveats],
    degraded: raw.degraded,
    cal,
    peers: peersOut,
    intelError: I ? I.error : "intelligence not pulled this run",
    thumbs: raw.thumbs ?? {},
    strategies: raw.strategies ?? { source: "generated", items: [], note: null },
    cohortImmature,
  };
}

/** The video ids the cover-frame fetch should target: the same top-N the videos page shows. */
export function pickTopVideoIds(raw: RawPulls, cal: Calibration, n = 3): { videoId: string; url: string | null }[] {
  const W = raw.windows;
  const inWindow = raw.videos.filter((v) => v.posted && inRange(v.posted, W.current));
  const pool = (inWindow.length >= cal.min_window_videos ? inWindow : raw.videos).slice().sort((a, b) => b.gmv - a.gmv);
  return pool.slice(0, n).map((v) => ({ videoId: v.video_id || (/\/video\/(\d+)/.exec(v.url ?? "")?.[1] ?? ""), url: v.url }));
}
