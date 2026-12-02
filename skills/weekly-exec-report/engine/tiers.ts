#!/usr/bin/env bun
/**
 * /weekly-exec-report tiers step: the L3+ creator pyramid and this week's sample funnel, from Cruva REST.
 *
 *   bun skills/weekly-exec-report/engine/tiers.ts --client <slug> --end YYYY-MM-DD
 *
 * Run after the engine (it needs facts.json for W and the video history it cached). Writes tiers.json
 * next to facts.json; deck.ts reads it. Read-only.
 *
 * Tier = TikTok affiliate level by the creator's platform-wide 30-day affiliate GMV, which Cruva carries
 * on every creator row as `med_gmv_revenue` (get_creator_tiers, US ladder, checked 2026-11-12). The
 * rows' `med_gmv_revenue_range` is a different bucket index (index 4 spans $34K to $79K on the same
 * day), so the dollar bands are the source.
 *
 * - Creators per level: the shop's CRM creator list filtered to L3+ by `filters.affiliate_performance.min_gmv`.
 *   The list holds prospects too (104,528 creators unfiltered on 2026-11-12, most never contacted back), so
 *   each level also counts the ones that have posted for the shop (row `video_count` > 0).
 * - Posted in W, GMV: creators in that level with a video posted in W, and GMV to date from those videos
 *   (the video history, refreshed at run time, so GMV is to the pull date).
 * - Affiliate GMV in W: the shop's affiliate orders placed in W (REST /affiliate/orders/list, shop-local days,
 *   cancelled/refunded/returned lines dropped), summed by creator handle and put on that creator's level. Creators
 *   who sold but are not in the L3+ CRM list land in the "Below L3" row, so level rows + below L3 = the week's
 *   eligible affiliate order GMV. This is the number Alexandra's template asks for ("Affiliate GMV, Nov 2-8").
 * - Samples in W: sample rows whose `sample_shipped` date falls in W (found by sweeping approvals from
 *   three weeks before W, since a sample ships after it is approved).
 * - Funnel: every sample shipped in W → the creator posted it (`sample_posted`, as of the pull) → that
 *   creator has a W-or-later video with GMV.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadCruvaConfig, post, type CruvaConfig } from "./lib/cruva/client.ts";
import { SLICE_ROWS, dayMs, readRanked, walkSlices, withinSlice } from "./lib/cruva/paging.ts";
import { loadVideoHistory } from "./lib/cruva/video-history.ts";
import { configPathFromArgs, loadReportConfig } from "./config.ts";
import type { Facts } from "./weekly-exec-report.ts";

const ROOT = resolve(import.meta.dir, "../../..");

/** US ladder floors, get_creator_tiers 2026-11-12. L5 starts at $150,001 and L6 at $400,001 as the tool prints them. */
export const TIER_FLOORS: Array<[string, number]> = [["L7", 1_500_001], ["L6", 400_001], ["L5", 150_001], ["L4", 60_000], ["L3", 25_000], ["L2", 5_000], ["L1", 1_000], ["L0", 0]];
export const tierOf = (gmv: number | null | undefined): string => TIER_FLOORS.find(([, f]) => (gmv ?? 0) >= f)![0];

export interface TierRow {
  level: string;
  creators: number;
  everPosted: number;
  postedW: number;
  /** GMV to date from videos posted in W (kept for the older slide wording). */
  gmvW: number;
  /** Eligible affiliate order GMV placed in W by creators at this level. */
  orderGmvW: number;
  /** Creators at this level with at least one eligible affiliate order in W. */
  earnersW: number;
  samplesW: number;
  /** Creators at this level in the previous week's tiers.json; absent on a first run. */
  creatorsPrev?: number;
}
export interface TiersFile {
  pulledAt: string;
  window: { from: string; to: string };
  basis: string;
  rows: TierRow[];
  /** L3+ totals. */
  total: TierRow;
  /** Below L3, or not in the shop's L3+ CRM list. */
  belowL3: { samplesW: number; postedW: number; orderGmvW: number; earnersW: number };
  /** Levels are read from creator rows on this day. */
  levelsAsOf: string;
  /** asOf = pull date: posting status and GMV are as of the run, not the end of W. */
  funnel: { shipped: number; posted: number; earning: number; asOf: string };
  check: { shippedRows: number; shippedStat: number; orderLines: number; orderGmvEligible: number; orderGmvSummary: number; ineligibleGmv: number };
}

const day = (ts: unknown) => (typeof ts === "string" && ts.length >= 10 ? ts.slice(0, 10) : null);
const addDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const rowsOf = (j: any): any[] => (Array.isArray(j?.data?.results) ? j.data.results : Array.isArray(j?.data) ? j.data : Array.isArray(j?.results) ? j.results : []);

/**
 * /affiliate/crm/list refuses any offset past 10,000 rows ("400: Maximum offset is 10000", hit 2026-11-30 when CSC's
 * L3+ list reached 10,267 creators; it was 3,854 on 2026-11-12). So the L3+ list is read in GMV bands that each fit
 * under the cap: `affiliate_performance.max_gmv` is honoured (probed 2026-11-30: $25K-60K = 5,090, $60K+ = 5,178), and
 * a band is split in half until every piece holds at most 1,000 creators, so no request skips more than a slice
 * (one production shop, 2026-12-01: 10,417 creators at $25K and up, none sharing a dollar value at the floor).
 */
export const CRM_OFFSET_CAP = 10_000;
/**
 * A band is split until it holds at most this many creators, so no request skips more than a slice
 * (lib/cruva/paging.ts next to this engine). The route returns 100 rows a request at most (probed 2026-12-01).
 */
export const CRM_BAND_ROWS = SLICE_ROWS;
const CRM_PAGE = 100;
type CrmRow = { id: string; handle: string; gmv: number; posted: boolean };
type CrmPage = { rows: any[]; total: number | null; hasMore: boolean };
type CrmFetch = (band: { min: number; max: number | null }, page: number) => Promise<CrmPage>;

const crmFetch = (cfg: CruvaConfig): CrmFetch => async (band, page) => {
  const perf: Record<string, number> = { min_gmv: band.min };
  if (band.max !== null) perf.max_gmv = band.max;
  // unsorted pages overlap (3,854 rows held 3,080 unique creators, probed 2026-11-12); sorting by med_gmv_revenue makes them stable.
  // Highest first is the default and "desc" is honoured (probed 2026-11-30); the open top band reads its top from page 1, so ask for it.
  // paging-ok: crmAtOrAbove counts each GMV band and splits it to CRM_BAND_ROWS creators; a band with no count, or one within a dollar, is read deep and logged.
  const j: any = await post(cfg, "/affiliate/crm/list", { page_size: CRM_PAGE, page_number: page, sort_by: "med_gmv_revenue", sort_direction: "desc", filters: { affiliate_performance: perf } });
  const total = Number(j?.total_count ?? j?.data?.total_count);
  // has_more sits at the top level of this route's envelope (probed 2026-11-12)
  return { rows: rowsOf(j), total: Number.isFinite(total) ? total : null, hasMore: !!(j?.has_more ?? j?.data?.has_more) };
};

/** Every creator with platform 30-day GMV >= `floor`, deduplicated, read in GMV bands of at most CRM_BAND_ROWS creators. */
export async function crmAtOrAbove(fetch: CrmFetch, floor: number, log: (s: string) => void = () => {}): Promise<CrmRow[]> {
  const byId = new Map<string, CrmRow>();
  let expected = 0;
  let reported: number | null = null;
  const walk = async (min: number, max: number | null): Promise<void> => {
    const first = await fetch({ min, max }, 1);
    const total = first.total;
    if (min === floor && max === null) reported = total;
    const label = `crm/list $${min}..${max ?? "top"}`;
    // With no count the band cannot be cut; read it as it comes, up to the route's own cap.
    let deep = total === null;
    if (total !== null && total > CRM_BAND_ROWS) {
      // Too many rows for one band. Open-ended top band: the first page (sorted by GMV, highest first) gives its top.
      const top = max ?? Math.max(...first.rows.map((x) => Number(x.med_gmv_revenue ?? 0))) + 1;
      const narrow = !Number.isFinite(top) || top - min < 2;
      if (narrow && total > CRM_OFFSET_CAP) throw new Error(`crm/list: ${total} creators between $${min} and $${top}, more than the ${CRM_OFFSET_CAP}-row offset cap and too narrow to split`);
      if (!narrow) {
        const mid = Math.floor((min + top) / 2);
        log(`  ${label}: ${total} creators, over ${CRM_BAND_ROWS}; splitting at $${mid}`);
        // Both halves include mid itself (bounds are inclusive), so no fractional GMV can fall between them; the id dedupe drops the overlap.
        await walk(min, mid);
        await walk(mid, max);
        return;
      }
      // More than a slice of creators within one dollar: it cannot be cut further, so it is read deep and said so.
      log(`  ${label}: ${total} creators within one dollar, read past ${CRM_BAND_ROWS} rows`);
      deep = true;
    }
    let page = 1, cur = first, again = 0;
    for (;;) {
      for (const x of cur.rows) {
        const id = String(x.creator_id ?? x.handle);
        // A creator exactly on a split point comes back in both halves; count them once.
        if (byId.has(id)) again++;
        byId.set(id, { id, handle: String(x.handle ?? "").toLowerCase(), gmv: Number(x.med_gmv_revenue ?? 0), posted: Number(x.video_count ?? 0) > 0 });
      }
      if (!cur.hasMore || !cur.rows.length) break;
      if (++page > CRM_OFFSET_CAP / CRM_PAGE) throw new Error(`${label}: still has_more at the ${CRM_OFFSET_CAP}-row offset cap`);
      if (!deep) withinSlice(page, CRM_PAGE, label);
      cur = await fetch({ min, max }, page);
    }
    expected += Math.max(0, (total ?? 0) - again);
  };
  await walk(floor, null);
  // The list moves while it is read (creators cross a band edge, prospects are added), and creators tied on GMV at a
  // page edge can come back twice with another skipped (measured 2026-12-01: three creators at $33,232, one missed; two
  // reads a moment apart differed by 1 to 4 of 10,526). So allow 1% drift, never a lost band.
  // Check against both the bands' own totals and the count Cruva gave for the whole list before any split, so a band
  // that silently comes back short (or empty) cannot shrink what "complete" means.
  for (const [what, n] of [["the bands reported", expected], ["the whole list reported", reported ?? 0]] as const)
    if (n && byId.size < n * 0.99) throw new Error(`crm/list: read ${byId.size} unique creators of ${n} ${what}; the L3+ list is incomplete`);
  return [...byId.values()];
}

const crmL3 = (cfg: CruvaConfig, log?: (s: string) => void) => crmAtOrAbove(crmFetch(cfg), 25_000, log);

/**
 * Sample rows approved from `from` through the day after `to`, read by approval time in slices of at
 * most 1,000 rows (lib/cruva/paging.ts). `filters.approval_time` takes ISO instants and a day's `to`
 * is inclusive (probed 2026-12-01: days 11-10..11-17 counted 2,430, the same as instants through
 * 11-18T00:00Z; the halves of a week summed to the week). One day held 1,462 rows on 2026-11-16.
 */
async function samplesApproved(cfg: CruvaConfig, from: string, to: string): Promise<any[]> {
  const list = (a: string, b: string, extra: Record<string, unknown>) =>
    post<any>(cfg, "/affiliate/samples/list", { shop_id: cfg.shopId, ...extra, filters: { approval_time: { from: a, to: b } } });
  const { rows, report } = await walkSlices<any>(dayMs(from), dayMs(to) + 2 * 86_400_000, {
    pauseMs: 0,
    id: (x) => String(x.apply_id),
    async count(a, b) {
      const n = Number((await list(a, b, { just_count: true }))?.data?.total_count);
      if (!Number.isFinite(n)) throw new Error(`samples approved ${a}..${b}: the count came back without total_count`);
      return n;
    },
    page: async (a, b, page, pageSize) => rowsOf(await list(a, b, { page_size: pageSize, page_number: page, sort_by: "timestamp", sort_direction: "asc" })),
  });
  for (const d of report.deep) console.log(`  WARNING samples approved: one minute held more than a slice and was read deep: ${d}`);
  for (const d of report.short) console.log(`  WARNING samples approved: short read, rows missing against the count: ${d}`);
  return [...rows.values()];
}

/**
 * Affiliate order lines placed in W, shop-local days, with the endpoint's whole-window summary.
 * The route returns 100 lines a request at most and reads `date_range` as whole days: a 12-hour
 * range returned the full day (probed 2026-12-01), so a day is the smallest piece there is. Each day
 * is read on its own (138 lines on a normal day and 955 in that week on one production shop); a day over 1,000 lines is
 * read past a slice and logged.
 */
export async function ordersW(cfg: CruvaConfig, W: { from: string; to: string }, tz: string): Promise<{ lines: Array<{ handle: string; gmv: number; eligible: boolean }>; summary: { gmv: number; ineligible_gmv: number } }> {
  const ask = async (from: string, to: string, page: number, pageSize: number) => {
    // paging-ok: called one shop-local day at a time from readRanked below; a day is the smallest range this route reads.
    const j: any = await post(cfg, "/affiliate/orders/list", { date_range: { from, to }, timezone: tz, page, page_size: pageSize, sort_by: "create_time", sort_direction: "ASC" });
    return j?.data ?? j;
  };
  const head = await ask(W.from, W.to, 1, 1);
  const summary = head?.summary ? { gmv: Number(head.summary.gmv ?? 0), ineligible_gmv: Number(head.summary.ineligible_gmv ?? 0) } : { gmv: 0, ineligible_gmv: 0 };
  const lines: Array<{ handle: string; gmv: number; eligible: boolean }> = [];
  for (let d = W.from; d <= W.to; d = addDay(d, 1)) {
    let more = false;
    const { rows, report } = await readRanked<any>(`orders/list ${d}`, {
      pageSize: 100,
      maxRows: CRM_OFFSET_CAP,
      pauseMs: 0,
      stopWhen: () => !more,
      async page(page, pageSize) {
        const day = await ask(d, d, page, pageSize);
        const r: any[] = Array.isArray(day?.orders) ? day.orders : [];
        more = !!day?.has_more && r.length > 0;
        return r;
      },
    });
    // 100 pages and the endpoint still says has_more: a partial week would understate every level, and the
    // eligible = levels check cannot see it (both sides come from the same list), so stop instead.
    if (!report.complete) throw new Error(`orders/list: still has_more after 100 pages (${rows.length} lines) for ${d}; the week's order lines are incomplete`);
    // A page under 100 lines that still says has_more ends the shared reader early: stop, never understate the day.
    if (more) throw new Error(`orders/list: a short page still said has_more for ${d} (${rows.length} lines read); the week's order lines are incomplete`);
    if (report.deep) console.log(`  WARNING orders/list: one day read past a slice (a day cannot be cut): ${report.deep}`);
    for (const o of rows) lines.push({ handle: String(o?.creator?.handle ?? "").toLowerCase(), gmv: Number(o?.gmv ?? 0), eligible: o?.status !== "ineligible" });
  }
  return { lines, summary };
}

/** W's months through today, refreshed now: GMV to date moves after the report week, and the funnel's "earning" step needs posts made after W. */
async function historyRows(cfg: CruvaConfig, W: { from: string; to: string }, log: (s: string) => void): Promise<Array<{ handle: string; posted: string; gmv: number }>> {
  const today = new Date().toISOString().slice(0, 10);
  const months = (Number(today.slice(0, 4)) - Number(W.from.slice(0, 4))) * 12 + Number(today.slice(5, 7)) - Number(W.from.slice(5, 7)) + 1;
  const h = await loadVideoHistory(cfg, { startMonth: W.from.slice(0, 7), through: today, refreshMonths: months, log });
  return h.videos.map((v) => ({ handle: v.handle.toLowerCase(), posted: v.posted, gmv: v.gmv }));
}

/** Today in the shop's timezone (YYYY-MM-DD): a late-evening Pacific run is still that day, not tomorrow's UTC date. */
const localDay = (tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export async function buildTiers(cfg: CruvaConfig, f: Facts, log = console.log, opts: { timezone?: string; prev?: TiersFile | null } = {}): Promise<TiersFile> {
  const W = f.W;
  const hist = await historyRows(cfg, W, log);
  const inW = hist.filter((v) => v.posted >= W.from && v.posted <= W.to);
  const posterGmv = new Map<string, number>();
  for (const v of inW) posterGmv.set(v.handle, (posterGmv.get(v.handle) ?? 0) + v.gmv);

  log("tiers: CRM creators at L3 and above");
  const crm = await crmL3(cfg, (s) => console.log(s));
  log(`  ${crm.length} L3+ creators`);
  log("tiers: samples approved in the 3 weeks before W through W");
  const samples = await samplesApproved(cfg, addDay(W.from, -21), W.to);
  const shippedW = samples.filter((x) => { const d = day(x.sample_shipped); return d != null && d >= W.from && d <= W.to; });
  log(`  ${samples.length} approved rows, ${shippedW.length} shipped in W (stat says ${f.statsW.samples_shipped.total_count})`);

  log("tiers: affiliate orders placed in W");
  const ord = await ordersW(cfg, W, opts.timezone ?? "America/Los_Angeles");
  const sellerGmv = new Map<string, number>();
  for (const o of ord.lines) if (o.eligible && o.handle) sellerGmv.set(o.handle, (sellerGmv.get(o.handle) ?? 0) + o.gmv);
  const noHandleGmv = ord.lines.filter((o) => o.eligible && !o.handle).reduce((a, o) => a + o.gmv, 0);
  const eligibleGmv = ord.lines.filter((o) => o.eligible).reduce((a, o) => a + o.gmv, 0);
  log(`  ${ord.lines.length} order lines, eligible GMV ${eligibleGmv.toFixed(2)} (summary ${ord.summary.gmv.toFixed(2)} incl. ineligible ${ord.summary.ineligible_gmv.toFixed(2)})`);

  const blank = (level: string): TierRow => ({ level, creators: 0, everPosted: 0, postedW: 0, gmvW: 0, orderGmvW: 0, earnersW: 0, samplesW: 0 });
  const rows: TierRow[] = ["L7", "L6", "L5", "L4", "L3"].map(blank);
  const at = (lvl: string) => rows.find((r) => r.level === lvl);
  const seen = new Set<string>();
  const l3Handles = new Set<string>();
  for (const c of crm) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    l3Handles.add(c.handle);
    const r = at(tierOf(c.gmv));
    if (!r) continue;
    r.creators++;
    if (c.posted || posterGmv.has(c.handle)) r.everPosted++;
    if (posterGmv.has(c.handle)) { r.postedW++; r.gmvW += posterGmv.get(c.handle)!; }
    if (sellerGmv.has(c.handle)) { r.earnersW++; r.orderGmvW += sellerGmv.get(c.handle)!; }
  }
  const belowL3 = { samplesW: 0, postedW: 0, orderGmvW: noHandleGmv, earnersW: 0 };
  for (const [h, g] of sellerGmv) if (!l3Handles.has(h)) { belowL3.orderGmvW += g; belowL3.earnersW++; }
  if (opts.prev) for (const r of rows) { const p = opts.prev.rows.find((x) => x.level === r.level); if (p) r.creatorsPrev = p.creators; }
  for (const s of shippedW) {
    const r = at(tierOf(Number(s.med_gmv_revenue ?? 0)));
    if (r) r.samplesW++;
    else belowL3.samplesW++;
  }
  belowL3.postedW = [...posterGmv.keys()].filter((h) => !l3Handles.has(h)).length;
  const total = rows.reduce(
    (a, r) => ({ ...a, creators: a.creators + r.creators, everPosted: a.everPosted + r.everPosted, postedW: a.postedW + r.postedW, gmvW: a.gmvW + r.gmvW, orderGmvW: a.orderGmvW + r.orderGmvW, earnersW: a.earnersW + r.earnersW, samplesW: a.samplesW + r.samplesW }),
    blank("L3+ total"),
  );
  if (opts.prev) total.creatorsPrev = opts.prev.total.creators;

  // funnel: shipped in W → posted (Cruva's sample_posted) → that creator has a video with GMV posted on or after the ship day
  const earnedSince = (h: string, from: string) => hist.some((v) => v.handle === h && v.posted >= from && v.gmv > 0);
  const posted = shippedW.filter((s) => s.sample_posted);
  const earning = posted.filter((s) => earnedSince(String(s.handle).toLowerCase(), day(s.sample_shipped)!));
  return {
    pulledAt: new Date().toISOString(),
    window: W,
    basis: "TikTok affiliate level by platform-wide 30-day affiliate GMV (Cruva med_gmv_revenue)",
    rows,
    total,
    belowL3,
    levelsAsOf: localDay(opts.timezone ?? "America/Los_Angeles"),
    funnel: { shipped: shippedW.length, posted: posted.length, earning: earning.length, asOf: localDay(opts.timezone ?? "America/Los_Angeles") },
    check: { shippedRows: shippedW.length, shippedStat: f.statsW.samples_shipped.total_count, orderLines: ord.lines.length, orderGmvEligible: eligibleGmv, orderGmvSummary: ord.summary.gmv, ineligibleGmv: ord.summary.ineligible_gmv },
  };
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const arg = (k: string) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : undefined);
  const rc = loadReportConfig(configPathFromArgs(argv), ROOT);
  const end = arg("end");
  if (!end) throw new Error("pass --end YYYY-MM-DD");
  const base = argv.includes("--client") ? `clients/${arg("client")}/` : "";
  const dataDir = resolve(ROOT, `${base}data/weekly-exec-report/${end}`);
  const f = JSON.parse(readFileSync(resolve(dataDir, "facts.json"), "utf8")) as Facts;
  // the previous week's pull, when there is one, gives the level movement column; never back-filled
  const prevEnd = new Date(Date.parse(`${end}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10);
  const prevPath = resolve(ROOT, `${base}data/weekly-exec-report/${prevEnd}/tiers.json`);
  const prev = existsSync(prevPath) ? (JSON.parse(readFileSync(prevPath, "utf8")) as TiersFile) : null;
  const t = await buildTiers(loadCruvaConfig({ shopId: rc.cruva_shop_id }), f, console.log, { timezone: rc.timezone, prev });
  writeFileSync(resolve(dataDir, "tiers.json"), JSON.stringify(t, null, 1));
  for (const r of [...t.rows, t.total]) console.log(`${r.level.padEnd(10)} creators ${r.creators}  ever posted ${r.everPosted}  posted ${r.postedW}  earners ${r.earnersW}  order gmv ${r.orderGmvW.toFixed(0)}  samples ${r.samplesW}`);
  console.log(`below L3: samples ${t.belowL3.samplesW}, posters ${t.belowL3.postedW}, earners ${t.belowL3.earnersW}, order gmv ${t.belowL3.orderGmvW.toFixed(0)}`);
  console.log(`orders: ${t.check.orderLines} lines, eligible ${t.check.orderGmvEligible.toFixed(2)} = levels ${(t.total.orderGmvW + t.belowL3.orderGmvW).toFixed(2)}; summary ${t.check.orderGmvSummary.toFixed(2)} incl. ineligible ${t.check.ineligibleGmv.toFixed(2)}`);
  console.log(`funnel: shipped ${t.funnel.shipped} → posted ${t.funnel.posted} → earning ${t.funnel.earning}; stat shipped ${t.check.shippedStat}`);
}
