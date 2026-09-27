/**
 * Cruva REST client for the competitive gap analysis (brand-agnostic, self-contained).
 *
 * Lifted from skills/biweekly-client-deck/engine/lib/cruva-deck.ts (HTTP, throttle,
 * /shop/stats, /affiliate/samples/funnel) plus a POST /shop/products reader modelled
 * on skills/creative-brief/engine/lib/cruva-shop-products.ts. Imports nothing from
 * outside this engine folder.
 *
 *   POST /v1/shop/stats               AUTHORITATIVE windowed totals. `stats[]` is
 *                                     REQUIRED (empty without it). An unknown key
 *                                     400s the whole call.
 *   POST /v1/shop/products            the shop's own listings: price, units_sold
 *                                     (LIFETIME), status. No gmv field, and
 *                                     `sort_by` accepts only price | units_sold.
 *   POST /v1/affiliate/samples/funnel stage counts (requested → posted). Absent on
 *                                     some accounts (404 → null).
 *
 * Auth: x-api-key + x-shop-id (Cruva's internal shop id). Read-only. The shared
 * ~3 req/s burst limit is handled by throttle() between calls and a 429 backoff.
 */

import { expectNonEmpty, requireKeys, UnrecognizedEnvelopeError } from "./api-guard.ts";
import type { DateRange } from "./windows.ts";

export const CRUVA_BASE_URL = "https://api.cruva.com/v1";
export const CRUVA_TIMEOUT_MS = 45_000;

export type Fetcher = typeof fetch;

export interface ClientConfig {
  apiKey: string;
  shopId: string;
  fetcher?: Fetcher;
  /** Override for tests (ms); defaults to the real backoff. */
  backoffMs?: number;
}

export interface StatRow {
  key: string;
  title: string;
  total_count: number;
  percent_change: number | null;
}

export interface FunnelStage {
  stage: string;
  count: number;
  pct_of_entry: number | null;
  conversion_from_previous_pct: number | null;
}

export interface FunnelResult {
  funnel: FunnelStage[];
  biggest_bottleneck: string | null;
  total_count: number;
}

export interface ShopProduct {
  product_id: string;
  product_name: string;
  price: number;
  /** Lifetime units, per the endpoint. */
  units_sold: number;
  /** 1 = live in the shop, 0 = not. Kept raw. */
  status: number | null;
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

/** Polite inter-call throttle (~3 req/s limit; this engine runs ~2.5 r/s). */
export const throttle = (ms = 400): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** POST with the shop headers and a 429 backoff. Shared by the intelligence module. */
export async function postJson(cfg: ClientConfig, path: string, body: unknown, attempt = 0): Promise<any> {
  if (!cfg.shopId) throw new Error("cruva-gap: shopId is required (from the client config's cruva_shop_id)");
  if (!cfg.apiKey) throw new Error("cruva-gap: apiKey is required");
  const fetcher = cfg.fetcher ?? fetch;
  const res = await fetcher(`${CRUVA_BASE_URL}${path}`, {
    method: "POST",
    headers: { "x-api-key": cfg.apiKey, "x-shop-id": cfg.shopId, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(CRUVA_TIMEOUT_MS),
  });
  const text = await res.text();
  if (res.status === 429 && attempt < 3) {
    // Every 429 seen on this account is a per-second burst, never daily exhaustion.
    await throttle((cfg.backoffMs ?? 2000) * 2 ** attempt);
    return postJson(cfg, path, body, attempt + 1);
  }
  if (!res.ok) throw new CruvaHttpError(res.status, path, text);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Cruva ${path} returned non-JSON: ${text.slice(0, 200)}`);
  }
}

export async function fetchShopStats(cfg: ClientConfig, window: DateRange, statKeys: string[]): Promise<StatRow[]> {
  const json = await postJson(cfg, "/shop/stats", { date_range: window, stats: statKeys });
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
  }));
}

/**
 * Sample funnel. Returns null on a 404 (the route was absent on this account
 * until 2026-09-04 and may be plan-gated elsewhere); throws on envelope drift.
 */
export async function fetchSampleFunnel(cfg: ClientConfig, window: DateRange): Promise<FunnelResult | null> {
  let json: any;
  try {
    json = await postJson(cfg, "/affiliate/samples/funnel", { time_from: window.from, time_to: window.to });
  } catch (e) {
    if (e instanceof CruvaHttpError && e.status === 404) return null;
    throw e;
  }
  const d = json?.data ?? json;
  if (!d || typeof d !== "object" || !Array.isArray(d.funnel)) {
    throw new UnrecognizedEnvelopeError("POST /affiliate/samples/funnel", d && typeof d === "object" ? Object.keys(d) : [typeof d]);
  }
  if (d.funnel[0]) requireKeys(d.funnel[0], ["stage", "count"], "POST /affiliate/samples/funnel stage shape");
  return {
    funnel: d.funnel.map((s: any) => ({
      stage: str(s.stage ?? s.name ?? s.label),
      count: num(s.count),
      pct_of_entry: numOrNull(s.pct_of_entry),
      conversion_from_previous_pct: numOrNull(s.conversion_from_previous_pct),
    })),
    biggest_bottleneck: strOrNull(typeof d.biggest_bottleneck === "string" ? d.biggest_bottleneck : d.biggest_bottleneck?.stage),
    total_count: num(d.total_count),
  };
}

const PRODUCT_ROW_KEYS = ["data", "results", "products", "items", "list"] as const;

/** Unwrap /shop/products. A recognized key holding [] is empty; no recognized key is drift. */
export function unwrapProducts(body: unknown): Record<string, unknown>[] {
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  if (Array.isArray(body)) return body.filter(isObj);
  if (isObj(body)) {
    for (const k of PRODUCT_ROW_KEYS) {
      const v = body[k];
      if (Array.isArray(v)) return v.filter(isObj);
    }
    throw new UnrecognizedEnvelopeError("POST /shop/products", Object.keys(body));
  }
  throw new UnrecognizedEnvelopeError("POST /shop/products", body === null ? ["<null body>"] : [typeof body]);
}

/**
 * The shop's own listings, best-selling first. POST (the gap engine's documented
 * route); `sort_by: "gmv"` 400s here, so it sorts by units. Pagination is a no-op on
 * this route, so `page_size` 100 is the cap. An empty catalogue for a live shop is
 * treated as drift (expectNonEmpty), never as "sells nothing".
 */
export async function fetchShopProducts(cfg: ClientConfig): Promise<ShopProduct[]> {
  const json = await postJson(cfg, "/shop/products", { page_size: 100, sort_by: "units_sold" });
  const rows = expectNonEmpty(unwrapProducts(json), "POST /shop/products response");
  requireKeys(rows[0]!, ["product_id", "price", "units_sold"], "POST /shop/products row shape");
  return rows
    .map((r) => ({
      product_id: str(r.product_id ?? r.id),
      product_name: str(r.product_name ?? r.title ?? r.name),
      price: num(r.price),
      units_sold: num(r.units_sold),
      status: numOrNull(r.status),
    }))
    .filter((p) => p.product_id !== "");
}

export function loadApiKey(envVar = "CRUVA_API_KEY"): string {
  const v = (globalThis as any).Bun?.env?.[envVar] ?? process.env[envVar];
  if (!v) throw new Error(`${envVar} not set (put it in the repo-root .env or pass --api-key-env <VAR>)`);
  return v;
}
