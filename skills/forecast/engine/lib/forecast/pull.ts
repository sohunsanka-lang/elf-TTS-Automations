/**
 * pull — the forecast's read-only Cruva REST reads. Every call is a POST that reads; nothing here
 * writes to the shop.
 *
 * Returns a closed set of error kinds; the CLI (build-forecast.ts) decides the policy:
 *   auth     401/403: the key cannot read this shop (or this endpoint on this plan)
 *   http     any other non-2xx
 *   network  fetch threw
 *   drift    2xx but the envelope or a required key is not there (never coalesced to 0)
 *   empty    2xx, recognised envelope, no rows where rows are required
 *
 * Shapes (probed 2026-09-28 on a live shop; see reference/cruva/cruva-api-notes.md):
 *   POST /shop/stats            {date_range:{from,to}, stats:[...]}  → stats[] of {key,total_count}
 *                               (at top level or under data). `stats[]` is required by the API.
 *   POST /affiliate/videos/list {date_from,date_to,page_size,page_offset,...} → data.results[] +
 *                               data.has_more. Pages by page_offset; post_time is MM/DD/YYYY.
 *   POST /ads/campaigns         {date_range:{from,to}, page_size} → data.campaigns[]
 */

import { dayMs, walkSlices } from "./paging.ts";

export const API = "https://api.cruva.com/v1";

export type PullErrorKind = "auth" | "http" | "network" | "drift" | "empty";
export interface PullError {
  kind: PullErrorKind;
  context: string;
  detail: string;
}
export type Result<T> = { ok: true; value: T } | { ok: false; error: PullError };

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(kind: PullErrorKind, context: string, detail: string): Result<T> => ({ ok: false, error: { kind, context, detail } });

export interface Transport {
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  apiKey: string;
  shopId: string;
  /** Pause between calls; the API rate-limits bursts. */
  gapMs?: number;
}

async function post(t: Transport, path: string, body: unknown): Promise<Result<any>> {
  await t.sleep(t.gapMs ?? 400);
  let res: Response;
  try {
    res = await t.fetch(API + path, {
      method: "POST",
      headers: { "x-api-key": t.apiKey, "x-shop-id": t.shopId, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (e) {
    return fail("network", path, (e as Error).message);
  }
  if (res.status === 401 || res.status === 403) return fail("auth", path, `HTTP ${res.status}`);
  if (!res.ok) return fail("http", path, `HTTP ${res.status}`);
  try {
    return ok(await res.json());
  } catch {
    return fail("drift", path, "2xx response was not JSON");
  }
}

// ───────────────────────── monthly shop stats ─────────────────────────

/** Every stat the forecast reads. All are required: a missing one is drift, not a zero. */
export const STAT_KEYS = [
  "total_gmv",
  "affiliate_gmv",
  "total_units_sold",
  "commission",
  "videos_posted",
  "samples_shipped",
  "ad_spend",
] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MonthStats = Record<StatKey, number>;

export interface MonthWindow {
  /** "2026-09" */
  key: string;
  from: string;
  to: string;
  /** Days covered, and days in the calendar month (to scale a partial month). */
  days: number;
  monthDays: number;
}

export interface MonthPull extends MonthWindow {
  stats: MonthStats;
}

/** The `count` calendar months ending with the month that contains `windowEnd` (inclusive). */
export function monthWindows(windowEnd: string, count: number): MonthWindow[] {
  const [y, m, d] = windowEnd.split("-").map(Number) as [number, number, number];
  const out: MonthWindow[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const first = new Date(Date.UTC(y, m - 1 - i, 1));
    const yy = first.getUTCFullYear(), mm = first.getUTCMonth();
    const monthDays = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
    const days = i === 0 ? d : monthDays;
    const pad = (n: number) => String(n).padStart(2, "0");
    out.push({ key: `${yy}-${pad(mm + 1)}`, from: `${yy}-${pad(mm + 1)}-01`, to: `${yy}-${pad(mm + 1)}-${pad(days)}`, days, monthDays });
  }
  return out;
}

export function parseStats(json: any, context: string): Result<MonthStats> {
  const arr = json?.stats ?? json?.data?.stats;
  if (!Array.isArray(arr)) return fail("drift", context, "no stats[] array in the response");
  const byKey = new Map<string, unknown>(arr.map((s: any) => [s?.key, s?.total_count]));
  const missing = STAT_KEYS.filter((k) => typeof byKey.get(k) !== "number");
  if (missing.length) return fail("drift", context, `stat(s) missing or non-numeric: ${missing.join(", ")}`);
  return ok(Object.fromEntries(STAT_KEYS.map((k) => [k, byKey.get(k) as number])) as MonthStats);
}

export async function pullMonthlyStats(t: Transport, windows: MonthWindow[]): Promise<Result<MonthPull[]>> {
  const out: MonthPull[] = [];
  for (const w of windows) {
    const ctx = `/shop/stats ${w.from}..${w.to}`;
    const r = await post(t, "/shop/stats", { date_range: { from: w.from, to: w.to }, stats: [...STAT_KEYS] });
    if (!r.ok) return r;
    const s = parseStats(r.value, ctx);
    if (!s.ok) return s;
    out.push({ ...w, stats: s.value });
  }
  return ok(out);
}

// ───────────────────────── affiliate video roster ─────────────────────────

export interface VideoRow {
  id: string;
  handle: string;
  /** MM/DD/YYYY as the API returns it. */
  postTime: string;
  gmv: number;
}

/** A pull failure raised inside the slice reader's callbacks, carried out as a Result. */
class PullFailure extends Error {
  constructor(readonly failure: PullError) { super(failure.detail); }
}

const nextDay = (day: string): number => dayMs(day) + 86_400_000;

/**
 * Every affiliate video posted from `from` through `to` (both YYYY-MM-DD, `to` inclusive), highest
 * GMV first. The window goes in as `filters.date_range`: a flat date_from/date_to is ignored by this
 * endpoint and returns the shop's whole history (154,228 rows against 11,319 for the same month,
 * probed 2026-12-01). The range is read by time slice (lib/forecast/paging.ts), so no request skips
 * more than 1,000 rows, then sorted by GMV here.
 */
export async function pullVideos(t: Transport, from: string, to: string): Promise<Result<VideoRow[]>> {
  const list = async (a: string, b: string, extra: Record<string, unknown>, ctx: string): Promise<any> => {
    const r = await post(t, "/affiliate/videos/list", { ...extra, filters: { date_range: { from: a, to: b }, ...(extra.just_count ? {} : { sort_by: "post_time", sort_direction: "asc" }) } });
    if (!r.ok) throw new PullFailure(r.error);
    if (!r.value?.data || typeof r.value.data !== "object") throw new PullFailure({ kind: "drift", context: ctx, detail: "expected a data object" });
    return r.value.data;
  };
  try {
    const { rows, report } = await walkSlices<any>(dayMs(from), nextDay(to) - 1000, { // the last second of `to`: the endpoint includes its end instant, so midnight would let in the next day's first video
      pauseMs: 0, // post() already spaces the calls
      id: (v) => String(v?.video_id ?? v?.id ?? ""),
      async count(a, b) {
        const d = await list(a, b, { just_count: true }, "/affiliate/videos/list count");
        if (typeof d.total_count !== "number") throw new PullFailure({ kind: "drift", context: "/affiliate/videos/list count", detail: "expected a numeric total_count" });
        return d.total_count;
      },
      async page(a, b, page, pageSize) {
        const ctx = `/affiliate/videos/list ${a}..${b} page ${page}`;
        const d = await list(a, b, { page_size: pageSize, page_number: page }, ctx);
        if (!Array.isArray(d.results)) throw new PullFailure({ kind: "drift", context: ctx, detail: "expected data.results[]" });
        for (const v of d.results) {
          if (!String(v?.video_id ?? v?.id ?? "")) throw new PullFailure({ kind: "drift", context: ctx, detail: "video row without an id" });
          if (typeof v.handle !== "string" || typeof v.post_time !== "string") throw new PullFailure({ kind: "drift", context: ctx, detail: "video row without handle or post_time" });
        }
        return d.results;
      },
    });
    if (report.short.length) return fail("drift", "/affiliate/videos/list", `rows missing against the server count after re-reading: ${report.short.join("; ")}`);
    if (!rows.size) return fail("empty", "/affiliate/videos/list", `no affiliate videos between ${from} and ${to}`);
    const out: VideoRow[] = [...rows.values()].map((v) => ({ id: String(v.video_id ?? v.id), handle: v.handle, postTime: v.post_time, gmv: typeof v.gmv === "number" ? v.gmv : 0 }));
    return ok(out.sort((x, y) => y.gmv - x.gmv || x.id.localeCompare(y.id)));
  } catch (e) {
    if (e instanceof PullFailure) return { ok: false, error: e.failure };
    throw e;
  }
}

// ───────────────────────── GMV Max (paid layer) ─────────────────────────

export interface AdsMonth {
  key: string;
  spend: number;
  revenue: number;
  orders: number;
  campaigns: Array<{ name: string; spend: number; revenue: number; orders: number; roasTarget: number | null }>;
}

export async function pullGmvMax(t: Transport, windows: MonthWindow[]): Promise<Result<AdsMonth[]>> {
  const out: AdsMonth[] = [];
  for (const w of windows) {
    const ctx = `/ads/campaigns ${w.from}..${w.to}`;
    const r = await post(t, "/ads/campaigns", { date_range: { from: w.from, to: w.to }, page_size: 100 });
    if (!r.ok) return r;
    const list = r.value?.data?.campaigns;
    if (!Array.isArray(list)) return fail("drift", ctx, "expected data.campaigns[]");
    const live = list
      .filter((c: any) => typeof c?.ad_spend === "number" && c.ad_spend > 0)
      .map((c: any) => ({ name: String(c.campaign_name ?? "unnamed"), spend: c.ad_spend, revenue: Number(c.ad_revenue ?? 0), orders: Number(c.orders ?? 0), roasTarget: typeof c.roas_target === "number" ? c.roas_target : null }));
    out.push({
      key: w.key,
      spend: live.reduce((s: number, c: any) => s + c.spend, 0),
      revenue: live.reduce((s: number, c: any) => s + c.revenue, 0),
      orders: live.reduce((s: number, c: any) => s + c.orders, 0),
      campaigns: live,
    });
  }
  return ok(out);
}

// ───────────────────────── the whole pull ─────────────────────────

export interface ForecastPull {
  shopId: string;
  windowEnd: string;
  pulledAt: string;
  months: MonthPull[];
  videos: VideoRow[];
  /** Null when the ads endpoint was unreadable; the CLI records it as degraded. */
  gmvMax: AdsMonth[] | null;
  gmvMaxError?: PullError;
}
