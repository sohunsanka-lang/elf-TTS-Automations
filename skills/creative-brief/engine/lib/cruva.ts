/**
 * Cruva REST client — top videos by GMV in a rolling window, enriched with
 * Cruva's own per-video AI content analysis.
 *
 * Endpoint: POST /v1/timeseries/videos (standard tier)
 *   - Returns one aggregated row per video for the window.
 *   - Includes BOTH performance metrics (gmv, views, ctr, conversion_rate, …)
 *     AND Cruva's AI content analysis (content_overview, transcript, hooks[],
 *     title).
 *   - Body per the 2026-11-09 spec: date_range, sort and product_id go inside
 *     `search_params` (top-level fields are ignored). Client-side product
 *     filtering stays as a guard.
 *
 * Auth pattern:
 *   - x-api-key header  (the shop.s Cruva API key; CRUVA_API_KEY or --api-key-env)
 *   - x-shop-id header  (the shop.s internal Cruva shop id)
 *
 * Field names are defensively extracted because the Cruva response shape
 * isn't formally documented and may shift over time.
 *
 * NOTE: this file is the STANDARD-tier own-shop client (POST /timeseries/videos).
 */

import { SchemaDriftError, UnrecognizedEnvelopeError } from "./api-guard.ts";
import { withinSlice } from "./paging.ts";

export const CRUVA_BASE_URL = "https://api.cruva.com/v1";
export const CRUVA_VIDEOS_PATH = "/timeseries/videos";
export const CRUVA_TIMEOUT_MS = 75_000; // past Cruva's 60 s query ceiling

export type Fetcher = typeof fetch;

// --------------------------------------------------------------------------- //
// Types
// --------------------------------------------------------------------------- //

export interface CruvaHook {
  text: string;
  /** Cruva's hook score. Range is 0-100 in the live API. */
  score: number | null;
  explanation: string | null;
}

export interface CruvaVideoPerf {
  gmv: number;
  views: number;
  unitsSold: number | null;
  commission: number | null;
  likes: number | null;
  comments: number | null;
  ctr: number | null;
  conversionRate: number | null;
  avgOrderValue: number | null;
  avgGmvPerView: number | null;
  engagementRate: number | null;
  adSpend: number | null;
  cpa: number | null;
  roi: number | null;
}

export interface CruvaEnrichment {
  title: string | null;
  contentOverview: string | null;
  transcript: string | null;
  hooks: CruvaHook[];
  perf: CruvaVideoPerf;
}

export interface CruvaVideo {
  videoId: string;
  creatorHandle: string;
  postedAt: string | null;
  gmv: number;
  views: number;
  productIds: string[];
  tiktokUrl: string | null;
  mp4Url: string | null;
  thumbnailUrl: string | null;
  enrichment: CruvaEnrichment;
}

export interface TopVideosArgs {
  apiKey: string;
  shopId: string;
  windowDays: number;
  limit: number;
  metric: "gmv" | "views";
  /** Sent verbatim, but Cruva IGNORES it — filter client-side instead. */
  productIds?: string[];
  /** 1-indexed page. Defaults to 1. */
  page?: number;
  now?: Date;
  fetcher?: Fetcher;
}

/** Body per the Cruva spec (2026-11-09): every filter lives in `search_params`; top-level filters are ignored. */
interface CruvaListBody {
  page_size: number;
  page_number: number;
  search_params: {
    date_range: { from: string; to: string };
    sort_by: string;
    sort_direction: "DESC" | "ASC";
    product_id?: string;
  };
}

// --------------------------------------------------------------------------- //
// Request builder
// --------------------------------------------------------------------------- //

export function buildListBody(args: {
  windowDays: number;
  limit: number;
  metric: "gmv" | "views";
  productIds?: string[];
  page?: number;
  now: Date;
}): CruvaListBody {
  const end = args.now;
  const start = new Date(end.getTime() - args.windowDays * 24 * 60 * 60 * 1000);
  withinSlice(args.page ?? 1, args.limit, CRUVA_VIDEOS_PATH); // a product scan is a short read: never past 1,000 rows
  const body: CruvaListBody = {
    page_number: args.page ?? 1,
    page_size: args.limit,
    search_params: {
      date_range: { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) },
      sort_by: args.metric,
      sort_direction: "DESC",
    },
  };
  // The documented filter is a single `product_id` inside search_params, and it is honored
  // (re-probed 2026-11-09). With several ids we send none and filter client-side.
  if (args.productIds && args.productIds.length === 1) {
    body.search_params.product_id = args.productIds[0];
  }
  return body;
}

/**
 * This file's own defensive philosophy is "try multiple key candidates, never
 * assume one shape" — so the shape guard mirrors that rather than requiring
 * one exact key name. Throws only when NONE of a video row's identity
 * candidates are present, which means the envelope itself is unrecognized,
 * not that this particular field happens to be named differently than usual.
 */
function requireVideoRowShape(row: Record<string, unknown>): void {
  const idCandidates = ["video_id", "videoId", "id"];
  if (!idCandidates.some((k) => row[k] !== undefined)) {
    throw new SchemaDriftError(
      `${CRUVA_VIDEOS_PATH} row shape`,
      `no video identity key present — none of [${idCandidates.join(", ")}] was found on the row`
    );
  }
}

export async function fetchTopVideos(args: TopVideosArgs): Promise<CruvaVideo[]> {
  const fetcher = args.fetcher ?? fetch;
  const body = buildListBody({
    windowDays: args.windowDays,
    limit: args.limit,
    metric: args.metric,
    productIds: args.productIds,
    page: args.page,
    now: args.now ?? new Date(),
  });

  const res = await fetcher(`${CRUVA_BASE_URL}${CRUVA_VIDEOS_PATH}`, {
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
      `Cruva ${CRUVA_VIDEOS_PATH} HTTP ${res.status} ${res.statusText}: ${text.slice(0, 500)}`,
    );
  }

  let parsed: unknown = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Cruva returned non-JSON: ${text.slice(0, 300)}`);
  }

  const rows = unwrapVideos(parsed);
  // A genuinely video-less shop is a legitimate empty result — don't throw on
  // it. Only assert shape when rows DID come back, so a full-response rename
  // (which normalizeVideo's defensive pickString() would otherwise absorb as
  // all-null fields) is caught instead of silently producing empty videos.
  if (rows[0]) requireVideoRowShape(rows[0]);
  let videos = rows.map(normalizeVideo);

  // Server filters a single product_id; we still filter client-side (several ids, and a
  // guard if the server ever stops honoring it). Critically: an empty match
  // stays empty. The previous version fell back to the unfiltered rows when nothing
  // matched, which silently returned OTHER products' videos into a per-SKU teardown.
  if (args.productIds && args.productIds.length > 0) {
    const wanted = new Set(args.productIds);
    videos = videos.filter(
      (v) => v.productIds.some((id) => wanted.has(id)),
    );
  }

  return videos.slice(0, args.limit);
}

// --------------------------------------------------------------------------- //
// Row extraction (defensive — Cruva field names are not formally documented)
// --------------------------------------------------------------------------- //

const ROW_KEYS = ["data", "results", "videos", "items", "list"] as const;

/**
 * Unwrap the video rows out of whichever envelope Cruva returned.
 *
 * A recognized key holding an EMPTY array is a legitimate answer (a quiet
 * window, an exhausted page) and returns `[]`. Only an envelope with NO
 * recognized row key anywhere is drift — that throws, rather than degrading to
 * `[]` and letting a reshaped response read downstream as "this product has no
 * videos."
 */
export function unwrapVideos(body: unknown, context = CRUVA_VIDEOS_PATH): Record<string, unknown>[] {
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

function pickStringOrNumber(
  row: Record<string, unknown>,
  keys: readonly string[],
): string | number | null {
  for (const k of keys) {
    const v = row[k];
    if (typeof v === "string" && v.length > 0) return v;
    if (typeof v === "number" && Number.isFinite(v)) return v;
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

function pickStringArray(
  row: Record<string, unknown>,
  keys: readonly string[],
): string[] {
  for (const k of keys) {
    const v = row[k];
    if (Array.isArray(v)) {
      return v.filter((x): x is string => typeof x === "string");
    }
    // Cruva sends `products` as an array but `product_id` as a bare string — accept
    // both, or the per-SKU client-side filter silently sees no ids on some rows.
    if (typeof v === "string" && v.trim() !== "") return [v];
  }
  return [];
}

function pickNested(
  row: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> | null {
  for (const k of keys) {
    const v = row[k];
    if (isObject(v)) return v;
  }
  return null;
}

function parseHooks(row: Record<string, unknown>): CruvaHook[] {
  const candidates: unknown[] = [
    row["hooks"],
    (row["ai_analysis"] as Record<string, unknown> | undefined)?.["hooks"],
    (row["content_analysis"] as Record<string, unknown> | undefined)?.["hooks"],
  ];
  for (const c of candidates) {
    if (Array.isArray(c)) {
      return c
        .filter(isObject)
        .map((h) => ({
          text: pickString(h, ["hook", "text", "line"]) ?? "",
          score: pickNumberOrNull(h, ["score", "hook_score", "rating"]),
          explanation: pickString(h, ["explanation", "rationale", "reason", "why"]),
        }))
        .filter((h) => h.text.length > 0);
    }
  }
  return [];
}

function parsePerf(row: Record<string, unknown>): CruvaVideoPerf {
  const inline = row;
  const nested =
    pickNested(row, ["perf", "metrics", "performance", "stats"]) ?? {};
  const merged = { ...nested, ...inline };
  return {
    gmv: pickNumber(merged, ["gmv", "gmv_total", "revenue"]),
    views: pickNumber(merged, ["views", "view_count", "play_count", "vv"]),
    unitsSold: pickNumberOrNull(merged, ["units_sold", "unitsSold", "units"]),
    commission: pickNumberOrNull(merged, ["commission", "commission_total"]),
    likes: pickNumberOrNull(merged, ["likes", "like_count", "digg_count"]),
    comments: pickNumberOrNull(merged, ["comments", "comment_count"]),
    ctr: pickNumberOrNull(merged, ["ctr", "click_through_rate"]),
    conversionRate: pickNumberOrNull(merged, [
      "conversion_rate",
      "conversionRate",
      "cvr",
    ]),
    avgOrderValue: pickNumberOrNull(merged, [
      "avg_order_value",
      "avgOrderValue",
      "aov",
    ]),
    avgGmvPerView: pickNumberOrNull(merged, [
      "avg_gmv_per_view",
      "avgGmvPerView",
      "gmv_per_view",
    ]),
    engagementRate: pickNumberOrNull(merged, [
      "engagement_rate",
      "engagementRate",
    ]),
    adSpend: pickNumberOrNull(merged, ["ad_spend", "adSpend"]),
    cpa: pickNumberOrNull(merged, ["cpa", "cost_per_acquisition"]),
    roi: pickNumberOrNull(merged, ["roi", "return_on_investment"]),
  };
}

function parseEnrichment(row: Record<string, unknown>): CruvaEnrichment {
  const ai =
    pickNested(row, ["ai_analysis", "content_analysis", "analysis"]) ?? row;
  return {
    title: pickString(ai, ["title", "video_title"]),
    contentOverview: pickString(ai, [
      "content_overview",
      "contentOverview",
      "overview",
      "summary",
    ]),
    transcript: pickString(ai, ["transcript", "full_transcript", "captions"]),
    hooks: parseHooks(ai),
    perf: parsePerf(row),
  };
}

export function normalizeVideo(row: Record<string, unknown>): CruvaVideo {
  const videoId = pickString(row, [
    "video_id",
    "videoId",
    "id",
    "item_id",
    "tiktok_video_id",
  ]) ?? "unknown";

  const creatorHandle =
    pickString(row, ["handle", "creator_handle", "nickname", "creator_nickname"]) ?? "";

  const postedAtRaw = pickStringOrNumber(row, [
    "posted_at",
    "post_time",
    "create_time",
    "created_at",
    "publish_time",
  ]);
  const postedAtIso = postedAtRaw === null ? null : toIso(postedAtRaw);

  const enrichment = parseEnrichment(row);
  const gmv = enrichment.perf.gmv;
  const views = enrichment.perf.views;

  // `products` is the array form; `product_id` is the scalar Cruva also sends. Take
  // both — the client-side per-SKU filter depends on this being complete.
  const productIds = pickStringArray(row, [
    "product_ids",
    "productIds",
    "products",
    "product_id_list",
    "product_id",
  ]);

  const tiktokUrl = pickString(row, [
    "video_link",
    "tiktok_url",
    "share_url",
    "video_url",
    "url",
    "permalink",
  ]);

  const mp4Url = pickString(row, [
    "mp4_url",
    "play_url",
    "playUrl",
    "download_url",
    "video_download_url",
    "media_url",
  ]);

  const thumbnailUrl = pickString(row, [
    "thumbnail_url",
    "cover_url",
    "cover",
    "thumbnail",
    "preview_url",
  ]);

  return {
    videoId,
    creatorHandle,
    postedAt: postedAtIso,
    gmv,
    views,
    productIds,
    tiktokUrl,
    mp4Url,
    thumbnailUrl,
    enrichment,
  };
}

function toIso(raw: string | number): string | null {
  if (typeof raw === "number") {
    const ms = raw < 2e10 ? raw * 1000 : raw;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (/^\d{10}$/.test(raw)) return new Date(Number(raw) * 1000).toISOString();
  if (/^\d{13}$/.test(raw)) return new Date(Number(raw)).toISOString();
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// --------------------------------------------------------------------------- //
// Per-SKU fetch (pages, because Cruva ignores the product filter)
// --------------------------------------------------------------------------- //

export interface ProductVideosResult {
  videos: CruvaVideo[];
  /** How many rows we read across all pages to find them. */
  scanned: number;
  pagesRead: number;
  /** True when we ran out of rows before reaching `want`. */
  short: boolean;
}

/**
 * Fetch up to `want` videos FOR ONE PRODUCT.
 *
 * Sends the documented `search_params.product_id` filter (honored server-side since the
 * body moved to the spec shape, 2026-11-09), and still filters client-side as a guard,
 * paging until it has `want` matches or runs out.
 *
 * Returns `short: true` when it could not reach `want` — the caller must surface
 * that rather than pass a thin pull off as a full one.
 */
export async function fetchVideosForProduct(args: {
  apiKey: string;
  shopId: string;
  productId: string;
  windowDays: number;
  want: number;
  metric: "gmv" | "views";
  /** Rows per request. Larger = fewer round trips. Default 100. */
  pageSize?: number;
  /** Safety stop so a shop with thousands of videos cannot loop forever. Default 10. */
  maxPages?: number;
  now?: Date;
  fetcher?: Fetcher;
  log?: (m: string) => void;
}): Promise<ProductVideosResult> {
  const pageSize = args.pageSize ?? 100;
  const maxPages = args.maxPages ?? 10;
  const matched: CruvaVideo[] = [];
  const seen = new Set<string>();
  let scanned = 0;
  let pagesRead = 0;

  for (let page = 1; page <= maxPages && matched.length < args.want; page++) {
    const batch = await fetchTopVideos({
      apiKey: args.apiKey,
      shopId: args.shopId,
      windowDays: args.windowDays,
      limit: pageSize,
      metric: args.metric,
      page,
      now: args.now,
      fetcher: args.fetcher,
      // Deliberately NOT passing productIds — we filter below so we can count
      // exactly what we scanned versus what matched.
    });
    pagesRead++;
    scanned += batch.length;

    for (const v of batch) {
      if (!v.productIds.includes(args.productId)) continue;
      if (seen.has(v.videoId)) continue;
      seen.add(v.videoId);
      matched.push(v);
      if (matched.length >= args.want) break;
    }

    // Fewer rows than a full page means we reached the end of the listing.
    if (batch.length < pageSize) break;
  }

  const short = matched.length < args.want;
  args.log?.(
    `      → ${matched.length}/${args.want} videos for this SKU ` +
      `(scanned ${scanned} rows over ${pagesRead} page${pagesRead === 1 ? "" : "s"})` +
      (short ? " — SHORT" : ""),
  );

  return { videos: matched.slice(0, args.want), scanned, pagesRead, short };
}
