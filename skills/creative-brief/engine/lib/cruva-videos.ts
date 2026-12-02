// lib/cruva-videos.ts — read-only client for Cruva's intelligence video endpoints.
//
// Self-contained: imports only node builtins. Duplicated verbatim into every
// engine that needs a Cruva top-video pull (brand-snapshot, brief, outreach).
//
// READ-ONLY posture: never sends DMs, approves samples, or toggles automations.
//
// NOTE ON ACCESS: the `/intelligence/*` endpoints carry the vendor's ENTERPRISE tier
// tag, but access is granted per API KEY rather than per plan — this account reads
// all of them on a `scale` plan (probed 2026-09-04). A 403 here therefore means this
// particular key lacks intelligence access, NOT that the shop is on the wrong plan.
// Either way the caller surfaces it and falls back to a research-only brief
// (build-brief-data handles a missing baseline).

import { UnrecognizedEnvelopeError } from "./api-guard.ts";
import { withinSlice } from "./paging.ts";

const BASE_URL = "https://api.cruva.com/v1";
const REQUEST_TIMEOUT_MS = 30_000;
const SLEEP_BETWEEN_CALLS_MS = 400; // stay well under Cruva's ~3 req/s cap
const PAGE_SIZE = 100;
// The list is asked for by GMV, highest first, and only the top N is kept, so 11 pages (1,100 rows)
// is the most a bounded read takes (lib/paging.ts): no request skips more than 1,000 rows.
const MAX_PAGES = 11;

export type VideoType = "product" | "brand" | "creator";

export interface FetchTopVideosParams {
  type: VideoType;
  /** The intelligence id: product_id | brand_id | creator_id. */
  id: string;
  /** Cruva internal 24-char shop id (sent as the x-shop-id header). */
  shopId: string;
  apiKey: string;
  windowDays: number;
  top: number;
}

export interface FetchTopVideosResult {
  videos: unknown[];
  totalReturned: number;
  dateFrom: string;
  dateTo: string;
}

function endpointFor(type: VideoType): string {
  switch (type) {
    case "product":
      return "/intelligence/products/videos/list";
    case "brand":
      return "/intelligence/brands/videos/list";
    case "creator":
      return "/intelligence/creators/videos/list";
  }
}

function idFieldFor(type: VideoType): string {
  switch (type) {
    case "product":
      return "product_id";
    case "brand":
      return "brand_id";
    case "creator":
      return "creator_id";
  }
}

function dateRange(windowDays: number): { dateFrom: string; dateTo: string } {
  const today = new Date();
  const from = new Date(today);
  from.setUTCDate(today.getUTCDate() - windowDays);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  return { dateFrom: fmt(from), dateTo: fmt(today) };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ROW_KEYS = ["data", "results", "videos", "items", "list"] as const;

/**
 * A recognized key holding an EMPTY array returns `[]` — that is a legitimate
 * answer here and the paging loop uses it as its stop condition. Only an
 * envelope with NO recognized row key anywhere is drift, and that throws
 * rather than degrading to `[]` (which the loop would read as "no more pages"
 * and silently truncate the pull).
 */
function unwrapRows(body: unknown, context = "cruva-videos"): unknown[] {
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
    }
  }
  throw new UnrecognizedEnvelopeError(context, Object.keys(o));
}

async function postJson(
  path: string,
  body: Record<string, unknown>,
  apiKey: string,
  shopId: string,
): Promise<{ status: number; rawText: string; body: unknown; ok: boolean }> {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "x-shop-id": shopId,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const rawText = await res.text();
  let parsed: unknown = rawText;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    /* leave as text */
  }
  return { status: res.status, rawText, body: parsed, ok: res.ok };
}

function gmvOf(row: unknown): number {
  if (!row || typeof row !== "object") return 0;
  const r = row as Record<string, unknown>;
  for (const k of ["gmv", "total_gmv", "video_gmv", "product_gmv"]) {
    const v = r[k];
    if (typeof v === "number") return v;
    if (typeof v === "string" && !Number.isNaN(Number(v))) return Number(v);
  }
  return 0;
}

/**
 * Page the relevant Cruva intelligence video endpoint, sort by GMV desc, and
 * return the top N rows. Read-only. Throws with a clear message on 403, which means
 * this key lacks intelligence access — check the key, not the shop's plan.
 */
export async function fetchTopVideos(p: FetchTopVideosParams): Promise<FetchTopVideosResult> {
  const path = endpointFor(p.type);
  const idField = idFieldFor(p.type);
  const { dateFrom, dateTo } = dateRange(p.windowDays);

  const collected: unknown[] = [];

  if (p.top > MAX_PAGES * PAGE_SIZE) throw new Error(`top ${p.top} is more than this bounded read returns (${MAX_PAGES * PAGE_SIZE}); ask for fewer videos`);
  for (let page = 1; page <= MAX_PAGES; page++) {
    withinSlice(page, PAGE_SIZE, path);
    const body: Record<string, unknown> = {
      page_number: page,
      [idField]: p.id,
      date_from: dateFrom,
      date_to: dateTo,
      page_size: PAGE_SIZE,
      sort_by: "gmv",
      sort_direction: "desc",
    };
    const r = await postJson(path, body, p.apiKey, p.shopId);
    if (!r.ok) {
      if (r.status === 403) {
        throw new Error(
          `Cruva ${path} -> HTTP 403. This key lacks /intelligence/* access. ` +
            `That is per-key, not per-plan — run \`bun run cruva-probe --shop <slug>\` to see ` +
            `which routes the key can reach before re-running.`,
        );
      }
      throw new Error(`Cruva ${path} page ${page} -> HTTP ${r.status}: ${r.rawText.slice(0, 300)}`);
    }
    const rows = unwrapRows(r.body);
    if (rows.length === 0) break;
    collected.push(...rows);
    if (rows.length < PAGE_SIZE) break;
    await sleep(SLEEP_BETWEEN_CALLS_MS);
  }

  collected.sort((a, b) => gmvOf(b) - gmvOf(a));
  const videos = collected.slice(0, p.top);

  return { videos, totalReturned: collected.length, dateFrom, dateTo };
}
