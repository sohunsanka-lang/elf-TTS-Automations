/**
 * derive — pure: RawPulls → the report model. No I/O, no clock.
 *
 * Deltas: the headline stats carry the vendor's own `percent_change` (its
 * equal-length prior-window comparison), and that is the WoW basis. The funnel
 * route carries no delta, so its WoW is computed here from two window pulls.
 */

import type { FunnelResult, StatRow, VideoRow } from "./cruva-weekly.ts";
import { inRange, type WeeklyWindows } from "./windows.ts";

export interface Calibration {
  stat_keys: string[];
  min_window_videos: number;
  video_page_size: number;
  approvals_up_pct: number;
  posts_up_pct: number;
  reply_ratio_floor: number;
  concentration_share: number;
  gpm_drift_pct: number;
  momentum_pct: number;
  max_moves: number;
}

/** Everything the network returned. This is the fixture; it carries no clock. */
export interface RawPulls {
  brand: string;
  windows: WeeklyWindows;
  stats: { current: StatRow[]; prior: StatRow[] };
  funnel: { current: FunnelResult; prior: FunnelResult };
  videos: VideoRow[];
}

export type Fmt = "money" | "count" | "ratio" | "decimal" | "gpm";

export interface StatLine {
  key: string;
  label: string;
  fmt: Fmt;
  cur: number;
  prior: number | null;
  /** Vendor-supplied WoW percent; null = no basis (render "n/a", never 0%). */
  delta: number | null;
}

export interface FunnelLine {
  stage: string;
  label: string;
  cur: number;
  prior: number | null;
  /** Computed here (the funnel route has no delta). */
  delta: number | null;
}

export interface TopVideo extends VideoRow {
  gmvPer1k: number | null;
}

export interface ReportModel {
  brand: string;
  windows: WeeklyWindows;
  stats: StatLine[];
  kpis: StatLine[];
  totalBelowAffiliate: boolean;
  /** Window GMV per 1K views computed from totals: affiliate GMV ÷ video views × 1000. */
  computedGpm: { cur: number | null; prior: number | null; delta: number | null };
  funnel: {
    source: FunnelResult["source"];
    lines: FunnelLine[];
    postRate: { cur: number | null; prior: number | null };
    deliveryRate: { cur: number | null; prior: number | null };
    contentPending: number | null;
    bottleneck: string | null;
    timing: FunnelResult["timing"];
  };
  videos: {
    basis: "window" | "life";
    inWindowCount: number;
    pool: number;
    top: TopVideo[];
    topShare: number | null;
  };
  biggestMover: StatLine | null;
}

export const STAT_META: Record<string, { label: string; fmt: Fmt }> = {
  affiliate_gmv: { label: "Affiliate GMV", fmt: "money" },
  total_gmv: { label: "Total GMV", fmt: "money" },
  affiliate_units_sold: { label: "Affiliate units sold", fmt: "count" },
  videos_posted: { label: "Videos posted", fmt: "count" },
  videos_with_sales: { label: "Videos with sales", fmt: "count" },
  video_views: { label: "Video views", fmt: "count" },
  gpm: { label: "GMV per 1K views", fmt: "gpm" },
  commission: { label: "Commission", fmt: "money" },
  distinct_creators: { label: "Distinct creators", fmt: "count" },
  first_time_posters: { label: "First-time posters", fmt: "count" },
  daily_active_affiliates: { label: "Daily active affiliates", fmt: "count" },
  sample_requests: { label: "Sample requests", fmt: "count" },
  samples_approved: { label: "Samples approved", fmt: "count" },
  samples_delivered: { label: "Samples delivered", fmt: "count" },
  gmv_per_sample_delivered: { label: "GMV per sample delivered", fmt: "money" },
  avg_videos_per_creator: { label: "Videos per creator", fmt: "decimal" },
  avg_gmv_per_video: { label: "GMV per video", fmt: "money" },
  sample_ratio: { label: "Sample ratio", fmt: "ratio" },
  reply_ratio: { label: "Reply ratio", fmt: "ratio" },
  dms_sent: { label: "DMs sent", fmt: "count" },
  replies: { label: "Replies", fmt: "count" },
};

/**
 * Stats the source returns on its OWN averaging basis (live 2026-09-24: gpm 58.6 vs
 * affiliate GMV ÷ views × 1000 = 3.70; avg_gmv_per_video 586.4 vs GMV ÷ videos = 89).
 * They are shown as returned, footnoted, and kept out of the prose, the biggest
 * mover and every rule. gmv_per_sample_delivered DOES equal affiliate GMV ÷
 * samples delivered (76.74 = 29,774.80 ÷ 388), so it is not on this list.
 */
export const SOURCE_AVERAGED = new Set(["gpm", "avg_gmv_per_video"]);

export const KPI_KEYS = ["affiliate_gmv", "affiliate_units_sold", "videos_posted", "video_views"] as const;

/** Percent delta; null when the prior is missing or zero (never "0%"). */
export function pctDelta(cur: number | null, prior: number | null): number | null {
  if (cur === null || prior === null || prior === 0) return null;
  return ((cur - prior) / Math.abs(prior)) * 100;
}

/** Vendor ratios arrive as either 0–1 or 0–100 depending on the key. Normalise to 0–1. */
export function asRatio(v: number | null): number | null {
  if (v === null) return null;
  return v > 1 ? v / 100 : v;
}

const div = (a: number | null | undefined, b: number | null | undefined): number | null =>
  a == null || b == null || b === 0 ? null : a / b;

export function derive(raw: RawPulls, cal: Calibration, topN = 5): ReportModel {
  const cur = new Map(raw.stats.current.map((r) => [r.key, r]));
  const pri = new Map(raw.stats.prior.map((r) => [r.key, r]));
  const stats: StatLine[] = cal.stat_keys.map((key) => {
    const c = cur.get(key);
    if (!c) throw new Error(`derive: stat "${key}" missing from the current-window pull`);
    const meta = STAT_META[key] ?? { label: c.title || key, fmt: "count" as Fmt };
    return { key, label: meta.label, fmt: meta.fmt, cur: c.total_count, prior: pri.get(key)?.total_count ?? null, delta: c.percent_change };
  });
  const stat = (k: string) => stats.find((s) => s.key === k) ?? null;
  const kpis = KPI_KEYS.map((k) => stat(k)).filter((s): s is StatLine => s !== null);

  const aff = stat("affiliate_gmv"), tot = stat("total_gmv");
  const totalBelowAffiliate = !!(aff && tot && tot.cur < aff.cur);
  const views = stat("video_views");
  const gCur = aff && views && views.cur > 0 ? (aff.cur / views.cur) * 1000 : null;
  const gPri = aff?.prior != null && views?.prior != null && views.prior > 0 ? (aff.prior / views.prior) * 1000 : null;
  const computedGpm = { cur: gCur, prior: gPri, delta: pctDelta(gCur, gPri) };

  // --- funnel ---------------------------------------------------------------
  const fc = raw.funnel.current, fp = raw.funnel.prior;
  const priorCount = (stage: string) => fp.stages.find((s) => s.stage === stage)?.count ?? null;
  const lines: FunnelLine[] = fc.stages.map((s) => {
    const p = priorCount(s.stage);
    return { stage: s.stage, label: s.label, cur: s.count, prior: p, delta: pctDelta(s.count, p) };
  });
  const cnt = (f: FunnelResult, stage: string) => f.stages.find((s) => s.stage === stage)?.count ?? null;
  const pending = fc.by_status.find((b) => b.status.toLowerCase() === "content pending");

  // --- videos ---------------------------------------------------------------
  const W = raw.windows.current;
  const byGmv = [...raw.videos].sort((a, b) => b.gmv - a.gmv || a.video_id.localeCompare(b.video_id));
  const inWindow = byGmv.filter((v) => v.posted !== null && inRange(v.posted, W));
  const basis: "window" | "life" = inWindow.length >= cal.min_window_videos ? "window" : "life";
  const n = Math.max(1, Math.floor(topN));
  const top: TopVideo[] = (basis === "window" ? inWindow : byGmv).slice(0, n).map((v) => ({
    ...v,
    gmvPer1k: v.views > 0 ? (v.gmv / v.views) * 1000 : null,
  }));
  const topShare = basis === "window" && aff && aff.cur > 0 ? top.reduce((s, v) => s + v.gmv, 0) / aff.cur : null;

  // --- biggest mover: largest |WoW| among the headline stats with a basis ----
  const movers = stats.filter((s) => s.delta !== null && !SOURCE_AVERAGED.has(s.key));
  const biggestMover = movers.length
    ? movers.reduce((best, s) => (Math.abs(s.delta!) > Math.abs(best.delta!) ? s : best))
    : null;

  return {
    brand: raw.brand,
    windows: raw.windows,
    stats,
    kpis,
    totalBelowAffiliate,
    computedGpm,
    funnel: {
      source: fc.source,
      lines,
      postRate: { cur: div(cnt(fc, "posted"), cnt(fc, "approved")), prior: div(cnt(fp, "posted"), cnt(fp, "approved")) },
      deliveryRate: { cur: div(cnt(fc, "delivered"), cnt(fc, "shipped")), prior: div(cnt(fp, "delivered"), cnt(fp, "shipped")) },
      contentPending: pending ? pending.count : null,
      bottleneck: fc.bottleneck,
      timing: fc.timing,
    },
    videos: { basis, inWindowCount: inWindow.length, pool: raw.videos.length, top, topShare },
    biggestMover,
  };
}

