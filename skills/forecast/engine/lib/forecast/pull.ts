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
 *                               data.has_more. Pages by page_offset (at most 10000); post_time is MM/DD/YYYY.
 *   POST /ads/campaigns         {date_range:{from,to}, page_size} → data.campaigns[]
 *
 * The run-rate and last-year windows reuse /shop/stats with only total_gmv and ad_spend.
 */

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
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    return fail("http", path, `HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ""}`);
  }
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

export function parseStats(json: any, context: string): Result<MonthStats>;
export function parseStats<K extends string>(json: any, context: string, keys: readonly K[]): Result<Record<K, number>>;
export function parseStats(json: any, context: string, keys: readonly string[] = STAT_KEYS): Result<Record<string, number>> {
  const arr = json?.stats ?? json?.data?.stats;
  if (!Array.isArray(arr)) return fail("drift", context, "no stats[] array in the response");
  const byKey = new Map<string, unknown>(arr.map((s: any) => [s?.key, s?.total_count]));
  const missing = keys.filter((k) => typeof byKey.get(k) !== "number");
  if (missing.length) return fail("drift", context, `stat(s) missing or non-numeric: ${missing.join(", ")}`);
  return ok(Object.fromEntries(keys.map((k) => [k, byKey.get(k) as number])));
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

// ───────────────────────── arbitrary windows (run rate, last year) ─────────────────────────

/** The two stats the run-rate and last-year windows need. */
export const PERIOD_KEYS = ["total_gmv", "ad_spend"] as const;

export interface Period {
  /** "trailing", "ly-trailing", "ly-0", "ly-1", … (see periodPlan in adapt-kit.ts). */
  key: string;
  from: string;
  to: string;
}
export interface PeriodPull extends Period {
  days: number;
  total_gmv: number;
  ad_spend: number;
}

export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;

export async function pullPeriods(t: Transport, periods: Period[]): Promise<Result<PeriodPull[]>> {
  const out: PeriodPull[] = [];
  for (const p of periods) {
    const ctx = `/shop/stats ${p.key} ${p.from}..${p.to}`;
    const r = await post(t, "/shop/stats", { date_range: { from: p.from, to: p.to }, stats: [...PERIOD_KEYS] });
    if (!r.ok) return r;
    const s = parseStats(r.value, ctx, PERIOD_KEYS);
    if (!s.ok) return s;
    out.push({ ...p, days: daysBetween(p.from, p.to), ...s.value });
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

/** The list refuses a page_offset above this ("Maximum offset is 10000", observed 2026-11-26). */
export const MAX_OFFSET = 10000;

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** [from, to] cut at calendar-month boundaries. */
export function monthRanges(from: string, to: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  let a = from;
  while (a <= to) {
    const [y, m] = a.split("-").map(Number) as [number, number];
    const end = isoDay(Date.UTC(y, m, 0));
    const b = end < to ? end : to;
    out.push([a, b]);
    a = isoDay(Date.parse(b) + 864e5);
  }
  return out;
}

/**
 * The affiliate video roster posted between `from` and `to`. Fetched one calendar month at a time,
 * because the list cannot page past MAX_OFFSET; a range that still reaches the cap is halved and
 * fetched again (rows are de-duplicated by video id, so the overlap costs calls, not accuracy).
 */
export async function pullVideos(t: Transport, from: string, to: string, maxRows = 200000): Promise<Result<VideoRow[]>> {
  const rows: VideoRow[] = [];
  const seen = new Set<string>();
  const PAGE = 100;
  const ranges = monthRanges(from, to);
  while (ranges.length && rows.length < maxRows) {
    const [a, b] = ranges.shift()!;
    const inRange = new Set<string>();
    let complete = false;
    for (let offset = 0; offset <= MAX_OFFSET; offset += PAGE) {
      const ctx = `/affiliate/videos/list ${a}..${b} offset ${offset}`;
      const r = await post(t, "/affiliate/videos/list", {
        date_from: a,
        date_to: b,
        page_size: PAGE,
        page_offset: offset,
        page_number: offset / PAGE + 1,
        sort_by: "gmv",
        sort_direction: "desc",
      });
      if (!r.ok) return fail(r.error.kind, ctx, r.error.detail);
      const data = r.value?.data;
      if (!data || !Array.isArray(data.results)) return fail("drift", ctx, "expected data.results[]");
      let fresh = 0;
      for (const v of data.results) {
        const id = String(v?.video_id ?? v?.id ?? "");
        if (!id || inRange.has(id)) continue;
        if (typeof v.handle !== "string" || typeof v.post_time !== "string") return fail("drift", ctx, "video row without handle or post_time");
        inRange.add(id);
        fresh++;
        if (seen.has(id)) continue;
        seen.add(id);
        rows.push({ id, handle: v.handle, postTime: v.post_time, gmv: typeof v.gmv === "number" ? v.gmv : 0 });
      }
      // Stop on the API's own signal, or when a page repeats (the offset was ignored).
      if (!data.has_more || fresh === 0) {
        complete = true;
        break;
      }
    }
    if (complete) continue;
    if (a === b) return fail("http", `/affiliate/videos/list ${a}`, `more than ${MAX_OFFSET + PAGE} videos were posted on ${a}; the list cannot page past offset ${MAX_OFFSET}`);
    const mid = isoDay(Date.parse(a) + Math.floor((Date.parse(b) - Date.parse(a)) / 864e5 / 2) * 864e5);
    ranges.unshift([a, mid], [isoDay(Date.parse(mid) + 864e5), b]);
  }
  if (!rows.length) return fail("empty", "/affiliate/videos/list", `no affiliate videos between ${from} and ${to}`);
  return ok(rows);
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
  /** The run-rate window and last year's matching windows (periodPlan). */
  periods: PeriodPull[];
  videos: VideoRow[];
  /** Null when the ads endpoint was unreadable; the CLI records it as degraded. */
  gmvMax: AdsMonth[] | null;
  gmvMaxError?: PullError;
}
