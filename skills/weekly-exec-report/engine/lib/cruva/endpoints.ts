/**
 * Typed wrappers over the Cruva read endpoints this repo uses. Engines import
 * from here; nobody builds a Cruva body by hand.
 *
 * Measured on a reference shop, 2026-09-24:
 *
 *  | endpoint                  | window honored? | paging            | probe |
 *  |---------------------------|-----------------|-------------------|-------|
 *  | POST /shop/stats          | YES (date_range)| n/a               | p2,p3 |
 *  | POST /timeseries/products | YES (search_params.date_range) | page_number | p6 |
 *  | POST /timeseries/affiliates | NO — same rows for any window | page_number, ≤1000 | p4 |
 *  | POST /timeseries/videos   | YES (search_params.date_range, per the 2026-11-09 spec) | page_number | 11/09 |
 *  | POST /affiliate/samples/list | filters      | page_number       | p7 |
 *  | POST /affiliate/samples/funnel | unbounded  | n/a               | p8 |
 *  | POST /ads/campaigns, /ads/creatives | 0 rows on this shop  | page | p9,p10 |
 *
 * /timeseries/videos was listed here as window-blind until 2026-11-09: our body put the fields at
 * the top level, which Cruva ignores. With the documented `search_params` body the window, the
 * sort and the product filter are all honored (re-probed on Naturium, 2026-11-09).
 *
 * The window-blind endpoint is the trap. They return a fixed snapshot, so
 * "this window vs last window" per creator or per video CANNOT come from them.
 * Windowed totals come from /shop/stats (which returns percent_change vs the
 * prior equal window for free); windowed per-video sets are built by filtering
 * `post_time` client-side (`videosPostedIn`).
 */

import { post, get, type CruvaConfig } from "./client.ts";
import { readRanked } from "./paging.ts";
import { requireKeys, requireRowKeys, SchemaDriftError } from "./guard.ts";

export interface DateRange {
  from: string; // YYYY-MM-DD, inclusive
  to: string;
}

const throttle = (ms = 350) => new Promise((r) => setTimeout(r, ms));

// ─── /shop/stats ──────────────────────────────────────────────────────────── //

/**
 * Stat keys that returned 200 on this shop. Anything else 400s with the
 * key echoed plus a `_no_chart` suffix — that suffix is server naming leaking,
 * not a hint. `distinct_creators` = "Creators With Posts".
 */
export const STAT_KEYS = [
  "affiliate_gmv", "total_gmv", "affiliate_units_sold", "total_units_sold", "videos_posted",
  "affiliate_videos_posted", "videos_with_sales", "video_views", "commission", "sample_requests",
  "samples_approved", "samples_shipped", "samples_delivered", "samples_refunded", "dms_sent",
  "live_gmv", "gpm", "ad_spend", "distinct_creators", "first_time_posters", "daily_active_affiliates",
] as const;
export type StatKey = (typeof STAT_KEYS)[number];

export interface StatRow {
  [k: string]: unknown;
  key: StatKey;
  title: string;
  total_count: number;
  /** vs the immediately-preceding equal-length window, in percent. */
  percent_change: number | null;
}

/**
 * Windowed shop totals. The `stats` array is REQUIRED: without it Cruva returns
 * 200 with an empty set, which reads as "no data" and is not.
 */
export async function shopStats(cfg: CruvaConfig, window: DateRange, keys: readonly StatKey[]): Promise<Record<StatKey, StatRow>> {
  const res = await post<{ data: { stats: StatRow[] } }>(cfg, "/shop/stats", { date_range: window, stats: keys });
  const rows = requireKeys(res.data, ["stats"], "POST /shop/stats").stats;
  requireRowKeys(rows, ["key", "total_count", "percent_change"], "POST /shop/stats row");
  const out = {} as Record<StatKey, StatRow>;
  for (const r of rows) out[r.key] = r;
  const missing = keys.filter((k) => !(k in out));
  if (missing.length) throw new SchemaDriftError("POST /shop/stats (requested keys absent)", missing, Object.keys(out));
  return out;
}

/** Seller performance score, 0-5. Context only. */
export async function shopSps(cfg: CruvaConfig): Promise<number | null> {
  const res = await get<{ data: { sps: number | null } }>(cfg, "/shop/sps");
  return requireKeys(res.data, ["sps"], "GET /shop/sps").sps;
}

/** One value per calendar day of the window; null where Cruva returned no row for that day. */
export interface DailySeries {
  dates: string[];
  series: Partial<Record<StatKey, Array<number | null>>>;
  totals: Partial<Record<StatKey, number>>;
}

/** Every date from `from` to `to`, inclusive. */
export function daysOf(w: DateRange): string[] {
  const out: string[] = [];
  for (let t = Date.parse(w.from + "T00:00:00Z"); t <= Date.parse(w.to + "T00:00:00Z"); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/**
 * Day-by-day stats (`include_charts`: each stat row gains `daily_counts: [{date, count}]`, probed on
 * Naturium 2026-11-10). With `productId` only the GMV and units keys are product-scoped; ad_spend,
 * commission and the order counts return 0 by design, so callers must not chart them per product.
 */
export async function shopDaily(cfg: CruvaConfig, window: DateRange, keys: readonly StatKey[], opts: { productId?: string } = {}): Promise<DailySeries> {
  const body: Record<string, unknown> = { date_range: window, stats: keys, include_charts: true };
  if (opts.productId) body.product_id = opts.productId;
  const res = await post<{ data: { stats: Array<StatRow & { daily_counts?: Array<{ date: string; count: number | null }> }> } }>(cfg, "/shop/stats", body);
  const rows = requireKeys(res.data, ["stats"], "POST /shop/stats (charts)").stats;
  requireRowKeys(rows, ["key", "total_count", "daily_counts"], "POST /shop/stats (charts) row");
  const dates = daysOf(window);
  const out: DailySeries = { dates, series: {}, totals: {} };
  for (const r of rows) {
    const by = new Map((r.daily_counts ?? []).map((d) => [d.date, d.count]));
    out.series[r.key] = dates.map((d) => (by.has(d) && typeof by.get(d) === "number" ? (by.get(d) as number) : null));
    out.totals[r.key] = r.total_count;
  }
  const missing = keys.filter((k) => !(k in out.series));
  if (missing.length) throw new SchemaDriftError("POST /shop/stats (charts: requested keys absent)", missing, Object.keys(out.series));
  return out;
}

/** Sum of the series over the last `n` days (nulls count as 0). */
export const lastDays = (vals: Array<number | null> | undefined, n: number): number => (vals ?? []).slice(-n).reduce<number>((a, v) => a + (v ?? 0), 0);

// ─── paging helper ────────────────────────────────────────────────────────── //

/**
 * A list ranked by a metric, read from the top (lib/cruva/paging.ts). The timeseries endpoints give
 * no count and no band filter (probed 2026-12-01), so a roster is read in the fewest requests there
 * are, 1,000 rows each, and stopped at `cap` or at `until`. A read past a slice is logged.
 */
async function ranked<T>(
  cfg: CruvaConfig,
  path: string,
  body: Record<string, unknown>,
  pick: (json: any) => T[],
  opts: { cap?: number; until?: (batch: T[]) => boolean } = {},
): Promise<T[]> {
  const { rows, report } = await readRanked<T>(path, {
    maxRows: opts.cap ?? 20_000,
    pauseMs: 0,
    stopWhen: opts.until,
    async page(page, pageSize) {
      if (page > 1) await throttle();
      const json = await post<any>(cfg, path, { ...body, page_number: page, page_size: pageSize });
      const batch = pick(json);
      if (!Array.isArray(batch)) throw new SchemaDriftError(`${path} page ${page}`, ["<rows array>"], Object.keys(json ?? {}));
      return batch;
    },
  });
  if (report.deep) console.warn(`  WARNING ranked read past a slice (no count or band on this endpoint): ${report.deep}`);
  return rows;
}


// ─── /timeseries/affiliates (WINDOW-BLIND) ────────────────────────────────── //

export interface AffiliateRow {
  handle: string;
  creator_oecuid: string;
  gmv: number;
  commission: number;
  units_sold: number;
  views: number;
  video_count: number;
  video_gmv: number;
  new_video_gmv: number;
  live_gmv: number;
  live_count: number;
  follower_cnt: number;
  engagement_rate: number | null;
  conversion_rate: number | null;
  avg_order_value: number | null;
  avg_gmv_per_view: number | null;
  is_fast_growing: boolean;
  med_gmv_revenue: number | null;
  /** Creator's TikTok Shop categories, an ARRAY of strings. */
  category: string[] | null;
  [k: string]: unknown;
}

/** Every creator with shop activity, sorted by GMV desc. Snapshot — ignores any date window. */
export async function affiliatesSnapshot(cfg: CruvaConfig, opts: { cap?: number } = {}): Promise<AffiliateRow[]> {
  const rows = await ranked<AffiliateRow>(cfg, "/timeseries/affiliates", { sort_by: "gmv", sort_direction: "desc" }, (j) => j.data, { cap: opts.cap });
  return requireRowKeys(rows, ["handle", "gmv", "video_count", "views"], "/timeseries/affiliates row") as AffiliateRow[];
}

// ─── /timeseries/videos (window honored via search_params) ────────────────── //

export interface VideoRow {
  video_id: string;
  video_link: string;
  handle: string;
  title: string;
  /** MM/DD/YYYY as returned. Use `postDate()` for YYYY-MM-DD. */
  post_time: string;
  product_id: string | null;
  products: string[];
  gmv: number;
  commission: number;
  units_sold: number;
  views: number;
  likes: number;
  comments: number;
  /** PERCENT (0-100), unlike conversion_rate / engagement_rate on the same row, which are ratios. */
  ctr: number | null;
  conversion_rate: number | null;
  engagement_rate: number | null;
  avg_order_value: number | null;
  avg_gmv_per_view: number | null;
  ad_spend: number | null;
  roi: number | null;
  content_overview: string | null;
  transcript: string | null;
  hooks: { hook: string; explanation: string; score: number }[] | null;
  [k: string]: unknown;
}

/** MM/DD/YYYY → YYYY-MM-DD. */
export function postDate(v: Pick<VideoRow, "post_time">): string {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v.post_time ?? "");
  return m ? `${m[3]}-${m[1]}-${m[2]}` : "";
}

/**
 * The shop's affiliate videos, by GMV EARNED INSIDE `range`, desc. Body per the Cruva spec
 * (2026-11-09): every filter lives in `search_params`; top-level fields are silently ignored.
 * Paging stops at the first page that reaches a zero-GMV row, so the set is exactly the videos
 * that earned in the window (each row's metrics are window totals, not lifetime).
 */
export async function videosSnapshot(
  cfg: CruvaConfig,
  opts: { range: DateRange; cap?: number; productId?: string; handle?: string },
): Promise<VideoRow[]> {
  const search_params: Record<string, unknown> = {
    date_range: { from: opts.range.from, to: opts.range.to },
    sort_by: "gmv",
    sort_direction: "DESC",
  };
  if (opts.productId) search_params.product_id = opts.productId;
  if (opts.handle) search_params.handle = opts.handle;
  const earning = (r: VideoRow) => Number(r.gmv) > 0;
  const read = await ranked<VideoRow>(cfg, "/timeseries/videos", { search_params }, (j) => j.data, {
    cap: opts.cap ?? 2000,
    until: (batch) => batch.some((r) => !earning(r)),
  });
  // The read used to be 200 rows a request and ended with the request that held the first video
  // without sales. Cut at that same 200-row mark, so the rows are the ones the report always had.
  const firstIdle = read.findIndex((r) => !earning(r));
  const rows = firstIdle < 0 ? read : read.slice(0, Math.ceil((firstIdle + 1) / 200) * 200);
  return requireRowKeys(rows, ["video_id", "handle", "gmv", "post_time", "views"], "/timeseries/videos row") as VideoRow[];
}

/** Videos POSTED inside a window — the only honest windowed per-video set on this surface. */
export const videosPostedIn = (rows: VideoRow[], w: DateRange): VideoRow[] =>
  rows.filter((v) => {
    const d = postDate(v);
    return d >= w.from && d <= w.to;
  });

// ─── /timeseries/products (window honored) ────────────────────────────────── //

export interface ProductRow {
  product_id: string;
  product_name: string;
  price: number;
  status: number;
  is_open_plan: boolean;
  total_gmv: number;
  affiliate_gmv: number;
  video_gmv: number;
  live_gmv: number;
  shop_tab_gmv: number;
  shop_tab_impressions: number;
  units_sold: number;
  [k: string]: unknown;
}

/** Per-product GMV split for a window. Body nests under `search_params` — top-level date_range 400s. */
export async function productsInWindow(cfg: CruvaConfig, window: DateRange, opts: { productId?: string } = {}): Promise<ProductRow[]> {
  const search_params: Record<string, unknown> = { date_range: window, sort_by: "total_gmv", sort_direction: "DESC" };
  if (opts.productId) search_params.product_id = opts.productId;
  const rows = await ranked<ProductRow>(cfg, "/timeseries/products", { search_params }, (j) => j.data, { cap: 2000 });
  return requireRowKeys(rows, ["product_id", "total_gmv", "affiliate_gmv", "units_sold"], "/timeseries/products row") as ProductRow[];
}

// ─── samples ──────────────────────────────────────────────────────────────── //

export interface SampleFunnel {
  [k: string]: unknown;
  funnel: { stage: string; label: string; count: number; pct_of_entry: number; conversion_from_previous_pct: number | null; dropped_from_previous: number | null }[];
  by_status: { status: string; count: number; pct_of_total: number; is_open: boolean; avg_age_days?: number; oldest_age_days?: number }[];
  timing: { step: string; label: string; median_days: number | null }[];
  biggest_bottleneck: { stage: string; label: string; dropped: number; conversion_pct: number } | null;
  total_count: number;
}

/** Whole-history sample pipeline by stage. An empty body = unbounded window. */
export async function sampleFunnel(cfg: CruvaConfig, body: Record<string, unknown> = {}): Promise<SampleFunnel> {
  const res = await post<{ data: SampleFunnel }>(cfg, "/affiliate/samples/funnel", body);
  return requireKeys(res.data, ["funnel", "by_status", "total_count"], "POST /affiliate/samples/funnel") as SampleFunnel;
}

