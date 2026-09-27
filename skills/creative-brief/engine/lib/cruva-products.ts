/**
 * Cruva REST client — top-selling products in a rolling window.
 *
 * Endpoint: POST /v1/timeseries/products (standard tier, API-only gap)
 *   - Returns per-product performance for a custom date range.
 *   - GMV is broken into affiliate / video / live / shop-tab; we sum-pick the
 *     total field defensively.
 *
 * Used by `scripts/winning-dna.ts` to auto-pick which products to analyze
 * when the caller doesn't pass --product <slug>.
 *
 * Auth pattern matches `lib/cruva.ts` (x-api-key + x-shop-id).
 */

import { SchemaDriftError, UnrecognizedEnvelopeError } from "./api-guard.ts";

export const CRUVA_BASE_URL = "https://api.cruva.com/v1";
export const CRUVA_PRODUCTS_PATH = "/timeseries/products";
export const CRUVA_TIMEOUT_MS = 30_000;

export type Fetcher = typeof fetch;

export interface CruvaProductRow {
  productId: string;
  productName: string | null;
  gmv: number;
  units: number | null;
  views: number | null;
  affiliateGmv: number | null;
  videoGmv: number | null;
  liveGmv: number | null;
  shopTabGmv: number | null;
  price: number | null;
}

export interface TopProductsArgs {
  apiKey: string;
  shopId: string;
  windowDays: number;
  limit: number;
  metric: "gmv" | "units" | "views";
  now?: Date;
  fetcher?: Fetcher;
}

interface CruvaProductsListBody {
  date_from: string;
  date_to: string;
  page_size: number;
  page_number: number;
  sort_by: string;
  sort_direction: "desc" | "asc";
}

export function buildProductsBody(args: {
  windowDays: number;
  limit: number;
  metric: "gmv" | "units" | "views";
  now: Date;
}): CruvaProductsListBody {
  const end = args.now;
  const start = new Date(end.getTime() - args.windowDays * 24 * 60 * 60 * 1000);
  return {
    date_from: start.toISOString().slice(0, 10),
    date_to: end.toISOString().slice(0, 10),
    page_size: args.limit,
    page_number: 1,
    sort_by: args.metric,
    sort_direction: "desc",
  };
}

export async function fetchTopProducts(args: TopProductsArgs): Promise<CruvaProductRow[]> {
  const fetcher = args.fetcher ?? fetch;
  const body = buildProductsBody({
    windowDays: args.windowDays,
    limit: args.limit,
    metric: args.metric,
    now: args.now ?? new Date(),
  });

  const res = await fetcher(`${CRUVA_BASE_URL}${CRUVA_PRODUCTS_PATH}`, {
    method: "POST",
    headers: {
      "x-api-key": args.apiKey,
      "x-shop-id": args.shopId,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(CRUVA_TIMEOUT_MS),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(
      `Cruva ${CRUVA_PRODUCTS_PATH} HTTP ${res.status} ${res.statusText}: ${text.slice(0, 500)}`,
    );
  }

  let parsed: unknown = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Cruva returned non-JSON: ${text.slice(0, 300)}`);
  }

  const rows = unwrapRows(parsed);
  if (rows[0]) requireProductRowShape(rows[0]);
  return rows.slice(0, args.limit).map(normalizeProduct);
}

/**
 * Row-shape guard, checked on row 0 only — a whole-response rename hits the
 * first row, while a legitimately-absent field on row 47 must not fail the run.
 *
 * Mirrors this file's multi-candidate philosophy (see normalizeProduct): it
 * throws only when NONE of a field's known aliases is present, which means the
 * envelope itself is unrecognized rather than one alias being out of fashion.
 * These two fields matter because normalizeProduct silently defaults them —
 * productId to the string "unknown" and gmv to 0 — so a rename would rank every
 * product at zero GMV under a single "unknown" id instead of erroring.
 */
function requireProductRowShape(row: Record<string, unknown>): void {
  const idCandidates = ["product_id", "productId", "id", "sku_id"];
  const gmvCandidates = ["gmv", "total_gmv", "gmv_total"];
  for (const [field, candidates] of [
    ["product id", idCandidates],
    ["gmv", gmvCandidates],
  ] as const) {
    if (!candidates.some((k) => row[k] !== undefined)) {
      throw new SchemaDriftError(
        `${CRUVA_PRODUCTS_PATH} row shape`,
        `no ${field} key present — none of [${candidates.join(", ")}] was found on the row`
      );
    }
  }
}

// --------------------------------------------------------------------------- //
// Row extraction (defensive — Cruva field names not formally documented)
// --------------------------------------------------------------------------- //

const ROW_KEYS = ["data", "results", "products", "items", "list"] as const;

/**
 * A recognized key holding an EMPTY array is a legitimate answer (a window
 * with no product sales) and returns `[]`. Only an envelope with NO recognized
 * row key anywhere is drift — that throws, rather than degrading to `[]` and
 * letting a reshaped response read downstream as "this shop sold nothing."
 */
function unwrapRows(body: unknown, context = CRUVA_PRODUCTS_PATH): Record<string, unknown>[] {
  if (Array.isArray(body)) return body.filter(isObject);
  if (!isObject(body)) {
    throw new UnrecognizedEnvelopeError(context, body === null ? ["<null body>"] : [typeof body]);
  }
  for (const k of ROW_KEYS) {
    const v = body[k];
    if (Array.isArray(v)) return v.filter(isObject);
  }
  for (const k of ROW_KEYS) {
    const v = body[k];
    if (isObject(v)) {
      for (const k2 of ROW_KEYS) {
        const inner = v[k2];
        if (Array.isArray(inner)) return inner.filter(isObject);
      }
    }
  }
  throw new UnrecognizedEnvelopeError(context, Object.keys(body));
}

function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function pickString(row: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const k of keys) {
    const v = row[k];
    if (typeof v === "string" && v.length > 0) return v;
  }
  return null;
}

function pickNumber(row: Record<string, unknown>, keys: readonly string[]): number {
  for (const k of keys) {
    const v = row[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string") {
      const n = Number(v);
      if (Number.isFinite(n)) return n;
    }
  }
  return 0;
}

function pickNumberOrNull(
  row: Record<string, unknown>,
  keys: readonly string[],
): number | null {
  for (const k of keys) {
    const v = row[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string") {
      const n = Number(v);
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

export function normalizeProduct(row: Record<string, unknown>): CruvaProductRow {
  return {
    productId:
      pickString(row, ["product_id", "productId", "id", "sku_id"]) ?? "unknown",
    productName: pickString(row, [
      "product_name",
      "productName",
      "name",
      "title",
    ]),
    gmv: pickNumber(row, ["gmv", "total_gmv", "gmv_total"]),
    units: pickNumberOrNull(row, ["units_sold", "units", "unitsSold"]),
    views: pickNumberOrNull(row, [
      "views",
      "view_count",
      "play_count",
      "shop_tab_impressions",
    ]),
    affiliateGmv: pickNumberOrNull(row, [
      "affiliate_gmv",
      "affiliateGmv",
      "gmv_affiliate",
    ]),
    videoGmv: pickNumberOrNull(row, ["video_gmv", "videoGmv", "gmv_video"]),
    liveGmv: pickNumberOrNull(row, ["live_gmv", "liveGmv", "gmv_live"]),
    shopTabGmv: pickNumberOrNull(row, [
      "shop_tab_gmv",
      "shopTabGmv",
      "gmv_shop_tab",
    ]),
    price: pickNumberOrNull(row, ["price", "avg_price", "avgPrice"]),
  };
}
