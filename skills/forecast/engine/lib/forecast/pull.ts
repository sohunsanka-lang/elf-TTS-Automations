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
 *   POST /affiliate/videos/list {page_size,page_number,filters:{date_range:{from,to},sort_by,...}}
 *                               → data.results[] + data.has_more; {just_count:true,filters:{date_range}}
 *                               → data.total_count. date_range is midnight instants, `to` exclusive;
 *                               the flat date_from/date_to form is ignored (lifetime rows, measured
 *                               2026-11-26). Paging stops at offset 10000; post_time is MM/DD/YYYY.
 *   POST /ads/campaigns         {date_range:{from,to}, page, page_size} → data.campaigns[] +
 *                               data.total_count + shop-level data.totals {ad_spend, ad_revenue};
 *                               campaign rows need not sum to the totals.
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

/** The list refuses a page offset above this ("Maximum offset is 10000", measured 2026-09-24 and 2026-11-26). */
export const MAX_OFFSET = 10000;
/** Deep pages drift (a 15-day range of ~5,300 posts lost 3%, measured 2026-09-24), so ranges are split to at most this many posts. */
export const CHUNK = 2000;
/** A range that returns fewer distinct videos than this share of its count is split and fetched again. */
const COVERAGE = 0.995;

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => isoDay(Date.parse(`${d}T00:00:00Z`) + n * 864e5);
const spanDays = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5);

/**
 * Days `from` through `toInclusive` as half-open [start, end) ranges cut at month starts. The list
 * reads `filters.date_range` as midnight instants with `to` exclusive, so a month is [1st, 1st of
 * the next month) and a single day is [d, d + 1).
 */
export function monthRanges(from: string, toInclusive: string): Array<[string, string]> {
  const end = addDays(toInclusive, 1);
  const out: Array<[string, string]> = [];
  let a = from;
  while (a < end) {
    const [y, m] = a.split("-").map(Number) as [number, number];
    const next = isoDay(Date.UTC(y, m, 1));
    const b = next < end ? next : end;
    out.push([a, b]);
    a = b;
  }
  return out;
}

async function countPosted(t: Transport, from: string, to: string): Promise<Result<number>> {
  const ctx = `/affiliate/videos/list count ${from}..${to}`;
  const r = await post(t, "/affiliate/videos/list", { just_count: true, filters: { date_range: { from, to } } });
  if (!r.ok) return fail(r.error.kind, ctx, r.error.detail);
  const n = r.value?.data?.total_count;
  return typeof n === "number" ? ok(n) : fail("drift", ctx, "expected data.total_count");
}

/** Every page of one range, oldest post first; returns how many distinct videos the range gave. */
async function pullRange(t: Transport, from: string, to: string, count: number, rows: Map<string, VideoRow>): Promise<Result<number>> {
  const PAGE = 100;
  const got = new Set<string>();
  for (let page = 1; page <= Math.ceil(count / PAGE) + 1; page++) {
    const ctx = `/affiliate/videos/list ${from}..${to} page ${page}`;
    const r = await post(t, "/affiliate/videos/list", {
      page_size: PAGE,
      page_number: page,
      filters: { date_range: { from, to }, sort_by: "post_time", sort_direction: "asc" },
    });
    if (!r.ok) return fail(r.error.kind, ctx, r.error.detail);
    const data = r.value?.data;
    if (!data || !Array.isArray(data.results)) return fail("drift", ctx, "expected data.results[]");
    for (const v of data.results) {
      const id = String(v?.video_id ?? v?.id ?? "");
      if (!id) continue;
      if (typeof v.handle !== "string" || typeof v.post_time !== "string") return fail("drift", ctx, "video row without handle or post_time");
      got.add(id);
      if (!rows.has(id)) rows.set(id, { id, handle: v.handle, postTime: v.post_time, gmv: typeof v.gmv === "number" ? v.gmv : 0 });
    }
    if (!data.has_more || !data.results.length) break;
  }
  return ok(got.size);
}

/**
 * The affiliate video roster posted from `from` through `to` (inclusive days). Each month is counted
 * first; a range over CHUNK posts is halved by date until it fits, and a range that comes back short
 * of its count is halved and fetched again. A single day that still cannot be read whole stops the
 * pull: a partial roster would undercount creators without saying so.
 */
export async function pullVideos(t: Transport, from: string, to: string): Promise<Result<VideoRow[]>> {
  const rows = new Map<string, VideoRow>();
  const queue: Array<{ from: string; to: string; count: number }> = [];
  const halve = async (c: { from: string; to: string }): Promise<Result<Array<{ from: string; to: string; count: number }>>> => {
    const mid = addDays(c.from, Math.floor(spanDays(c.from, c.to) / 2));
    const left = await countPosted(t, c.from, mid);
    if (!left.ok) return left;
    const right = await countPosted(t, mid, c.to);
    if (!right.ok) return right;
    return ok([{ from: c.from, to: mid, count: left.value }, { from: mid, to: c.to, count: right.value }]);
  };
  for (const [a, b] of monthRanges(from, to)) {
    const n = await countPosted(t, a, b);
    if (!n.ok) return n;
    if (n.value > 0) queue.push({ from: a, to: b, count: n.value });
  }
  while (queue.length) {
    const c = queue.shift()!;
    const splittable = spanDays(c.from, c.to) >= 2;
    if (c.count > CHUNK && splittable) {
      const h = await halve(c);
      if (!h.ok) return h;
      queue.unshift(...h.value.filter((x) => x.count > 0));
      continue;
    }
    if (c.count > MAX_OFFSET) return fail("http", `/affiliate/videos/list ${c.from}..${c.to}`, `${c.count} videos were posted in one day; the list cannot page past offset ${MAX_OFFSET}`);
    const got = await pullRange(t, c.from, c.to, c.count, rows);
    if (!got.ok) return got;
    if (got.value >= c.count * COVERAGE) continue;
    if (!splittable) return fail("drift", `/affiliate/videos/list ${c.from}..${c.to}`, `the list returned ${got.value} of the ${c.count} videos it counted for this day`);
    const h = await halve(c);
    if (!h.ok) return h;
    queue.unshift(...h.value.filter((x) => x.count > 0));
  }
  if (!rows.size) return fail("empty", "/affiliate/videos/list", `no affiliate videos between ${from} and ${to}`);
  return ok([...rows.values()]);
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
  const PAGE = 100;
  const out: AdsMonth[] = [];
  for (const w of windows) {
    const ctx = `/ads/campaigns ${w.from}..${w.to}`;
    const rows: any[] = [];
    let totals: { ad_spend?: unknown; ad_revenue?: unknown } | null = null;
    for (let page = 1; ; page++) {
      if (page > 50) return fail("drift", ctx, `more than ${50 * PAGE} campaigns; the list did not stop paging`);
      const r = await post(t, "/ads/campaigns", { date_range: { from: w.from, to: w.to }, page, page_size: PAGE });
      if (!r.ok) return r;
      const data = r.value?.data;
      const list = data?.campaigns;
      if (!Array.isArray(list)) return fail("drift", ctx, "expected data.campaigns[]");
      if (page === 1 && data.totals && typeof data.totals === "object") totals = data.totals;
      rows.push(...list);
      const total = typeof data.total_count === "number" ? data.total_count : null;
      if (!list.length || (total != null ? rows.length >= total : list.length < PAGE)) break;
    }
    const live = rows
      .filter((c: any) => typeof c?.ad_spend === "number" && c.ad_spend > 0)
      .map((c: any) => ({ name: String(c.campaign_name ?? "unnamed"), spend: c.ad_spend, revenue: Number(c.ad_revenue ?? 0), orders: Number(c.orders ?? 0), roasTarget: typeof c.roas_target === "number" ? c.roas_target : null }));
    // Shop totals are the month's figures: campaign rows need not add up to them.
    const sum = (k: "spend" | "revenue" | "orders") => live.reduce((s: number, c: any) => s + c[k], 0);
    out.push({
      key: w.key,
      spend: typeof totals?.ad_spend === "number" ? totals.ad_spend : sum("spend"),
      revenue: typeof totals?.ad_revenue === "number" ? totals.ad_revenue : sum("revenue"),
      orders: sum("orders"),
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
  /** Set when last year's windows could not be read; the forecast then runs without a seasonal comp. */
  lastYearError?: PullError;
}
