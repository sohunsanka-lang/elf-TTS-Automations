/**
 * Cruva REST I/O for /sample-approval. Reads `POST /affiliate/samples/list`;
 * writes `POST /affiliate/samples/approve` and `POST /affiliate/samples/ignore`
 * (both probed 2026-10-03 on a production shop, see reference/cruva/CHANGELOG.md).
 *
 * The two write functions are the only Cruva ACTION calls in this repo outside
 * read-only skills. sample-approval.ts calls them only when config `apply` is true AND
 * the `--apply` flag is passed.
 */

import { withinSlice } from "./paging.ts";
import type { SampleRow } from "./types.ts";

export const BASE_URL = "https://api.cruva.com/v1";
export const PAGE_SIZE = 100;
/** Cruva rejects page_number * page_size > 1000 on this route. */
export const MAX_ROWS = 1000;
export const WRITE_CHUNK = 50;
const REQUEST_TIMEOUT_MS = 30_000;
const RATE_LIMIT_BACKOFF_MS = [1_000, 2_000, 4_000];
const GAP_MS = 400; // ~2.5 r/s under Cruva's ~3 r/s burst cap

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
export type Sleeper = (ms: number) => Promise<void>;

export interface Client {
  apiKey: string;
  shopId: string;
  fetcher?: Fetcher;
  sleep?: Sleeper;
}

const realSleep: Sleeper = (ms) => new Promise((r) => setTimeout(r, ms));

export class CruvaError extends Error {}
/** The query matched more rows than the route can page through. */
export class TooManyRowsError extends CruvaError {}

export async function post(c: Client, path: string, body: Record<string, unknown>): Promise<any> {
  const fetcher = c.fetcher ?? ((u, i) => fetch(u, i));
  const sleep = c.sleep ?? realSleep;
  for (let attempt = 0; ; attempt++) {
    const res = await fetcher(`${BASE_URL}${path}`, {
      method: "POST",
      headers: { "x-api-key": c.apiKey, "x-shop-id": c.shopId, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const text = await res.text();
    if (res.status === 429 && attempt < RATE_LIMIT_BACKOFF_MS.length) {
      const ra = Number(res.headers.get("retry-after"));
      await sleep(Number.isFinite(ra) && ra > 0 ? ra * 1000 : RATE_LIMIT_BACKOFF_MS[attempt]!);
      continue;
    }
    if (!res.ok) throw new CruvaError(`POST ${path} → HTTP ${res.status}: ${text.slice(0, 300)}`);
    try {
      return JSON.parse(text);
    } catch {
      throw new CruvaError(`POST ${path} → non-JSON 2xx body: ${text.slice(0, 300)}`);
    }
  }
}

const REQUIRED = ["apply_id", "creator_id", "status", "timestamp", "med_gmv_revenue"] as const;

/** Validate one row; an unknown shape is schema drift, not an empty result. */
export function toRow(raw: any, context: string): SampleRow {
  if (!raw || typeof raw !== "object") throw new CruvaError(`${context}: row is not an object`);
  for (const k of REQUIRED) {
    if (!(k in raw)) throw new CruvaError(`${context}: row missing "${k}" (schema drift; see reference/cruva/CHANGELOG.md)`);
  }
  // Identity and state are required. A missing handle is tolerated defensively: it only blocks the
  // handle-history query, and decide() leaves a qualifying request without one for a human.
  for (const k of ["apply_id", "creator_id", "status", "timestamp"] as const) {
    const v = raw[k];
    if (v == null || (typeof v !== "string" && typeof v !== "number") || String(v).trim() === "") {
      throw new CruvaError(`${context}: row has an empty or non-scalar "${k}" (${JSON.stringify(v)}); refusing to group or decide on it`);
    }
  }
  const gmv = raw.med_gmv_revenue;
  return {
    ...raw,
    apply_id: String(raw.apply_id),
    creator_id: String(raw.creator_id),
    handle: raw.handle == null ? "" : String(raw.handle).trim(),
    status: String(raw.status),
    timestamp: String(raw.timestamp),
    med_gmv_revenue: typeof gmv === "number" ? gmv : gmv == null || gmv === "" ? null : Number(gmv),
    sampled_product: String(raw.sampled_product ?? raw.product_info?.product_id ?? ""),
    source: raw.source ?? null,
    sample_approved: raw.sample_approved ?? null,
    sample_shipped: raw.sample_shipped ?? null,
    sample_received: raw.sample_received ?? null,
    sample_posted: raw.sample_posted ?? null,
  };
}

/** Page through /affiliate/samples/list. Throws if the result would pass the 1,000-row cap. */
export async function listSamples(c: Client, filters: Record<string, unknown>, context: string): Promise<SampleRow[]> {
  return (await listSamplesUpTo(c, filters, context, false)).rows;
}

/**
 * Page through /affiliate/samples/list. With `partialOk`, stops at the 1,000-row cap and returns
 * the rows it has plus `more: true`; otherwise passing the cap throws TooManyRowsError.
 */
export async function listSamplesUpTo(
  c: Client,
  filters: Record<string, unknown>,
  context: string,
  partialOk: boolean,
): Promise<{ rows: SampleRow[]; more: boolean; total: number | null }> {
  const sleep = c.sleep ?? realSleep;
  const rows: SampleRow[] = [];
  let total: number | null = null;
  for (let page = 1; ; page++) {
    if (page * PAGE_SIZE > MAX_ROWS) {
      if (partialOk) return { rows, more: true, total };
      throw new TooManyRowsError(`${context}: more than ${MAX_ROWS} rows; the route cannot page past that. Narrow the query.`);
    }
    withinSlice(page, PAGE_SIZE, context); // the cap above keeps this read inside one slice; this enforces it
    const j = await post(c, "/affiliate/samples/list", {
      page_number: page,
      shop_id: c.shopId,
      page_size: PAGE_SIZE,
      sort_by: "timestamp",
      filters,
    });
    const data = j?.data;
    if (!data || !Array.isArray(data.results)) {
      throw new CruvaError(`${context}: unrecognized envelope (expected data.results[]): ${JSON.stringify(j).slice(0, 200)}`);
    }
    if (typeof data.has_more !== "boolean") {
      throw new CruvaError(`${context}: response has no boolean has_more, so the listing may be incomplete (schema drift)`);
    }
    if (typeof data.total_count === "number") total = data.total_count;
    rows.push(...data.results.map((r: unknown) => toRow(r, context)));
    if (!data.has_more) break;
    await sleep(GAP_MS);
  }
  return { rows, more: false, total };
}

export interface PendingQueue {
  pending: SampleRow[];
  alreadyIgnored: number;
  /** Set when the queue was larger than one listing can page (1,000 rows). */
  truncated: { total: number | null; fetched: number } | null;
}

/**
 * The To Review queue, minus requests already ignored or hidden.
 *
 * A queue over the 1,000-row paging cap is handled without stopping the run: every request from
 * a creator at or over `thresholdGmv` is fetched with `filters.affiliate_performance.min_gmv`
 * (verified 2026-10-03 to return exactly the rows whose `med_gmv_revenue` clears it), so no
 * qualifying creator is missed, and the first 1,000 rows of the full queue supply this run's
 * ignores. Ignored requests leave the queue, so the rest drain on later runs.
 */
export async function fetchPending(c: Client, thresholdGmv: number): Promise<PendingQueue> {
  const base = { sample_status: ["To Review"] };
  const first = await listSamplesUpTo(c, base, "pending queue", true);
  let all = first.rows;
  let truncated: PendingQueue["truncated"] = null;
  if (first.more) {
    const qualifying = await listSamples(
      c,
      { ...base, affiliate_performance: { min_gmv: thresholdGmv } },
      "pending queue, creators at or over the threshold",
    );
    const byId = new Map(all.map((r) => [r.apply_id, r]));
    for (const r of qualifying) byId.set(r.apply_id, r);
    all = [...byId.values()];
    truncated = { total: first.total, fetched: all.length };
  }
  const pending = all.filter((r) => r.ignore !== true && r.hidden !== true);
  return { pending, alreadyIgnored: all.length - pending.length, truncated };
}

/**
 * Every sample row for one creator. The `handle` filter is a SUBSTRING match
 * (verified 2026-10-03: "judith" also returns other handles), so rows are kept
 * by exact creator_id. A short handle can match more rows than the route pages
 * through; that returns null (history unknown) so one creator is left for a
 * human instead of failing the whole run.
 */
export async function fetchHistory(c: Client, handle: string, creatorId: string): Promise<SampleRow[] | null> {
  try {
    const rows = await listSamples(c, { handle }, `history @${handle}`);
    return rows.filter((r) => r.creator_id === creatorId);
  } catch (e) {
    if (e instanceof TooManyRowsError) return null;
    throw e;
  }
}

const DAY_MS = 86_400_000;
const addDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const SWEEP_WINDOW_DAYS = 7;

/**
 * Every request APPROVED between `from` and `to` (YYYY-MM-DD), whatever its
 * handle today. There is no creator_id filter on this route (probed
 * 2026-10-03: creator_id / creator_ids / creator_oecuid are ignored), and the
 * handle filter only sees the current handle, so a creator who renamed after an
 * approval would slip the cooldown. This sweep closes that: it walks
 * `filters.approval_time` in week windows (halving any window over the 1,000-row
 * cap) and dedupes by apply_id. The first production shop had ~4,200 approvals in the 183 days to 2026-10-03,
 * so a run makes ~45 calls here (measured 2026-10-03). Rows without a sample_approved date
 * never match approval_time; fetchHistory() covers those.
 */
export async function fetchApprovalsBetween(c: Client, from: string, to: string): Promise<SampleRow[]> {
  const sleep = c.sleep ?? realSleep;
  const byId = new Map<string, SampleRow>();
  const walk = async (a: string, b: string, days: number): Promise<void> => {
    try {
      const rows = await listSamples(c, { approval_time: { from: a, to: b } }, `approvals ${a}..${b}`);
      for (const r of rows) byId.set(r.apply_id, r);
    } catch (e) {
      if (!(e instanceof TooManyRowsError) || days <= 1) throw e;
      const half = Math.ceil(days / 2);
      const mid = addDay(a, half);
      await walk(a, mid, half);
      await walk(mid, b, days - half);
    }
    await sleep(GAP_MS);
  };
  for (let d = from; d <= to; d = addDay(d, SWEEP_WINDOW_DAYS)) {
    const end = addDay(d, SWEEP_WINDOW_DAYS);
    await walk(d, end > addDay(to, 1) ? addDay(to, 1) : end, SWEEP_WINDOW_DAYS);
  }
  return [...byId.values()];
}

/** A write that stopped part-way. `confirmed` is what Cruva confirmed before the stop. */
export class PartialWriteError extends CruvaError {
  constructor(message: string, readonly confirmed: number) {
    super(message);
  }
}

async function writeChunks(
  c: Client,
  path: string,
  ids: string[],
  countOf: (j: any) => unknown,
): Promise<number> {
  const sleep = c.sleep ?? realSleep;
  let done = 0;
  for (let i = 0; i < ids.length; i += WRITE_CHUNK) {
    const chunk = ids.slice(i, i + WRITE_CHUNK);
    let j: any;
    try {
      j = await post(c, path, { apply_ids: chunk });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new PartialWriteError(`${msg} (${done} confirmed before this chunk; this chunk's outcome is unknown, check Cruva)`, done);
    }
    const n = countOf(j);
    if (typeof n !== "number") {
      throw new PartialWriteError(`${path}: response has no count after ${done} done: ${JSON.stringify(j).slice(0, 200)}`, done);
    }
    done += n;
    if (n !== chunk.length) {
      throw new PartialWriteError(`${path}: sent ${chunk.length}, Cruva confirmed ${n} (${done} confirmed so far). Stopping.`, done);
    }
    if (i + WRITE_CHUNK < ids.length) await sleep(GAP_MS);
  }
  return done;
}

/** Approve: ships product at the shop's expense. Irreversible. */
export function approve(c: Client, ids: string[]): Promise<number> {
  return writeChunks(c, "/affiliate/samples/approve", ids, (j) => j?.data?.success_count);
}

/** Ignore: drops requests out of the To Review queue. Reversible (/affiliate/samples/unignore). Never permanent. */
export function ignore(c: Client, ids: string[]): Promise<number> {
  return writeChunks(c, "/affiliate/samples/ignore", ids, (j) => j?.data?.updated_count);
}
