/**
 * Cruva REST client for the weekly client report (brand-agnostic, self-contained).
 *
 * postJson / hit / throttle are copied from the biweekly deck's cruva-deck.ts.
 * Imports NOTHING from outside this engine folder.
 *
 *   POST /v1/shop/stats               AUTHORITATIVE windowed totals. `stats[]` is
 *                                     REQUIRED; an unknown key 400s the whole call.
 *                                     Each row carries `percent_change`, the
 *                                     vendor's own delta against the equal-length
 *                                     prior window.
 *   POST /v1/affiliate/samples/funnel Five stages (requested, approved, shipped,
 *                                     delivered, posted). time_from / time_to DO
 *                                     bind (live 2026-09-24: 1017 vs 793 for two
 *                                     adjacent weeks, dates echoed back). On a 404
 *                                     the engine falls back to counting
 *                                     /affiliate/samples/list rows.
 *   POST /v1/timeseries/videos        Per-video rows. The server IGNORES the date
 *                                     window (live 2026-09-24: identical rows for a
 *                                     June and a September window) and paging is a
 *                                     no-op, so page_size is the row cap. The
 *                                     caller filters on post_time.
 *
 * Auth: x-api-key + x-shop-id (the vendor's internal shop id). Read-only.
 */

import { requireKeys, UnrecognizedEnvelopeError } from "./api-guard.ts";
import { inRange, parsePostTime, type DateRange } from "./windows.ts";

export const CRUVA_BASE_URL = "https://api.cruva.com/v1";
export const CRUVA_TIMEOUT_MS = 45_000;

export type Fetcher = typeof fetch;

export interface ClientConfig {
  apiKey: string;
  shopId: string;
  fetcher?: Fetcher;
  /** Inter-call pause, ms. Tests pass 0. */
  throttleMs?: number;
}

export interface StatRow {
  key: string;
  title: string;
  total_count: number;
  percent_change: number | null;
}

export interface FunnelStage {
  stage: string;
  label: string;
  count: number;
}

export interface FunnelTiming { step: string; label: string; median_days: number | null }

export interface FunnelResult {
  /** "funnel" = /affiliate/samples/funnel; "list" = the 404 fallback count. */
  source: "funnel" | "list";
  stages: FunnelStage[];
  timing: FunnelTiming[];
  bottleneck: string | null;
  total_count: number;
  /** Open requests by status (To Review, Content Pending, ...). */
  by_status: { status: string; count: number; is_open: boolean }[];
}

export interface VideoRow {
  video_id: string;
  handle: string;
  title: string;
  posted: string | null;
  gmv: number;
  views: number;
  units_sold: number;
  ad_spend: number;
  url: string | null;
}

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v.length ? v : null);

export class CruvaHttpError extends Error {
  constructor(public readonly status: number, public readonly path: string, body: string) {
    super(`Cruva ${path} HTTP ${status}: ${body.slice(0, 400)}`);
    this.name = "CruvaHttpError";
  }
}

/** Polite inter-call throttle (~3 req/s limit; the clients here run ~2.5 r/s). */
export const throttle = (ms = 400): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Public POST. Same headers, same 429 backoff. */
export async function postJson(cfg: ClientConfig, path: string, body: unknown): Promise<any> {
  return hit(cfg, path, body, "POST");
}

async function hit(cfg: ClientConfig, path: string, body?: unknown, method = "POST", attempt = 0): Promise<any> {
  if (!cfg.shopId) throw new Error("cruva-weekly: shopId is required (from the client config's cruva_shop_id)");
  if (!cfg.apiKey) throw new Error("cruva-weekly: apiKey is required");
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
    await throttle(cfg.throttleMs === 0 ? 0 : 2000 * 2 ** attempt);
    return hit(cfg, path, body, method, attempt + 1);
  }
  if (!res.ok) throw new CruvaHttpError(res.status, path, text);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Cruva ${path} returned non-JSON: ${text.slice(0, 200)}`);
  }
}

const keysOf = (j: unknown): string[] => (j && typeof j === "object" ? Object.keys(j) : [j === null ? "<null body>" : typeof j]);

// --------------------------------------------------------------------------- //
// Endpoints
// --------------------------------------------------------------------------- //

export async function fetchShopStats(cfg: ClientConfig, window: DateRange, statKeys: string[]): Promise<StatRow[]> {
  const json = await hit(cfg, "/shop/stats", { date_range: window, stats: statKeys });
  if (!Array.isArray(json?.data?.stats)) throw new UnrecognizedEnvelopeError("POST /shop/stats", keysOf(json));
  const raw: any[] = json.data.stats;
  for (const r of raw) requireKeys(r, ["key", "total_count"], "POST /shop/stats row shape");
  const rows = raw.map((r) => ({
    key: str(r.key),
    title: str(r.title),
    total_count: num(r.total_count),
    percent_change: numOrNull(r.percent_change),
  }));
  const missing = statKeys.filter((k) => !rows.some((r) => r.key === k));
  if (missing.length) throw new UnrecognizedEnvelopeError(`POST /shop/stats (requested keys absent: ${missing.join(", ")})`, rows.map((r) => r.key));
  return rows;
}

/** Sample funnel for one window. 404 → count /affiliate/samples/list rows instead. */
export async function fetchSampleFunnel(cfg: ClientConfig, window: DateRange): Promise<FunnelResult> {
  let json: any;
  try {
    json = await hit(cfg, "/affiliate/samples/funnel", { time_from: window.from, time_to: window.to });
  } catch (e) {
    if (e instanceof CruvaHttpError && e.status === 404) return fetchFunnelFromList(cfg, window);
    throw e;
  }
  const d = json?.data ?? json;
  if (!d || typeof d !== "object" || !Array.isArray(d.funnel)) {
    throw new UnrecognizedEnvelopeError("POST /affiliate/samples/funnel", keysOf(d));
  }
  for (const s of d.funnel) requireKeys(s, ["stage", "count"], "POST /affiliate/samples/funnel stage shape");
  return {
    source: "funnel",
    stages: d.funnel.map((s: any) => ({ stage: str(s.stage), label: str(s.label) || str(s.stage), count: num(s.count) })),
    timing: Array.isArray(d.timing)
      ? d.timing.map((t: any) => ({ step: str(t.step), label: str(t.label) || str(t.step), median_days: numOrNull(t.median_days) }))
      : [],
    bottleneck: strOrNull(typeof d.biggest_bottleneck === "string" ? d.biggest_bottleneck : d.biggest_bottleneck?.label ?? d.biggest_bottleneck?.stage),
    total_count: num(d.total_count),
    by_status: Array.isArray(d.by_status)
      ? d.by_status.map((b: any) => ({ status: str(b.status), count: num(b.count), is_open: b.is_open === true }))
      : [],
  };
}

/**
 * 404 fallback. Pages /affiliate/samples/list and counts the requests whose
 * request `timestamp` falls in the window, staged by which milestone dates are
 * set. UNPROVEN LIVE (the funnel route answers 200 on every shop probed so far);
 * the method block says which source was used.
 */
export async function fetchFunnelFromList(cfg: ClientConfig, window: DateRange, maxPages = 20): Promise<FunnelResult> {
  const rows: any[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const j = await hit(cfg, "/affiliate/samples/list", { page, page_size: 100 });
    const res = j?.data?.results ?? j?.data;
    if (!Array.isArray(res)) throw new UnrecognizedEnvelopeError("POST /affiliate/samples/list", keysOf(j?.data ?? j));
    rows.push(...res);
    if (!j?.data?.has_more || res.length === 0) break;
    await throttle(cfg.throttleMs ?? 400);
  }
  if (rows[0]) requireKeys(rows[0], ["status", "timestamp"], "POST /affiliate/samples/list row shape");
  const inWin = rows.filter((r) => inRange(str(r.timestamp).slice(0, 10), window));
  const has = (r: any, k: string) => typeof r[k] === "string" && r[k].length > 0;
  const count = (k: string) => inWin.filter((r) => has(r, k)).length;
  const byStatus = new Map<string, number>();
  for (const r of inWin) byStatus.set(str(r.status), (byStatus.get(str(r.status)) ?? 0) + 1);
  return {
    source: "list",
    stages: [
      { stage: "requested", label: "Requested", count: inWin.length },
      { stage: "approved", label: "Approved", count: count("sample_approved") },
      { stage: "shipped", label: "Shipped", count: count("sample_shipped") },
      { stage: "delivered", label: "Delivered", count: count("sample_received") },
      { stage: "posted", label: "Posted", count: count("sample_posted") },
    ],
    timing: [],
    bottleneck: null,
    total_count: inWin.length,
    by_status: [...byStatus.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([status, n]) => ({ status, count: n, is_open: false })),
  };
}

/** The top `pageSize` videos by GMV. Window is ignored server-side; see header. */
export async function fetchTopVideos(cfg: ClientConfig, window: DateRange, pageSize = 100): Promise<VideoRow[]> {
  const j = await hit(cfg, "/timeseries/videos", {
    date_from: window.from,
    date_to: window.to,
    sort_by: "gmv",
    sort_direction: "desc",
    page_size: pageSize,
    page_number: 1,
  });
  const rows = Array.isArray(j?.data) ? j.data : Array.isArray(j?.data?.results) ? j.data.results : null;
  if (!rows) throw new UnrecognizedEnvelopeError("POST /timeseries/videos", keysOf(j));
  for (const v of rows) requireKeys(v, ["handle", "gmv", "views", "post_time"], "POST /timeseries/videos row shape");
  return rows.map((v: any) => ({
    video_id: str(v.video_id),
    handle: str(v.handle),
    title: str(v.title),
    posted: parsePostTime(v.post_time),
    gmv: num(v.gmv),
    views: num(v.views),
    units_sold: num(v.units_sold),
    ad_spend: num(v.ad_spend),
    url: strOrNull(v.video_link) ?? strOrNull(v.url),
  }));
}

export function loadApiKey(envVar = "CRUVA_API_KEY"): string {
  const v = (globalThis as any).Bun?.env?.[envVar] ?? process.env[envVar];
  if (!v) throw new Error(`${envVar} not set (put it in the repo-root .env or pass --api-key-env <VAR>)`);
  return v;
}
