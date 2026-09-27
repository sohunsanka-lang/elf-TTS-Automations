// lib/cruva-shop-products.ts — a shop's OWN product catalogue.
//
// Endpoint: GET /v1/shop/products (standard tier). Returns the shop's own SKUs with
// `product_id`, `product_name`, `price`, `units_sold`, `status`, `stock`, `is_open_plan`.
//
// WHY THIS EXISTS — replaces `POST /timeseries/products` for product resolution.
// `/timeseries/products` is broken server-side: it 400s with "date_range.from and
// date_range.to are required" no matter what body shape you send (flat date_from/date_to,
// nested date_range{from,to}, ISO datetimes, start/end, dotted keys — all rejected
// identically). Independently confirmed against two shops and documented in the
// repo since 2026-05-21. Verified still broken 2026-07-29.
//
// `/shop/products` has no GMV field, which is fine: product RESOLUTION only needs
// name -> id, and real per-product GMV is better derived by aggregating the videos rows
// (which carry `gmv` and `product_id`) than by any price x units_sold proxy.
//
// Self-contained: node builtins + fetch only. READ-ONLY.

import { expectNonEmpty, UnrecognizedEnvelopeError } from "./api-guard.ts";

export const CRUVA_BASE_URL = "https://api.cruva.com/v1";
export const CRUVA_SHOP_PRODUCTS_PATH = "/shop/products";

export type Fetcher = typeof fetch;

export interface ShopProduct {
  productId: string;
  productName: string;
  price: number;
  unitsSold: number;
  /** Cruva's numeric status. 1 = live in the shop; 0 = not. Kept raw — don't over-read it. */
  status: number | null;
  stock: number | null;
  isOpenPlan: boolean;
}

export interface ShopProductsArgs {
  apiKey: string;
  shopId: string;
  fetcher?: Fetcher;
}

const ROW_KEYS = ["data", "results", "products", "items", "list"] as const;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Cruva's envelope varies by endpoint — try the known wrappers before giving up.
 *
 * A recognized key holding an EMPTY array returns `[]` (the caller's
 * expectNonEmpty decides whether empty is acceptable for that call). Only an
 * envelope with NO recognized row key anywhere is drift, and that throws.
 */
function unwrapRows(body: unknown, context = CRUVA_SHOP_PRODUCTS_PATH): Record<string, unknown>[] {
  if (Array.isArray(body)) return body.filter(isObject);
  if (isObject(body)) {
    for (const k of ROW_KEYS) {
      const v = body[k];
      if (Array.isArray(v)) return v.filter(isObject);
    }
    throw new UnrecognizedEnvelopeError(context, Object.keys(body));
  }
  throw new UnrecognizedEnvelopeError(context, body === null ? ["<null body>"] : [typeof body]);
}

function num(r: Record<string, unknown>, keys: string[]): number {
  for (const k of keys) {
    const v = r[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  }
  return 0;
}

function str(r: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) {
    const v = r[k];
    if (typeof v === "string" && v.trim() !== "") return v;
  }
  return "";
}

function normalize(r: Record<string, unknown>): ShopProduct {
  const rawStatus = r["status"];
  const rawStock = r["stock"];
  return {
    productId: str(r, ["product_id", "id", "productId"]),
    productName: str(r, ["product_name", "title", "product_title", "name", "productName"]),
    price: num(r, ["price", "price_usd"]),
    unitsSold: num(r, ["units_sold", "unitsSold"]),
    status: typeof rawStatus === "number" ? rawStatus : null,
    stock: typeof rawStock === "number" ? rawStock : null,
    isOpenPlan: r["is_open_plan"] === true,
  };
}

/**
 * Fetch the shop's own product catalogue. READ-ONLY.
 * Throws on a non-2xx — an unreadable catalogue is a hard stop, because every
 * downstream step needs a real product id and guessing one is not an option.
 */
export async function fetchShopProducts(args: ShopProductsArgs): Promise<ShopProduct[]> {
  const doFetch = args.fetcher ?? fetch;
  const res = await doFetch(`${CRUVA_BASE_URL}${CRUVA_SHOP_PRODUCTS_PATH}`, {
    method: "GET",
    headers: {
      "x-api-key": args.apiKey,
      "Content-Type": "application/json",
      "X-Shop-Id": args.shopId,
    },
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(
      `Cruva ${CRUVA_SHOP_PRODUCTS_PATH} HTTP ${res.status} ${res.statusText}: ${text.slice(0, 500)}`,
    );
  }
  let parsed: unknown = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Cruva returned non-JSON: ${text.slice(0, 300)}`);
  }
  // A live shop's own catalog being empty is far more likely to mean the
  // response envelope changed than that the shop genuinely sells nothing —
  // matchProducts() on an empty catalog silently reads as "no SKU match"
  // downstream, which is a worse failure than an explicit error here.
  const rows = expectNonEmpty(unwrapRows(parsed), `${CRUVA_SHOP_PRODUCTS_PATH} response`);
  return rows
    .map(normalize)
    .filter((p) => p.productId !== "");
}

/**
 * Case-insensitive substring match on product name. Returns every match so the
 * caller can refuse to guess when a needle is ambiguous.
 */
export function matchProducts(products: ShopProduct[], needle: string): ShopProduct[] {
  const n = needle.trim().toLowerCase();
  if (!n) return [];
  const exact = products.filter((p) => p.productName.toLowerCase() === n);
  if (exact.length) return exact;
  return products.filter((p) => p.productName.toLowerCase().includes(n));
}
