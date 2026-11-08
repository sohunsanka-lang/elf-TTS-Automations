/**
 * Every affiliate video posted in a date range, one compact row per video, cached by posted month.
 * Vendored from CSC-TTS-Automations `lib/cruva/video-history.ts` (main 2ee6b48). Changes: the
 * cache directory is passed in (clients/<client>/data/...), and the compact analysis rollup
 * (`an`) is dropped because this engine reads Cruva's full text through `videosByIds` instead.
 *
 * `POST /affiliate/videos/list` filters on the video's posted date through a NESTED `date_range`
 * (the flat `date_from`/`date_to` form is ignored on this shop, CLAUDE.md, verified 2026-09-21),
 * returns zero-GMV posts too, and pages at up to 100 rows. The range is a TIMESTAMP range,
 * [from 00:00, to 00:00], so a month is queried as [1st, 1st of next month] and rows are
 * de-duplicated by id. Paging stops at an offset of 10,000, so a busy range is split by date.
 *
 * A month is re-pulled when it is missing, when it is one of the `refreshMonths` most recent, or
 * when its stored count no longer matches the server's count.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { post, type CruvaConfig } from "./client.ts";
import { requireRowKeys, SchemaDriftError } from "./guard.ts";

const PAGE = 100;

export interface HistVideo {
  id: string;
  handle: string;
  /** YYYY-MM-DD */
  posted: string;
  /** shop GMV of this video to date, as of the month's pull. null = Cruva did not return it (never a zero fill). */
  gmv: number | null;
  units: number | null;
  views: number | null;
  product: string | null;
  url: string;
  /** The full caption as Cruva returned it. It is the only input a restricted post is classified from. */
  title: string;
}

/** Bump when the stored row shape changes; months cached under an older version are re-pulled. */
const CACHE_VERSION = 2;

/** A number, or null when the field is missing, null or not numeric. A missing metric is not zero. */
export const metric = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

interface MonthFile {
  v?: number;
  month: string;
  pulledAt: string;
  serverCount: number;
  rows: HistVideo[];
}

const mmddyyyy = (s: string): string => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s ?? "");
  return m ? `${m[3]}-${m[1]}-${m[2]}` : "";
};

/** Half-open month: [1st, 1st of next month]. */
const monthRange = (month: string) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return { from: `${month}-01`, to: `${next}-01` };
};

export async function countPosted(cfg: CruvaConfig, from: string, to: string): Promise<number> {
  const res = await post<{ data: { total_count: number } }>(cfg, "/affiliate/videos/list", {
    just_count: true,
    filters: { date_range: { from, to } },
  });
  const n = res.data?.total_count;
  if (typeof n !== "number") throw new SchemaDriftError("/affiliate/videos/list just_count", ["total_count"], Object.keys(res.data ?? {}));
  return n;
}

const MAX_OFFSET = 10_000;
/** Deep pages drift; small chunks page cleanly (measured on CSC 2026-09-24). */
const CHUNK = 2_000;

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

async function chunks(cfg: CruvaConfig, from: string, to: string, count: number): Promise<{ from: string; to: string; count: number }[]> {
  if (count <= CHUNK) return [{ from, to, count }];
  const span = daysBetween(from, to);
  if (span < 2) {
    if (count > MAX_OFFSET) throw new Error(`/affiliate/videos/list: ${count} posts in ${from}..${to} exceed the ${MAX_OFFSET} paging cap.`);
    return [{ from, to, count }];
  }
  const mid = addDays(from, Math.floor(span / 2));
  const left = await countPosted(cfg, from, mid);
  const right = await countPosted(cfg, mid, to);
  return [...(await chunks(cfg, from, mid, left)), ...(await chunks(cfg, mid, to, right))];
}

async function pullRange(cfg: CruvaConfig, range: { from: string; to: string }, count: number, out: Map<string, HistVideo>, label: string, log: (s: string) => void) {
  const pages = Math.ceil(count / PAGE);
  for (let page = 1; page <= pages + 1; page++) {
    const res = await post<{ data: { results: Record<string, any>[]; has_more: boolean } }>(cfg, "/affiliate/videos/list", {
      page_size: PAGE,
      page_number: page,
      filters: { date_range: range, sort_by: "post_time", sort_direction: "asc" },
    });
    const rows = res.data?.results;
    if (!Array.isArray(rows)) throw new SchemaDriftError(`/affiliate/videos/list ${label} p${page}`, ["results"], Object.keys(res.data ?? {}));
    requireRowKeys(rows, ["video_id", "handle", "post_time", "gmv", "units_sold", "view_count"], "/affiliate/videos/list row");
    for (const r of rows) {
      out.set(String(r.video_id), {
        id: String(r.video_id),
        handle: String(r.handle ?? "").toLowerCase(),
        posted: mmddyyyy(r.post_time),
        gmv: metric(r.gmv),
        units: metric(r.units_sold),
        views: metric(r.view_count),
        product: r.product ?? null,
        url: String(r.video_url ?? `https://www.tiktok.com/@${r.handle}/video/${r.video_id}`),
        title: String(r.title ?? ""),
      });
    }
    if (page % 25 === 0) log(`    ${label}: page ${page}/${pages}`);
    if (!res.data.has_more || rows.length < PAGE) break;
    await new Promise((r) => setTimeout(r, 300));
  }
}

async function pullMonth(cfg: CruvaConfig, month: string, serverCount: number, log: (s: string) => void): Promise<HistVideo[]> {
  const range = monthRange(month);
  const out = new Map<string, HistVideo>();
  const queue = await chunks(cfg, range.from, range.to, serverCount);
  while (queue.length) {
    const c = queue.shift()!;
    const got = new Map<string, HistVideo>();
    await pullRange(cfg, c, c.count, got, `${c.from}..${c.to}`, log);
    if (got.size < c.count * 0.995 && daysBetween(c.from, c.to) >= 2) {
      const mid = addDays(c.from, Math.floor(daysBetween(c.from, c.to) / 2));
      log(`    ${c.from}..${c.to}: ${got.size}/${c.count}, re-splitting`);
      queue.unshift(
        { from: c.from, to: mid, count: await countPosted(cfg, c.from, mid) },
        { from: mid, to: c.to, count: await countPosted(cfg, mid, c.to) },
      );
      continue;
    }
    for (const [k, v] of got) out.set(k, v);
  }
  return [...out.values()];
}

export interface HistoryResult {
  videos: HistVideo[];
  months: { month: string; serverCount: number; stored: number; fromCache: boolean }[];
}

/** Load (and top up) the history from `startMonth` through the month containing `through`. */
export async function loadVideoHistory(
  cfg: CruvaConfig,
  opts: { startMonth: string; through: string; cacheDir: string; refreshMonths?: number; log?: (s: string) => void },
): Promise<HistoryResult> {
  const log = opts.log ?? ((s: string) => console.log(s));
  mkdirSync(opts.cacheDir, { recursive: true });
  const end = opts.through.slice(0, 7);
  const months: string[] = [];
  for (let [y, m] = opts.startMonth.split("-").map(Number) as [number, number]; `${y}-${String(m).padStart(2, "0")}` <= end; m === 12 ? (y++, (m = 1)) : m++) {
    months.push(`${y}-${String(m).padStart(2, "0")}`);
  }
  const refresh = new Set(months.slice(-(opts.refreshMonths ?? 2)));
  const all = new Map<string, HistVideo>();
  const report: HistoryResult["months"] = [];
  for (const month of months) {
    const r = monthRange(month);
    const serverCount = await countPosted(cfg, r.from, r.to);
    const file = join(opts.cacheDir, `${month}.json`);
    let data: MonthFile | null = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
    const fresh = data && data.v === CACHE_VERSION && !refresh.has(month) && data.serverCount === serverCount;
    if (!fresh) {
      log(`  pulling ${month} (${serverCount} videos)`);
      const rows = serverCount ? await pullMonth(cfg, month, serverCount, log) : [];
      data = { v: CACHE_VERSION, month, pulledAt: new Date().toISOString(), serverCount, rows };
      writeFileSync(file, JSON.stringify(data));
    }
    // A walk that lost more than 1% of the month is a broken walk, not a partial one.
    if (data!.serverCount && data!.rows.length < data!.serverCount * 0.99) {
      throw new Error(`video history ${month}: stored ${data!.rows.length} of ${data!.serverCount} videos. Delete ${file} and re-run.`);
    }
    report.push({ month, serverCount, stored: data!.rows.length, fromCache: !!fresh });
    for (const v of data!.rows) all.set(v.id, v);
  }
  return { videos: [...all.values()], months: report };
}

const ID_BATCH = 100;

/** Raw `/affiliate/videos/list` rows (transcript, overview, hooks, selling points) by id, 100 per call. */
export async function videosByIds(cfg: CruvaConfig, ids: readonly string[], log: (s: string) => void = () => {}): Promise<Map<string, Record<string, any>>> {
  const out = new Map<string, Record<string, any>>();
  const unique = [...new Set(ids.map(String))];
  for (let i = 0; i < unique.length; i += ID_BATCH) {
    const batch = unique.slice(i, i + ID_BATCH);
    const res = await post<{ data: { results: Record<string, any>[] } }>(cfg, "/affiliate/videos/list", {
      page_size: ID_BATCH,
      filters: { video_ids: batch },
    });
    const rows = res.data?.results;
    if (!Array.isArray(rows)) throw new SchemaDriftError(`/affiliate/videos/list video_ids batch ${i}`, ["results"], Object.keys(res.data ?? {}));
    requireRowKeys(rows, ["video_id", "transcript"], "/affiliate/videos/list video_ids row");
    for (const r of rows) out.set(String(r.video_id), r);
    log(`  video_ids batch ${i / ID_BATCH + 1}/${Math.ceil(unique.length / ID_BATCH)}: ${rows.length} returned, ${out.size}/${unique.length} total`);
    await new Promise((r) => setTimeout(r, 300));
  }
  return out;
}
