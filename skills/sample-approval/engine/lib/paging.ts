/**
 * The one way an engine reads "every row in a time range" from a list endpoint.
 *
 * Rule: never page deep. A range is cut into time slices small enough that each one is read in a
 * few pages, so no request skips more than SLICE_ROWS rows. Deep offsets are slow on the server
 * (it reads and discards every skipped row), they drift while rows are being written (rows move
 * between pages, so some are skipped and some repeat), and the API refuses them past
 * API_MAX_OFFSET. See reference/data-sync.md for the rules and their sources.
 *
 * How: count the range first. More than SLICE_ROWS rows means split it in half by time and count
 * each half, down to MIN_SPAN_MS. Each slice is then read page by page in a stable order and
 * de-duplicated by id, because adjacent slices share their boundary instant. A slice that comes
 * back short of its own count is split and read again, at most MAX_SHORT_SPLITS times in a row.
 *
 * Two more readers cover lists that have no time to cut by:
 *   withinSlice  a guard for a short, bounded read (a queue, a lookup): it throws before a request
 *                that would skip more than SLICE_ROWS rows, so the bound is enforced, not assumed.
 *   readRanked   a list ranked by a metric (creators by GMV in a window). It asks for RANKED_PAGE rows
 *                a request and stops at the caller's threshold, so a few requests replace dozens. An
 *                endpoint with no count and no band filter cannot be cut any other way; a read that
 *                still goes past SLICE_ROWS is reported in `deep`, never hidden.
 *
 * This file is the same in every engine that has it (scripts/check-paging.ts fails on a
 * copy that differs). Change skills/weekly-exec-report/engine/lib/cruva/paging.ts first, then copy.
 */

/** No request skips more rows than this. */
export const SLICE_ROWS = 1_000;
/** The API answers 400 "Maximum offset is 10000" past this. Reaching it is a bug, never a plan. */
export const API_MAX_OFFSET = 10_000;
/** A slice is never cut shorter than this; a busier minute than SLICE_ROWS is read deep and reported. */
export const MIN_SPAN_MS = 60_000;
/**
 * How many times in a row a short slice is split and read again. A fresh count clears paging drift
 * in one split; a count that never agrees with the list would otherwise walk every such slice down
 * to MIN_SPAN_MS, tens of requests a row. Past this the slice is kept as read and reported short.
 */
export const MAX_SHORT_SPLITS = 3;

export interface SliceReader<T> {
  /** Rows in [from, to], both ISO instants. */
  count(from: string, to: string): Promise<number>;
  /** One page of [from, to] in a stable order. `page` starts at 1. */
  page(from: string, to: string, page: number, pageSize: number): Promise<T[]>;
  id(row: T): string;
  pageSize?: number;
  /** Pause between pages, in ms. Default 300; tests pass 0. */
  pauseMs?: number;
  log?: (line: string) => void;
}

export interface SliceReport {
  slices: number;
  requests: number;
  /** The largest number of rows any one request skipped. */
  maxOffset: number;
  /** Slices that could not be cut under SLICE_ROWS (one minute held more) and were read deep. */
  deep: string[];
  /** Slices still short of their own count after MAX_SHORT_SPLITS re-reads. The caller logs these: rows are missing. */
  short: string[];
}

/** ISO instant, to the second: the form the list endpoints accept in `date_range`. */
export const isoInstant = (ms: number): string => `${new Date(ms).toISOString().slice(0, 19)}Z`;
/** Midnight UTC of a YYYY-MM-DD day, as ms. */
export const dayMs = (day: string): number => Date.parse(`${day}T00:00:00Z`);

/** Offset a page request skips. Throws before the request when it would pass the API's own cap. */
export function offsetOf(page: number, pageSize: number, label = "list"): number {
  const offset = (page - 1) * pageSize;
  if (offset > API_MAX_OFFSET) throw new Error(`${label}: page ${page} skips ${offset} rows, past the ${API_MAX_OFFSET} cap. Cut the range into smaller time slices instead of paging deeper.`);
  return offset;
}

/** Read every row in [fromMs, toMs] in slices of at most SLICE_ROWS rows. */
export async function walkSlices<T>(fromMs: number, toMs: number, reader: SliceReader<T>): Promise<{ rows: Map<string, T>; report: SliceReport }> {
  const pageSize = reader.pageSize ?? 100;
  const pauseMs = reader.pauseMs ?? 300;
  const log = reader.log ?? (() => {});
  const rows = new Map<string, T>();
  const report: SliceReport = { slices: 0, requests: 0, maxOffset: 0, deep: [], short: [] };
  const count = async (a: number, b: number) => { report.requests++; return reader.count(isoInstant(a), isoInstant(b)); };
  const splittable = (a: number, b: number) => b - a >= 2 * MIN_SPAN_MS;

  const queue: { a: number; b: number; n: number; retry: number }[] = [{ a: fromMs, b: toMs, n: await count(fromMs, toMs), retry: 0 }];
  while (queue.length) {
    const s = queue.shift()!;
    if (s.n <= 0) continue;
    const label = `${isoInstant(s.a)}..${isoInstant(s.b)}`;
    const halve = async (retry: number) => {
      const mid = s.a + Math.floor((s.b - s.a) / 2 / 1000) * 1000;
      queue.unshift({ a: s.a, b: mid, n: await count(s.a, mid), retry }, { a: mid, b: s.b, n: await count(mid, s.b), retry });
    };
    if (s.n > SLICE_ROWS && splittable(s.a, s.b)) { await halve(s.retry); continue; }
    if (s.n > SLICE_ROWS) report.deep.push(`${label} (${s.n} rows)`);

    const got = new Map<string, T>();
    for (let page = 1; ; page++) {
      report.maxOffset = Math.max(report.maxOffset, offsetOf(page, pageSize, label));
      report.requests++;
      const batch = await reader.page(isoInstant(s.a), isoInstant(s.b), page, pageSize);
      for (const r of batch) got.set(reader.id(r), r);
      if (batch.length < pageSize) break;
      // The count is in hand and the next page would pass the cap: stop here, not on a refused request.
      if (got.size >= s.n && page * pageSize > API_MAX_OFFSET) break;
      if (pauseMs) await new Promise((r) => setTimeout(r, pauseMs));
    }
    // A slice short of its own count, by even one row, lost rows to paging drift: read it again in two
    // smaller pieces (each is counted afresh, so a row deleted since the first count stops the retry).
    if (got.size < s.n && s.retry < MAX_SHORT_SPLITS && splittable(s.a, s.b)) {
      log(`    ${label}: ${got.size}/${s.n}, splitting`);
      for (const [k, v] of got) rows.set(k, v);
      await halve(s.retry + 1);
      continue;
    }
    if (got.size < s.n) report.short.push(`${label} (${got.size}/${s.n})`);
    report.slices++;
    for (const [k, v] of got) rows.set(k, v);
  }
  return { rows, report };
}

/** The offset a bounded read's next request skips. Throws when it would pass SLICE_ROWS: narrow the query instead. */
export function withinSlice(page: number, pageSize: number, label = "list"): number {
  const offset = (page - 1) * pageSize;
  if (offset > SLICE_ROWS) throw new Error(`${label}: page ${page} skips ${offset} rows, past the ${SLICE_ROWS}-row slice. This read is meant to be short; narrow the query or read the range by time slice.`);
  return offset;
}

/** Rows a ranked request asks for. The timeseries endpoints return 1,000 a request (probed 2026-12-01). */
export const RANKED_PAGE = 1_000;

export interface RankedReader<T> {
  /** One page of the ranked list. `page` starts at 1. */
  page(page: number, pageSize: number): Promise<T[]>;
  /** Stop after a page for which this is true (the last row fell below what the caller needs). */
  stopWhen?: (page: T[]) => boolean;
  /** Stop once this many rows are in hand. Default 20,000. */
  maxRows?: number;
  pageSize?: number;
  pauseMs?: number;
}

export interface RankedReport {
  requests: number;
  maxOffset: number;
  /** True when the read ended on a short page or the caller's threshold; false when maxRows cut it. */
  complete: boolean;
  /** Set when a request skipped more than SLICE_ROWS rows: the list was longer than two pages. */
  deep: string | null;
}

/** Read a ranked list from the top until a short page, the caller's threshold, or maxRows. */
export async function readRanked<T>(label: string, reader: RankedReader<T>): Promise<{ rows: T[]; report: RankedReport }> {
  const pageSize = reader.pageSize ?? RANKED_PAGE;
  const maxRows = reader.maxRows ?? 20_000;
  const pauseMs = reader.pauseMs ?? 300;
  const rows: T[] = [];
  const report: RankedReport = { requests: 0, maxOffset: 0, complete: false, deep: null };
  for (let page = 1; ; page++) {
    report.maxOffset = Math.max(report.maxOffset, offsetOf(page, pageSize, label));
    report.requests++;
    const batch = await reader.page(page, pageSize);
    rows.push(...batch);
    if (batch.length < pageSize || reader.stopWhen?.(batch)) { report.complete = true; break; }
    if (rows.length >= maxRows) break;
    if (pauseMs) await new Promise((r) => setTimeout(r, pauseMs));
  }
  if (report.maxOffset > SLICE_ROWS) report.deep = `${label}: ${rows.length} rows, deepest offset ${report.maxOffset}`;
  return { rows: rows.slice(0, maxRows), report };
}
