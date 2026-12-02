/**
 * Cruva REST client — affiliate health-score surface (brand-agnostic, self-contained).
 *
 * This engine talks to four Cruva endpoints and nothing else. It imports NOTHING
 * from cruva-automations or any client repo — it is the whole client.
 *
 *   POST /v1/shop/stats           — AUTHORITATIVE windowed totals. HONORS historical
 *                                   date_range, so trailing windows are a real baseline.
 *                                   The request body MUST carry a `stats` array of stat
 *                                   keys — omit it and Cruva returns an empty stat set.
 *                                   Some shops (demo shops) return an empty
 *                                   `data.stats` regardless → that is the Spec-A trigger.
 *   POST /v1/timeseries/affiliates — per-creator STRUCTURE (concentration, up-and-comers,
 *                                   fast-growers, per-creator GMV/GPM). Returns rich rows
 *                                   even on demo shops. Lifetime-ish — the date window is
 *                                   ignored server-side, so never use it for windowed $.
 *   POST /v1/timeseries/videos     — per-video STRUCTURE (top-SKU share, per-video GMV).
 *                                   Windowed via search_params.date_range (spec 2026-11-09).
 *   POST /v1/ads/campaigns         — GMV Max guardrail (active SKUs + spend + paid share).
 *   GET  /v1/shop/sps              — shop performance score (context only, never scored).
 *
 * Auth: x-api-key + x-shop-id (the Cruva internal shop id, NOT the TikTok shop code).
 * Both required; both come from the client config — nothing baked in here.
 *
 * Read-only. No DMs, no mutations.
 */

import { requireKeys, UnrecognizedEnvelopeError } from "./api-guard.ts";
import { readRanked } from "./paging.ts";

export const CRUVA_BASE_URL = "https://api.cruva.com/v1";
export const CRUVA_TIMEOUT_MS = 75_000; // past Cruva's 60 s query ceiling

export type Fetcher = typeof fetch;

export interface DateRange {
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
}

export interface ClientConfig {
  apiKey: string;
  /** Cruva internal shop id (NOT the TikTok shop code). Required. */
  shopId: string;
  fetcher?: Fetcher;
}

// --------------------------------------------------------------------------- //
// Row shapes (only the fields this engine reads; everything else passes through)
// --------------------------------------------------------------------------- //

/** One row of `/shop/stats` — a single windowed KPI total. */
export interface StatRow {
  key: string;
  total_count: number;
  percent_change: number | null;
  title: string;
}

/** One row of `/timeseries/affiliates` — a creator's structural footprint. */
export interface AffiliateRow {
  handle: string;
  gmv: number;
  views: number;
  video_count: number;
  is_fast_growing: boolean;
  /** Cruva-native per-creator efficiency fields, when present (Spec-A efficiency). */
  med_gmv_revenue: number | null;
  avg_gmv_per_view: number | null;
}

/** One row of `/timeseries/videos` — a video's structural footprint. */
export interface VideoRow {
  handle: string;
  product_id: string | null;
  gmv: number;
  ad_spend: number;
}

export interface CampaignRow {
  operation_status: string;
  item_group_ids: string;
  ad_spend: number;
}

export interface CampaignsResult {
  campaigns: CampaignRow[];
  adSpendTotal: number;
}

// --------------------------------------------------------------------------- //
// HTTP
// --------------------------------------------------------------------------- //

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const numOrNull = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v.length ? v : null);
const bool = (v: unknown): boolean => v === true;

async function hit(cfg: ClientConfig, path: string, body?: unknown, method = "POST"): Promise<any> {
  if (!cfg.shopId) throw new Error("cruva-stats: shopId is required (from the client config's cruva_shop_id)");
  if (!cfg.apiKey) throw new Error("cruva-stats: apiKey is required");
  const fetcher = cfg.fetcher ?? fetch;
  // Cruva's query ceiling is 60 s and slow pages run 15-40 s (2026-11-09): retry a 5xx or a
  // client timeout up to 3 times (5 s, 10 s, 20 s; no wait with an injected fetcher).
  const backoff = cfg.fetcher ? 0 : 5000;
  let res!: Response;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetcher(`${CRUVA_BASE_URL}${path}`, {
        method,
        headers: {
          "x-api-key": cfg.apiKey,
          "x-shop-id": cfg.shopId,
          "Content-Type": "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(CRUVA_TIMEOUT_MS),
      });
    } catch (e) {
      if ((e as Error)?.name === "TimeoutError" && attempt < 3) { await new Promise((r) => setTimeout(r, backoff * 2 ** attempt)); continue; }
      throw e;
    }
    if (res.status >= 500 && attempt < 3) { await res.body?.cancel?.().catch(() => {}); await new Promise((r) => setTimeout(r, backoff * 2 ** attempt)); continue; }
    break;
  }
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Cruva ${path} HTTP ${res.status} ${res.statusText}: ${text.slice(0, 400)}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Cruva ${path} returned non-JSON: ${text.slice(0, 200)}`);
  }
}

/**
 * Pull one page's rows out of whichever envelope came back.
 *
 * Returns `[]` for a recognized key holding an empty array (end of pages).
 * Throws when no recognized key is present anywhere — see the call site for
 * why that distinction matters.
 */
function unwrapPage(j: any, context: string): any[] {
  if (Array.isArray(j?.data)) return j.data;
  if (Array.isArray(j?.data?.results)) return j.data.results;
  if (j && typeof j === "object") {
    throw new UnrecognizedEnvelopeError(context, Object.keys(j));
  }
  throw new UnrecognizedEnvelopeError(context, j === null ? ["<null body>"] : [typeof j]);
}

/**
 * Read a ranked timeseries roster from the top, 1,000 rows a request, until a short page, the cap or
 * `until` (lib/paging.ts). The endpoints give no count and no band filter, and 1,000 a page returned
 * the same GMV-bearing rows as smaller pages on a production shop (probed 2026-12-01), so a
 * 4,000-row roster is four requests, not twenty. ~400 ms between requests (rate limit ~3 req/s).
 */
async function pageAll(
  cfg: ClientConfig,
  path: string,
  extra: Record<string, unknown>,
  cap = 4000,
  until?: (batch: any[]) => boolean,
): Promise<any[]> {
  const { rows, report } = await readRanked<any>(path, {
    maxRows: cap,
    pauseMs: 0,
    stopWhen: until,
    async page(page, pageSize) {
      if (page > 1) await new Promise((r) => setTimeout(r, 400));
      const j = await hit(cfg, path, { ...extra, page_size: pageSize, page_number: page });
      // A recognized key holding an empty array ends the read, which is legitimate. An envelope with
      // NO recognized key is drift and must throw: silently yielding `[]` here would stop at page 1
      // and score the shop on an empty roster instead of erroring.
      return unwrapPage(j, `${path} page ${page}`);
    },
  });
  if (report.deep) console.warn(`  WARNING ranked read past a slice (no count or band on this endpoint): ${report.deep}`);
  return rows;
}

/** Polite inter-call throttle for sequential window pulls (~3 req/s limit). */
export const throttle = (ms = 400): Promise<void> => new Promise((r) => setTimeout(r, ms));

// --------------------------------------------------------------------------- //
// Endpoints
// --------------------------------------------------------------------------- //

/**
 * Windowed shop stats. The `stats` array is REQUIRED — Cruva returns an empty
 * `data.stats` if you omit it. An empty return on a shop that WAS given a stats
 * array is the Spec-A (structural fallback) trigger, surfaced verbatim by the caller.
 */
export async function fetchShopStats(
  cfg: ClientConfig,
  window: DateRange,
  statKeys: string[],
): Promise<StatRow[]> {
  const json = await hit(cfg, "/shop/stats", { date_range: window, stats: statKeys });
  // `data.stats` present-but-empty is the Spec-A signal the caller handles.
  // `data.stats` ABSENT is a different thing — the envelope changed — and must
  // not masquerade as Spec-A.
  if (!Array.isArray(json?.data?.stats)) {
    throw new UnrecognizedEnvelopeError(
      "POST /shop/stats",
      json && typeof json === "object" ? Object.keys(json) : [typeof json]
    );
  }
  const raw: any[] = json.data.stats;
  // This is the exact Spec-A trigger this file's own docstring warns about —
  // an explicit stats[] request returning zero rows is drift/degradation, not
  // a legitimate answer. The caller (Spec-A fallback logic) still needs to see
  // this as a distinct signal, so guard at the row-shape level rather than here:
  if (raw.length) requireKeys(raw[0], ["key", "total_count"], "POST /shop/stats row shape");
  return raw.map((r) => ({
    key: str(r.key),
    total_count: num(r.total_count),
    percent_change: numOrNull(r.percent_change),
    title: str(r.title),
  }));
}

export async function fetchAffiliates(cfg: ClientConfig, window: DateRange): Promise<AffiliateRow[]> {
  const rows = await pageAll(cfg, "/timeseries/affiliates", {
    date_from: window.from,
    date_to: window.to,
    sort_by: "gmv",
    sort_direction: "desc",
  });
  // Row-0 only: a whole-response rename hits the first row, while a
  // legitimately-absent field on row 400 must not fail the run. These three
  // feed the concentration, activation and key-man pillars — str()/num()
  // default them to ""/0, so a rename would score the shop on a roster of
  // blank-handled, zero-GMV creators instead of erroring.
  if (rows[0]) {
    requireKeys(rows[0], ["handle", "gmv", "video_count"], "/timeseries/affiliates row shape");
  }
  return rows.map((a) => ({
    handle: str(a.handle),
    gmv: num(a.gmv),
    views: num(a.views),
    video_count: num(a.video_count),
    is_fast_growing: bool(a.is_fast_growing),
    med_gmv_revenue: numOrNull(a.med_gmv_revenue),
    avg_gmv_per_view: numOrNull(a.avg_gmv_per_view),
  }));
}

export async function fetchVideos(cfg: ClientConfig, window: DateRange): Promise<VideoRow[]> {
  // Body per the Cruva spec (2026-11-09): filters inside search_params. The top-level
  // date_from/date_to we used to send were ignored, which is why this read as lifetime.
  const earning = (v: any) => num(v.gmv) > 0;
  const read = await pageAll(cfg, "/timeseries/videos", {
    search_params: { date_range: { from: window.from, to: window.to }, sort_by: "gmv", sort_direction: "DESC" },
  }, 2000, (batch) => batch.some((v) => !earning(v)));
  // GMV-sorted, so the read stops at the first zero-GMV row: every use of these rows is GMV-weighted.
  // The read used to be 200 rows a request and ended with the request that held the first video
  // without sales. Cut at that same 200-row mark, so the rows are the ones the score always had.
  const firstIdle = read.findIndex((v) => !earning(v));
  const rows = firstIdle < 0 ? read : read.slice(0, Math.ceil((firstIdle + 1) / 200) * 200);
  // Row-0 only, same rationale as fetchAffiliates. `gmv` feeds the top-SKU
  // share pillar; `handle` joins videos back to creators. `product_id` is
  // deliberately NOT asserted — it has a documented `products[0]` fallback.
  if (rows[0]) {
    requireKeys(rows[0], ["handle", "gmv"], "/timeseries/videos row shape");
  }
  return rows.map((v) => ({
    handle: str(v.handle),
    product_id: strOrNull(v.product_id) ?? strOrNull(v.products?.[0]?.product_id),
    gmv: num(v.gmv),
    ad_spend: num(v.ad_spend),
  }));
}

/** GMV Max campaigns for the window — used only for the paid-attribution guardrail. */
export async function fetchCampaigns(cfg: ClientConfig, window: DateRange): Promise<CampaignsResult> {
  const json = await hit(cfg, "/ads/campaigns", {
    date_range: window,
    page: 1,
    page_size: 200,
    sort_by: "ad_spend",
    sort_direction: "DESC",
  });
  // `campaigns: []` is legitimate (a shop running no GMV Max). `data` or
  // `campaigns` ABSENT is drift — collapsing either to `{}`/`[]` would report
  // zero paid spend for a shop that may be spending heavily.
  requireKeys(
    json && typeof json === "object" ? json : {},
    ["data"],
    "POST /ads/campaigns envelope"
  );
  const d = requireKeys(json.data ?? {}, ["campaigns"], "POST /ads/campaigns data");
  const campaignRows: any[] = Array.isArray(d.campaigns) ? d.campaigns : [];
  if (campaignRows[0]) {
    requireKeys(campaignRows[0], ["operation_status", "ad_spend"], "POST /ads/campaigns row shape");
  }
  const campaigns: CampaignRow[] = campaignRows.map((c: any) => ({
    operation_status: str(c.operation_status),
    item_group_ids: str(c.item_group_ids),
    ad_spend: num(c.ad_spend),
  }));
  const adSpendTotal = num(d.totals?.ad_spend) || campaigns.reduce((s, c) => s + c.ad_spend, 0);
  return { campaigns, adSpendTotal };
}

/**
 * Shop performance score (0–5), shown as hero context only — never scored.
 * Returns null when the surface is absent or returns 0/nothing useful.
 */
export async function fetchSps(cfg: ClientConfig): Promise<number | null> {
  const json = await hit(cfg, "/shop/sps", undefined, "GET");
  // "SPS legitimately unset" (TikTok hasn't assigned one yet, per this file's
  // own docstring) and "the `sps` field was renamed/dropped" both currently
  // read as null here. Distinguish them: a response object with no `sps` key
  // at all is drift, not the documented not-yet-assigned case.
  const data = json?.data;
  if (data && typeof data === "object" && !("sps" in data)) {
    requireKeys(data, ["sps"], "GET /shop/sps response shape");
  }
  const sps = numOrNull(data?.sps);
  return sps ? sps : null;
}
