/**
 * The shop's full affiliate-video history, one compact row per video, cached by
 * posted month. This is what makes named-creator retention measurable on Cruva.
 *
 * Why a walk: the two timeseries endpoints are window-blind. Creator rows on the
 * CRM list have a last-post date and no first-post date.
 * `POST /affiliate/videos/list` DOES filter on the
 * video's posted date, returns zero-GMV posts too, and pages at up to 100 rows
 *. The date range is a TIMESTAMP range, [from 00:00, to 00:00]: `to` is NOT an
 * inclusive day. {from:'2025-11-10', to:'2025-11-11'} returns the 10th only (plus any post at
 * exactly midnight), and from == to returns almost nothing. So a month is queried as
 * [1st, 1st of next month] and results are de-duplicated by video id. Paging stops at an
 * offset of 10,000 rows per query ("Maximum offset is 10000", measured 2026-09-24), so a range with more posts than that is split by date until
 * each piece fits. History starts in 2025-09/10 on this shop.
 *
 * Cache: data/cruva/video-history/<YYYY-MM>.json. A month is re-pulled when it is
 * missing, when it is one of the `refreshMonths` most recent, or when its stored
 * count no longer matches the server's count for that month. So the first run
 * walks everything (~1,350 pages, several minutes) and later runs walk two months.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { post, type CruvaConfig } from "./client.ts";
import { requireRowKeys, SchemaDriftError } from "./guard.ts";

const ROOT = resolve(import.meta.dir, "../..");
const CACHE = resolve(ROOT, "data/cruva/video-history");
const PAGE = 100;

/** Cruva's own content analysis of a video. Present only once Cruva has analysed it (analysis_time set). */
export interface VideoAnalysis {
  hooks: { hook: string; score: number }[];
  sellingPoints: { point: string; score: number }[];
  tone: string | null;
  lighting: string | null;
  integration: string | null;
  faceVisible: boolean | null;
  productIn3s: boolean | null;
  productScreenSec: number | null;
  onScreenText: boolean;
}

export interface HistVideo {
  id: string;
  handle: string;
  /** YYYY-MM-DD */
  posted: string;
  /** shop GMV of this video to date, as of `pulledAt` of its month */
  gmv: number;
  units: number;
  views: number;
  product: string | null;
  url: string;
  title: string;
  /** Cruva content analysis; absent when the video has not been analysed. */
  an?: VideoAnalysis;
}

/** Bump when the stored row shape changes; months cached under an older version are re-pulled. */
const CACHE_VERSION = 2;
const CACHE_MAX_AGE_MS = 7 * 86_400_000;

const bool = (v: unknown): boolean | null => (v === true || v === "true" ? true : v === false || v === "false" ? false : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const list = (v: unknown): any[] => {
  if (Array.isArray(v)) return v;
  if (typeof v === "string" && v.trim().startsWith("[")) { try { return JSON.parse(v); } catch { return []; } }
  return [];
};

/** Normalise Cruva's analysis fields (REST row or MCP CSV row) into a VideoAnalysis, or undefined if unanalysed. */
export function toAnalysis(r: Record<string, any>): VideoAnalysis | undefined {
  if (!r.analysis_time) return undefined;
  const secs = Number(r.product_screen_time_seconds);
  return {
    hooks: list(r.hooks).filter((h) => h && h.hook).map((h) => ({ hook: String(h.hook), score: Number(h.score ?? 0) })),
    sellingPoints: list(r.top_selling_points).filter((p) => p && (p.selling_point || p.point)).map((p) => ({ point: String(p.selling_point ?? p.point), score: Number(p.score ?? 0) })),
    tone: str(r.tone),
    lighting: str(r.lighting_quality),
    integration: str(r.product_integration_type),
    faceVisible: bool(r.face_visible),
    productIn3s: bool(r.product_visible_3s),
    productScreenSec: r.product_screen_time_seconds === null || r.product_screen_time_seconds === "" || !Number.isFinite(secs) ? null : secs,
    onScreenText: !!str(r.on_screen_text),
  };
}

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

/** Half-open month: [1st, 1st of next month]. The endpoint treats `to` as a midnight instant. */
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
/** Deep pages drift (a 15-day chunk of ~5,300 posts lost 3%, measured 2026-09-24); small chunks page cleanly. */
const CHUNK = 2_000;

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Split [from,to] into date chunks that each hold at most MAX_OFFSET posts. */
async function chunks(cfg: CruvaConfig, from: string, to: string, count: number): Promise<{ from: string; to: string; count: number }[]> {
  if (count <= CHUNK) return [{ from, to, count }];
  const span = daysBetween(from, to);
  if (span < 2) {
    if (count > MAX_OFFSET) throw new Error(`/affiliate/videos/list: ${count} posts in ${from}..${to} exceed the ${MAX_OFFSET} paging cap.`);
    return [{ from, to, count }];
  }
  // Ranges are [from, to] midnight instants, so halves share the boundary day.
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
    requireRowKeys(rows, ["video_id", "handle", "post_time", "gmv"], "/affiliate/videos/list row");
    for (const r of rows) {
      out.set(String(r.video_id), {
        id: String(r.video_id),
        handle: String(r.handle ?? "").toLowerCase(),
        posted: mmddyyyy(r.post_time),
        gmv: Number(r.gmv ?? 0),
        units: Number(r.units_sold ?? 0),
        views: Number(r.view_count ?? 0),
        product: r.product ?? null,
        url: String(r.video_url ?? `https://www.tiktok.com/@${r.handle}/video/${r.video_id}`),
        title: String(r.title ?? "").slice(0, 200),
        ...(toAnalysis(r) ? { an: toAnalysis(r) } : {}),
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
      // Short chunk: split it and walk the halves instead.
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
  firstMonth: string;
}

/** Load (and top up) the full history from `startMonth` through the month containing `through`. */
export async function loadVideoHistory(
  cfg: CruvaConfig,
  opts: { startMonth?: string; through: string; refreshMonths?: number; log?: (s: string) => void },
): Promise<HistoryResult> {
  const log = opts.log ?? ((s: string) => console.log(s));
  mkdirSync(CACHE, { recursive: true });
  const start = opts.startMonth ?? "2025-09";
  const end = opts.through.slice(0, 7);
  const months: string[] = [];
  for (let [y, m] = start.split("-").map(Number) as [number, number]; `${y}-${String(m).padStart(2, "0")}` <= end; m === 12 ? (y++, (m = 1)) : m++) {
    months.push(`${y}-${String(m).padStart(2, "0")}`);
  }
  const refresh = new Set(months.slice(-(opts.refreshMonths ?? 2)));
  const all = new Map<string, HistVideo>();
  const report: HistoryResult["months"] = [];
  for (const month of months) {
    const r = monthRange(month);
    const serverCount = await countPosted(cfg, r.from, r.to);
    const file = resolve(CACHE, `${month}.json`);
    let data: MonthFile | null = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
    // A video's GMV moves without a new video being added, so an unchanged count is not proof the cache is current:
    // a cached month is reused only while it is under a week old.
    const young = data != null && Date.now() - Date.parse(data.pulledAt) < CACHE_MAX_AGE_MS;
    const fresh = data && data.v === CACHE_VERSION && !refresh.has(month) && data.serverCount === serverCount && young;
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
  const firstMonth = report.find((m) => m.serverCount > 0)?.month ?? start;
  return { videos: [...all.values()], months: report, firstMonth };
}

/**
 * Full content analysis for known video ids posted in [from, to), read via `/affiliate/videos/list`
 * rather than `/timeseries/videos`: this endpoint honors the date filter and returns zero-GMV posts
 *, so it reaches the low-GMV, long-tail videos that spark codes disproportionately link to —
 * `/timeseries/videos` is GMV-sorted and window-blind, and its `handle` filter is ignored,
 * so a specific low-GMV video may sit thousands of rows deep with no way to jump to it directly.
 *
 * Unlike `loadVideoHistory`, this keeps the RAW row (transcript, content_overview, on_screen_text,
 * hooks with their explanation, top_selling_points) rather than `toAnalysis`'s compact boolean/score
 * rollup, because the spark-code-intake classifier reads the actual text.
 */
const ID_BATCH = 100;

/**
 * Direct id lookup — `filters.video_ids` (confirmed live 2026-09-28, p23): 100 ids in, 100 rows
 * out, no `date_range` required. This is now the only way this codebase fetches per-video content;
 * the date-range walk above stays for `countPosted`/`loadVideoHistory`'s aggregate use, but content
 * lookups always go through this, never a GMV-sorted or window-blind scan.
 */
export async function videosByIds(
  cfg: CruvaConfig,
  ids: readonly string[],
  log: (s: string) => void = () => {},
): Promise<Map<string, Record<string, any>>> {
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

/**
 * Full content analysis for known video ids, read via the id filter above rather than a date-range
 * walk or `/timeseries/videos`. That endpoint is GMV-sorted and window-blind, and its
 * `handle` filter is ignored — a specific low-GMV video can sit thousands of rows deep there
 * with no direct lookup. `from`/`to` are accepted for the caller's own bookkeeping only; they are
 * not sent to Cruva.
 *
 * Unlike `loadVideoHistory`, this keeps the RAW row (transcript, content_overview, on_screen_text,
 * hooks with their explanation, top_selling_points, product_notes) rather than `toAnalysis`'s
 * compact boolean/score rollup, because the spark-code-intake classifier reads the actual text.
 */
export async function pullContentForVideoIds(
  cfg: CruvaConfig,
  from: string,
  to: string,
  targetIds: ReadonlySet<string>,
  log: (s: string) => void = () => {},
): Promise<{ found: Map<string, Record<string, any>>; totalPosted: number }> {
  const [found, total] = await Promise.all([videosByIds(cfg, [...targetIds], log), countPosted(cfg, from, to)]);
  return { found, totalPosted: total };
}
