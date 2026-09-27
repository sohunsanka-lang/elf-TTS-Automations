/**
 * Cruva intelligence (marketplace) client — the competitor surface of the deck.
 *
 * This account reaches the enterprise intelligence family over REST (CLAUDE.md,
 * verified 2026-09-04; re-probed 2026-09-09 for the exact bodies below). Two
 * routes are used:
 *
 *   POST /v1/intelligence/brands/search      brands by name or by category, over a
 *                                            date window. `gmv` and `video_count`
 *                                            are WINDOWED; `creator_count` is
 *                                            CUMULATIVE (cruva-tools-reference §9).
 *   POST /v1/intelligence/brands/videos/list one brand's videos over a window.
 *
 * Call-shape traps (each one returns 200 and silently hands back the wrong
 * thing if you get it wrong):
 *   - the body is NESTED: { region, params: {…} }; a flat body ignores every filter
 *   - the filter key is `search`, the sort key is `sort`, the window is
 *     `ts_start` / `ts_end` (NOT date_from / date_to)
 *   - paging is `page_number` on the search route and `page` on the videos route
 *   - pagination is a no-op on the search route; `page_size` (≤100) is the cap
 *
 * Read-only. Marketplace numbers are a DIFFERENT basis from the shop's private
 * stats; the deck never adds the two.
 */

import { requireKeys, UnrecognizedEnvelopeError } from "./api-guard.ts";
import { CruvaHttpError, postJson, type ClientConfig } from "./cruva-deck.ts";
import { parsePostTime, type DateRange } from "./windows.ts";

export const INTEL_PAGE_CAP = 100;

export interface BrandRow {
  brand_id: string;
  brand_name: string;
  top_category: string;
  /** Windowed. */
  gmv: number;
  /** Cumulative (program to date), not windowed. */
  creator_count: number | null;
  /** Windowed. */
  video_count: number;
  views: number;
  shop_name: string | null;
}

export interface PeerVideoRow {
  video_id: string;
  handle: string;
  description: string;
  posted: string | null;
  views: number;
  likes: number;
  gmv: number;
  is_ad: boolean;
  url: string | null;
  product_name: string | null;
  product_image: string | null;
}

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v.length ? v : null);

function unwrapRows(j: any, context: string): any[] {
  if (Array.isArray(j?.data)) return j.data;
  if (Array.isArray(j?.data?.results)) return j.data.results;
  if (Array.isArray(j?.results)) return j.results;
  if (j && typeof j === "object") throw new UnrecognizedEnvelopeError(context, Object.keys(j));
  throw new UnrecognizedEnvelopeError(context, [typeof j]);
}

export function normBrand(r: any): BrandRow {
  return {
    brand_id: str(r.brand_id),
    brand_name: str(r.brand_name),
    top_category: str(r.top_category),
    gmv: num(r.gmv),
    creator_count: numOrNull(r.creator_count),
    video_count: num(r.video_count),
    views: num(r.views),
    shop_name: strOrNull(r.shop_name),
  };
}

/**
 * Brand search. Pass EITHER `search` (name lookup) or `category` (the cohort
 * page). One call; the route does not page.
 */
export async function fetchBrandSearch(
  cfg: ClientConfig,
  opts: { window: DateRange; search?: string; category?: string; pageSize?: number; region?: string },
): Promise<BrandRow[]> {
  const params: Record<string, unknown> = {
    sort: "gmv",
    ts_start: opts.window.from,
    ts_end: opts.window.to,
    page_number: 1,
    page_size: Math.min(opts.pageSize ?? INTEL_PAGE_CAP, INTEL_PAGE_CAP),
  };
  if (opts.search) params.search = opts.search;
  if (opts.category) params.category = opts.category;
  const json = await postJson(cfg, "/intelligence/brands/search", { region: opts.region ?? "us", params });
  const rows = unwrapRows(json, "POST /intelligence/brands/search");
  if (rows[0]) requireKeys(rows[0], ["brand_id", "brand_name", "gmv", "video_count"], "POST /intelligence/brands/search row shape");
  return rows.map(normBrand);
}

/** One brand's videos over the window, best GMV first. Note `page`, not page_number. */
export async function fetchBrandVideos(
  cfg: ClientConfig,
  opts: { brandId: string; window: DateRange; pageSize?: number; region?: string },
): Promise<PeerVideoRow[]> {
  const json = await postJson(cfg, "/intelligence/brands/videos/list", {
    region: opts.region ?? "us",
    params: {
      brand_id: opts.brandId,
      sort: "gmv",
      ts_start: opts.window.from,
      ts_end: opts.window.to,
      page: 1,
      page_size: Math.min(opts.pageSize ?? 20, INTEL_PAGE_CAP),
    },
  });
  const rows = unwrapRows(json, "POST /intelligence/brands/videos/list");
  if (rows[0]) requireKeys(rows[0], ["handle", "gmv", "views"], "POST /intelligence/brands/videos/list row shape");
  return rows.map((v: any) => ({
    video_id: str(v.video_id),
    handle: str(v.handle),
    description: str(v.description ?? v.title),
    posted: parsePostTime(v.time_posted ?? v.post_time),
    views: num(v.views),
    likes: num(v.likes),
    gmv: num(v.gmv),
    is_ad: v.is_ad === 1 || v.is_ad === true,
    url: strOrNull(v.video_link) ?? strOrNull(v.url) ?? (str(v.handle) && str(v.video_id) ? `https://www.tiktok.com/@${str(v.handle)}/video/${str(v.video_id)}` : null),
    product_name: strOrNull(v.product_data?.name),
    product_image: strOrNull(v.product_data?.img_url),
  }));
}

/** True when the key lacks the intelligence family (403) — the caller degrades softly. */
export function isIntelForbidden(e: unknown): boolean {
  return e instanceof CruvaHttpError && (e.status === 403 || e.status === 401);
}
