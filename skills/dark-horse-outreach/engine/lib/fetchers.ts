/**
 * Read-only fetchers for the two intelligence endpoints this skill uses.
 *
 * Trimmed from the library's competitor-scout engine (lib/fetchers.ts): only
 * `http`, `unwrapRows`, `searchMarketplaceProducts` and `fetchProductCreators`
 * survive. Every call is a POST read (search/list). No DM, no sample, no list,
 * no tag, no workflow: this module cannot write.
 *
 * Local changes vs the library:
 *   - `http()` retries HTTP 429 with backoff (3 attempts). Every 429 seen on
 *     this account is a per-second burst, never daily exhaustion.
 *   - Callers run the two weekly pulls SEQUENTIALLY (the library ran them in
 *     Promise.all, two paginations at once, which bursts past ~3 req/s).
 *
 * Intelligence bodies are nested: `{ region, params: { ... } }`.
 */

import { UnrecognizedEnvelopeError, requireKeys } from "./api-guard.ts";
import { readRanked } from "./paging.ts";

export const BASE_URL = "https://api.cruva.com/v1";
export const REQUEST_TIMEOUT_MS = 30_000;
export const SLEEP_BETWEEN_CALLS_MS = 400; // ~2.5 r/s under the ~3 r/s burst cap
export const PAGE_SIZE = 100;
export const MAX_429_RETRIES = 3;

export interface CruvaCredentials {
  apiKey: string;
  shopId: string; // internal shop id (NOT the TikTok shop code)
}

export type Fetcher = typeof fetch;
export type Sleeper = (ms: number) => Promise<void>;
export const defaultSleep: Sleeper = (ms) => new Promise((r) => setTimeout(r, ms));

export type Region = "us" | "uk" | "mx" | "es" | "de" | "ie" | "it" | "fr" | "br" | "jp";

// --------------------------------------------------------------------------- //
// HTTP
// --------------------------------------------------------------------------- //

export async function http(
  method: "GET" | "POST",
  path: string,
  body: Record<string, unknown> | undefined,
  creds: CruvaCredentials,
  fetcher: Fetcher = fetch,
  sleep: Sleeper = defaultSleep,
): Promise<{ status: number; body: unknown; rawText: string; ok: boolean }> {
  const headers: Record<string, string> = {
    "x-api-key": creds.apiKey,
    "Content-Type": "application/json",
  };
  if (!path.startsWith("/account/")) headers["x-shop-id"] = creds.shopId;

  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetcher(`${BASE_URL}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { status: 0, body: null, rawText: `NETWORK_ERROR: ${msg}`, ok: false };
    }
    if (res.status === 429 && attempt < MAX_429_RETRIES) {
      const ra = Number(res.headers.get("retry-after"));
      await sleep(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 1000 * 2 ** attempt);
      continue;
    }
    const rawText = await res.text();
    let parsed: unknown = rawText;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      // leave as text
    }
    return { status: res.status, body: parsed, rawText, ok: res.ok };
  }
}

const ROW_KEYS = [
  "data", "results", "affiliates", "videos", "lives", "messages", "samples",
  "brands", "products", "creators", "shops", "items", "list", "stats",
] as const;

/**
 * Unwraps a 2xx body into its row array. A RECOGNIZED key holding an empty
 * array is a legitimate answer and returns `[]`; NO recognized key anywhere in
 * the envelope is schema drift and throws UnrecognizedEnvelopeError.
 */
export function unwrapRows(body: unknown, context = "unwrapRows"): unknown[] {
  if (Array.isArray(body)) return body;
  if (!body || typeof body !== "object") {
    throw new UnrecognizedEnvelopeError(context, body === null ? ["<null body>"] : [typeof body]);
  }
  const o = body as Record<string, unknown>;
  for (const k of ROW_KEYS) {
    const v = o[k];
    if (Array.isArray(v)) return v;
  }
  for (const k of ROW_KEYS) {
    const v = o[k];
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const inner = v as Record<string, unknown>;
      for (const k2 of ROW_KEYS) {
        const iv = inner[k2];
        if (Array.isArray(iv)) return iv;
      }
      for (const k2 of ROW_KEYS) {
        const iv = inner[k2];
        if (iv && typeof iv === "object" && !Array.isArray(iv)) {
          const inner2 = iv as Record<string, unknown>;
          for (const k3 of ROW_KEYS) {
            const iv2 = inner2[k3];
            if (Array.isArray(iv2)) return iv2;
          }
        }
      }
    }
  }
  throw new UnrecognizedEnvelopeError(context, Object.keys(o));
}

// --------------------------------------------------------------------------- //
// Intelligence endpoints
// --------------------------------------------------------------------------- //

export interface MarketplaceProductSearchOpts {
  region?: Region;
  search: string;
  category?: string | null;
  sort?: string;
  tsStart: string;
  tsEnd: string;
  pageSize?: number;
}

/**
 * POST /intelligence/products/search. One page (default 50) sorted by gmv.
 * Throws on non-2xx so a tier/auth failure is loud.
 */
export async function searchMarketplaceProducts(
  creds: CruvaCredentials,
  opts: MarketplaceProductSearchOpts,
  fetcher: Fetcher = fetch,
): Promise<unknown[]> {
  const body = {
    region: opts.region ?? "us",
    params: {
      page_number: 1,
      page_size: opts.pageSize ?? 50,
      search: opts.search,
      category: opts.category ?? null,
      sort: opts.sort ?? "gmv",
      ts_start: opts.tsStart,
      ts_end: opts.tsEnd,
    },
  };
  const r = await http("POST", "/intelligence/products/search", body, creds, fetcher);
  if (!r.ok) {
    throw new Error(`/intelligence/products/search -> HTTP ${r.status}: ${r.rawText.slice(0, 300)}`);
  }
  const rows = unwrapRows(r.body, "searchMarketplaceProducts");
  if (rows.length) {
    requireKeys(
      rows[0] as Record<string, unknown>,
      ["product_id", "product_name", "gmv"],
      "/intelligence/products/search row shape",
    );
  }
  return rows;
}

export interface ProductCreatorsOpts {
  region?: Region;
  productId: string;
  sort?: string;
  tsStart: string;
  tsEnd: string;
  pageSize?: number;
  maxPages?: number;
  fetcher?: Fetcher;
  sleep?: Sleeper;
}

/**
 * POST /intelligence/products/creators/list. Rows keyed by `handle`, carrying
 * `product_gmv` (per window), `follower_cnt`, `med_gmv_revenue` (platform 30d),
 * `category[]`. Paginates on `params.page_number` until `data.has_more === false`
 * (or a short page / maxPages).
 */
export async function fetchProductCreators(
  creds: CruvaCredentials,
  opts: ProductCreatorsOpts,
): Promise<unknown[]> {
  const fetcher = opts.fetcher ?? fetch;
  const sleep = opts.sleep ?? defaultSleep;
  const pageSize = opts.pageSize ?? PAGE_SIZE;
  const maxPages = opts.maxPages ?? 100;
  // Ranked by GMV for one product in one window; the route takes 100 rows a request at most and
  // has no band filter (probed 2026-12-01), so it is read from the top (paging.ts) and a list longer
  // than a slice is reported, not hidden.
  let last = false;
  let shortButMore = false;
  const { rows: out, report } = await readRanked<unknown>("/intelligence/products/creators/list", {
    pageSize,
    maxRows: maxPages * pageSize,
    pauseMs: 0,
    stopWhen: () => last,
    async page(p, size) {
      if (p > 1) await sleep(SLEEP_BETWEEN_CALLS_MS);
      const body = {
        region: opts.region ?? "us",
        params: {
          product_id: opts.productId,
          page_number: p,
          page_size: size,
          sort: opts.sort ?? "gmv",
          ts_start: opts.tsStart,
          ts_end: opts.tsEnd,
        },
      };
      const r = await http("POST", "/intelligence/products/creators/list", body, creds, fetcher, sleep);
      if (!r.ok) {
        throw new Error(`/intelligence/products/creators/list page ${p} -> HTTP ${r.status}: ${r.rawText.slice(0, 300)}`);
      }
      const rows = unwrapRows(r.body, "fetchProductCreators");
      if (rows.length) {
        requireKeys(
          rows[0] as Record<string, unknown>,
          ["handle", "product_gmv"],
          "/intelligence/products/creators/list row shape",
        );
      }
      // Stop signal: prefer the API's has_more flag, fall back to a short page (the reader's own stop).
      const hasMore = readHasMore(r.body);
      last = hasMore === false || rows.length === 0;
      shortButMore = hasMore === true && rows.length > 0 && rows.length < size;
      return rows;
    },
  });
  if (report.deep) console.warn(`  WARNING ranked read past a slice (no band filter on this endpoint): ${report.deep}`);
  // The shared reader ends on a page under the page size. The old loop went on when such a page still said has_more; this one stops loudly, never with a partial roster.
  if (shortButMore) throw new Error(`/intelligence/products/creators/list: a short page still said has_more for ${opts.productId} (${out.length} rows read). The list is incomplete, so it is not passed on as the full roster; rerun, and if it repeats lower pageSize to what the route returns.`);
  return out;
}

/** Read `data.has_more` (intelligence envelope) if present; else undefined. */
function readHasMore(body: unknown): boolean | undefined {
  if (!body || typeof body !== "object") return undefined;
  const data = (body as Record<string, unknown>).data;
  if (data && typeof data === "object" && "has_more" in data) {
    const v = (data as Record<string, unknown>).has_more;
    if (typeof v === "boolean") return v;
  }
  return undefined;
}
