/**
 * Cruva REST client — biweekly client deck surface (brand-agnostic, self-contained).
 *
 * Lifted from the affiliate-health-score engine's cruva-stats.ts and trimmed to
 * what this deck reads. Imports NOTHING from outside this engine folder.
 *
 *   POST /v1/shop/stats              — AUTHORITATIVE windowed totals. Honors the
 *                                      date_range, so prior windows are a real
 *                                      baseline. `stats[]` is REQUIRED (empty
 *                                      without it). `include_charts:true` adds
 *                                      `daily_counts[]` per stat → weekly buckets.
 *   POST /v1/timeseries/videos       — per-video STRUCTURE. The server ignores the
 *                                      date window, so rows are lifetime; the deck
 *                                      filters by `post_time` client-side.
 *   POST /v1/timeseries/affiliates   — per-creator STRUCTURE (concentration). Same
 *                                      window-ignored caveat.
 *   POST /v1/affiliate/samples/funnel — stage counts, per-step median days, the
 *                                      pre-computed bottleneck. Whether time_from /
 *                                      time_to bind is unverified; the caller
 *                                      compares two windows and LIFE-tags if equal.
 *   POST /v1/ads/campaigns           — GMV Max shop totals with `prev` for the
 *                                      prior equal-length window.
 *
 * Auth: x-api-key + x-shop-id (Cruva's internal shop id, NOT the TikTok shop
 * code). Both come from the client config. Read-only. No DMs, no mutations.
 */

import { requireKeys, UnrecognizedEnvelopeError } from "./api-guard.ts";
import { parsePostTime, type DateRange } from "./windows.ts";

export const CRUVA_BASE_URL = "https://api.cruva.com/v1";
export const CRUVA_TIMEOUT_MS = 45_000;

export type Fetcher = typeof fetch;

export interface ClientConfig {
  apiKey: string;
  shopId: string;
  fetcher?: Fetcher;
}

// --------------------------------------------------------------------------- //
// Row shapes
// --------------------------------------------------------------------------- //

export interface DailyCount { date: string; count: number }

export interface StatRow {
  key: string;
  title: string;
  total_count: number;
  percent_change: number | null;
  daily_counts: DailyCount[];
}

export interface VideoRow {
  video_id: string;
  handle: string;
  title: string;
  /** YYYY-MM-DD, parsed from Cruva's MM/DD/YYYY; null when absent. */
  posted: string | null;
  product_id: string | null;
  gmv: number;
  views: number;
  units_sold: number;
  url: string | null;
}

export interface AffiliateRow {
  handle: string;
  gmv: number;
  views: number;
  video_count: number;
  is_fast_growing: boolean;
}

export interface FunnelStage {
  stage: string;
  count: number;
  pct_of_entry: number | null;
  conversion_from_previous_pct: number | null;
}

export interface FunnelTiming { step: string; median_days: number | null }

export interface FunnelResult {
  funnel: FunnelStage[];
  timing: FunnelTiming[];
  biggest_bottleneck: string | null;
  total_count: number;
}

export interface AdsResult {
  totals: { ad_spend: number; ad_revenue: number; ad_roi: number };
  prev: { ad_spend: number; ad_revenue: number; ad_roi: number };
  campaignCount: number;
}

// --------------------------------------------------------------------------- //
// HTTP
// --------------------------------------------------------------------------- //

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v.length ? v : null);
const bool = (v: unknown): boolean => v === true;

export class CruvaHttpError extends Error {
  constructor(public readonly status: number, public readonly path: string, body: string) {
    super(`Cruva ${path} HTTP ${status}: ${body.slice(0, 400)}`);
    this.name = "CruvaHttpError";
  }
}

/** Public POST for sibling modules (intelligence family). Same headers, same 429 backoff. */
export async function postJson(cfg: ClientConfig, path: string, body: unknown): Promise<any> {
  return hit(cfg, path, body, "POST");
}

async function hit(cfg: ClientConfig, path: string, body?: unknown, method = "POST", attempt = 0): Promise<any> {
  if (!cfg.shopId) throw new Error("cruva-deck: shopId is required (from the client config's cruva_shop_id)");
  if (!cfg.apiKey) throw new Error("cruva-deck: apiKey is required");
  const fetcher = cfg.fetcher ?? fetch;
  const res = await fetcher(`${CRUVA_BASE_URL}${path}`, {
    method,
    headers: { "x-api-key": cfg.apiKey, "x-shop-id": cfg.shopId, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(CRUVA_TIMEOUT_MS),
  });
  const text = await res.text();
  if (res.status === 429 && attempt < 3) {
    // Every 429 seen on this account is a per-second burst, never daily exhaustion.
    await throttle(2000 * 2 ** attempt);
    return hit(cfg, path, body, method, attempt + 1);
  }
  if (!res.ok) throw new CruvaHttpError(res.status, path, text);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Cruva ${path} returned non-JSON: ${text.slice(0, 200)}`);
  }
}

function unwrapPage(j: any, context: string): any[] {
  if (Array.isArray(j?.data)) return j.data;
  if (Array.isArray(j?.data?.results)) return j.data.results;
  if (j && typeof j === "object") throw new UnrecognizedEnvelopeError(context, Object.keys(j));
  throw new UnrecognizedEnvelopeError(context, j === null ? ["<null body>"] : [typeof j]);
}

async function pageAll(cfg: ClientConfig, path: string, extra: Record<string, unknown>, cap = 2000): Promise<any[]> {
  const rows: any[] = [];
  const pageSize = 200;
  for (let page = 1; page <= 50; page++) {
    const j = await hit(cfg, path, { ...extra, page_size: pageSize, page_number: page });
    const d = unwrapPage(j, `${path} page ${page}`);
    rows.push(...d);
    if (d.length < pageSize || rows.length >= cap) break;
    await throttle();
  }
  return rows;
}

/** Polite inter-call throttle (~3 req/s limit; the clients here run ~2.5 r/s). */
export const throttle = (ms = 400): Promise<void> => new Promise((r) => setTimeout(r, ms));

// --------------------------------------------------------------------------- //
// Endpoints
// --------------------------------------------------------------------------- //

export async function fetchShopStats(cfg: ClientConfig, window: DateRange, statKeys: string[]): Promise<StatRow[]> {
  const json = await hit(cfg, "/shop/stats", { date_range: window, stats: statKeys, include_charts: true });
  if (!Array.isArray(json?.data?.stats)) {
    throw new UnrecognizedEnvelopeError("POST /shop/stats", json && typeof json === "object" ? Object.keys(json) : [typeof json]);
  }
  const raw: any[] = json.data.stats;
  if (raw.length) requireKeys(raw[0], ["key", "total_count"], "POST /shop/stats row shape");
  return raw.map((r) => ({
    key: str(r.key),
    title: str(r.title),
    total_count: num(r.total_count),
    percent_change: numOrNull(r.percent_change),
    daily_counts: Array.isArray(r.daily_counts)
      ? r.daily_counts.map((d: any) => ({ date: str(d.date).slice(0, 10), count: num(d.count) }))
      : [],
  }));
}

export async function fetchVideos(cfg: ClientConfig, window: DateRange): Promise<VideoRow[]> {
  const rows = await pageAll(cfg, "/timeseries/videos", {
    date_from: window.from,
    date_to: window.to,
    sort_by: "gmv",
    sort_direction: "desc",
  });
  if (rows[0]) requireKeys(rows[0], ["handle", "gmv"], "/timeseries/videos row shape");
  return rows.map((v) => ({
    video_id: str(v.video_id),
    handle: str(v.handle),
    title: str(v.title),
    posted: parsePostTime(v.post_time ?? v.posted_at ?? v.date_posted),
    product_id: strOrNull(v.product_id) ?? strOrNull(v.products?.[0]?.product_id),
    gmv: num(v.gmv),
    views: num(v.views ?? v.view_count),
    units_sold: num(v.units_sold),
    url: strOrNull(v.url) ?? strOrNull(v.video_link) ?? (str(v.handle) && str(v.video_id) ? `https://www.tiktok.com/@${str(v.handle)}/video/${str(v.video_id)}` : null),
  }));
}

export async function fetchAffiliates(cfg: ClientConfig, window: DateRange): Promise<AffiliateRow[]> {
  const rows = await pageAll(cfg, "/timeseries/affiliates", {
    date_from: window.from,
    date_to: window.to,
    sort_by: "gmv",
    sort_direction: "desc",
  }, 4000);
  if (rows[0]) requireKeys(rows[0], ["handle", "gmv", "video_count"], "/timeseries/affiliates row shape");
  return rows.map((a) => ({
    handle: str(a.handle),
    gmv: num(a.gmv),
    views: num(a.views),
    video_count: num(a.video_count),
    is_fast_growing: bool(a.is_fast_growing),
  }));
}

/**
 * Sample funnel. Returns null on a 404 (the route was absent on this account
 * until 2026-09-04 and may be plan-gated elsewhere); throws on envelope drift.
 */
export async function fetchSampleFunnel(cfg: ClientConfig, window: DateRange): Promise<FunnelResult | null> {
  let json: any;
  try {
    json = await hit(cfg, "/affiliate/samples/funnel", { time_from: window.from, time_to: window.to });
  } catch (e) {
    if (e instanceof CruvaHttpError && e.status === 404) return null;
    throw e;
  }
  const d = json?.data ?? json;
  if (!d || typeof d !== "object" || !Array.isArray(d.funnel)) {
    throw new UnrecognizedEnvelopeError("POST /affiliate/samples/funnel", d && typeof d === "object" ? Object.keys(d) : [typeof d]);
  }
  return {
    funnel: d.funnel.map((s: any) => ({
      stage: str(s.stage ?? s.name ?? s.label),
      count: num(s.count),
      pct_of_entry: numOrNull(s.pct_of_entry),
      conversion_from_previous_pct: numOrNull(s.conversion_from_previous_pct),
    })),
    timing: Array.isArray(d.timing)
      ? d.timing.map((t: any) => ({ step: str(t.step ?? t.name ?? t.label), median_days: numOrNull(t.median_days) }))
      : [],
    biggest_bottleneck: strOrNull(typeof d.biggest_bottleneck === "string" ? d.biggest_bottleneck : d.biggest_bottleneck?.stage),
    total_count: num(d.total_count),
  };
}

/** GMV Max shop totals for the window + the prior equal-length window. */
export async function fetchAds(cfg: ClientConfig, window: DateRange): Promise<AdsResult> {
  const json = await hit(cfg, "/ads/campaigns", {
    date_range: window,
    page: 1,
    page_size: 50,
    sort_by: "ad_spend",
    sort_direction: "DESC",
  });
  requireKeys(json && typeof json === "object" ? json : {}, ["data"], "POST /ads/campaigns envelope");
  const d = requireKeys(json.data ?? {}, ["campaigns"], "POST /ads/campaigns data");
  const t = d.totals ?? {};
  const prev = t.prev ?? {};
  const campaigns: any[] = Array.isArray(d.campaigns) ? d.campaigns : [];
  return {
    totals: { ad_spend: num(t.ad_spend), ad_revenue: num(t.ad_revenue), ad_roi: num(t.ad_roi) },
    prev: { ad_spend: num(prev.ad_spend), ad_revenue: num(prev.ad_revenue), ad_roi: num(prev.ad_roi) },
    campaignCount: num(d.total_count) || campaigns.length,
  };
}

export function loadApiKey(envVar = "CRUVA_API_KEY"): string {
  const v = (globalThis as any).Bun?.env?.[envVar] ?? process.env[envVar];
  if (!v) throw new Error(`${envVar} not set (put it in the repo-root .env or pass --api-key-env <VAR>)`);
  return v;
}
