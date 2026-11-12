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
 * - Creators per level: the shop's CRM (creators who have worked with the shop), filtered to L3+ by
 *   `filters.affiliate_performance.min_gmv`.
 * - Posted in W, GMV: creators in that level with a video posted in W, and GMV to date from those videos
 *   (the video history, refreshed at run time, so GMV is to the pull date).
 * - Samples in W: sample rows whose `sample_shipped` date falls in W (found by sweeping approvals from
 *   three weeks before W, since a sample ships after it is approved).
 * - Funnel: every sample shipped in W → the creator posted it (`sample_posted`, as of the pull) → that
 *   creator has a W-or-later video with GMV.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadCruvaConfig, post, type CruvaConfig } from "./lib/cruva/client.ts";
import { loadVideoHistory } from "./lib/cruva/video-history.ts";
import { configPathFromArgs, loadReportConfig } from "./config.ts";
import type { Facts } from "./weekly-exec-report.ts";

const ROOT = resolve(import.meta.dir, "../../..");

/** US ladder floors, get_creator_tiers 2026-11-12. L5 starts at $150,001 and L6 at $400,001 as the tool prints them. */
export const TIER_FLOORS: Array<[string, number]> = [["L7", 1_500_001], ["L6", 400_001], ["L5", 150_001], ["L4", 60_000], ["L3", 25_000], ["L2", 5_000], ["L1", 1_000], ["L0", 0]];
export const tierOf = (gmv: number | null | undefined): string => TIER_FLOORS.find(([, f]) => (gmv ?? 0) >= f)![0];

export interface TierRow { level: string; creators: number; postedW: number; gmvW: number; samplesW: number }
export interface TiersFile {
  pulledAt: string;
  window: { from: string; to: string };
  basis: string;
  rows: TierRow[];
  /** L3+ totals. */
  total: TierRow;
  /** Shipped in W by creators below L3. */
  belowL3: { samplesW: number; postedW: number };
  /** asOf = pull date: posting status and GMV are as of the run, not the end of W. */
  funnel: { shipped: number; posted: number; earning: number; asOf: string };
  check: { shippedRows: number; shippedStat: number };
}

const day = (ts: unknown) => (typeof ts === "string" && ts.length >= 10 ? ts.slice(0, 10) : null);
const addDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const rowsOf = (j: any): any[] => (Array.isArray(j?.data?.results) ? j.data.results : Array.isArray(j?.data) ? j.data : Array.isArray(j?.results) ? j.results : []);

async function crmL3(cfg: CruvaConfig): Promise<Array<{ id: string; handle: string; gmv: number }>> {
  const out: Array<{ id: string; handle: string; gmv: number }> = [];
  for (let page = 1; page <= 200; page++) {
    // unsorted pages overlap (3,854 rows held 3,080 unique creators, probed 2026-11-12); sorting by med_gmv_revenue makes them stable
    const j: any = await post(cfg, "/affiliate/crm/list", { page_size: 100, page_number: page, sort_by: "med_gmv_revenue", filters: { affiliate_performance: { min_gmv: 25_000 } } });
    const r = rowsOf(j);
    for (const x of r) out.push({ id: String(x.creator_id ?? x.handle), handle: String(x.handle ?? "").toLowerCase(), gmv: Number(x.med_gmv_revenue ?? 0) });
    // has_more sits at the top level of this route's envelope (probed 2026-11-12)
    if (!(j?.has_more ?? j?.data?.has_more) || !r.length) break;
  }
  return out;
}

/** Sample rows approved in [from, to], walked in week windows, halved when a window passes the 1,000-row cap. */
async function samplesApproved(cfg: CruvaConfig, from: string, to: string): Promise<any[]> {
  const byId = new Map<string, any>();
  const list = async (a: string, b: string): Promise<any[] | null> => {
    const rows: any[] = [];
    for (let page = 1; page <= 10; page++) {
      const j: any = await post(cfg, "/affiliate/samples/list", { shop_id: cfg.shopId, page_size: 100, page_number: page, sort_by: "timestamp", filters: { approval_time: { from: a, to: b } } });
      const r = rowsOf(j);
      rows.push(...r);
      if (r.length < 100) return rows;
    }
    return null; // over the cap
  };
  const walk = async (a: string, b: string, days: number): Promise<void> => {
    const r = await list(a, b);
    if (r === null) {
      if (days <= 1) throw new Error(`samples approved ${a}..${b}: over 1,000 rows in one day`);
      const half = Math.ceil(days / 2);
      await walk(a, addDay(a, half), half);
      await walk(addDay(a, half), b, days - half);
      return;
    }
    for (const x of r) byId.set(String(x.apply_id), x);
  };
  for (let d = from; d <= to; d = addDay(d, 7)) {
    const e = addDay(d, 7) > addDay(to, 1) ? addDay(to, 1) : addDay(d, 7);
    await walk(d, e, 7);
  }
  return [...byId.values()];
}

/** W's months through today, refreshed now: GMV to date moves after the report week, and the funnel's "earning" step needs posts made after W. */
async function historyRows(cfg: CruvaConfig, W: { from: string; to: string }, log: (s: string) => void): Promise<Array<{ handle: string; posted: string; gmv: number }>> {
  const today = new Date().toISOString().slice(0, 10);
  const months = (Number(today.slice(0, 4)) - Number(W.from.slice(0, 4))) * 12 + Number(today.slice(5, 7)) - Number(W.from.slice(5, 7)) + 1;
  const h = await loadVideoHistory(cfg, { startMonth: W.from.slice(0, 7), through: today, refreshMonths: months, log });
  return h.videos.map((v) => ({ handle: v.handle.toLowerCase(), posted: v.posted, gmv: v.gmv }));
}

export async function buildTiers(cfg: CruvaConfig, f: Facts, log = console.log): Promise<TiersFile> {
  const W = f.W;
  const hist = await historyRows(cfg, W, log);
  const inW = hist.filter((v) => v.posted >= W.from && v.posted <= W.to);
  const posterGmv = new Map<string, number>();
  for (const v of inW) posterGmv.set(v.handle, (posterGmv.get(v.handle) ?? 0) + v.gmv);

  log("tiers: CRM creators at L3 and above");
  const crm = await crmL3(cfg);
  log(`  ${crm.length} L3+ creators`);
  log("tiers: samples approved in the 3 weeks before W through W");
  const samples = await samplesApproved(cfg, addDay(W.from, -21), W.to);
  const shippedW = samples.filter((x) => { const d = day(x.sample_shipped); return d != null && d >= W.from && d <= W.to; });
  log(`  ${samples.length} approved rows, ${shippedW.length} shipped in W (stat says ${f.statsW.samples_shipped.total_count})`);

  const rows: TierRow[] = ["L7", "L6", "L5", "L4", "L3"].map((level) => ({ level, creators: 0, postedW: 0, gmvW: 0, samplesW: 0 }));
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
    if (posterGmv.has(c.handle)) { r.postedW++; r.gmvW += posterGmv.get(c.handle)!; }
  }
  const belowL3 = { samplesW: 0, postedW: 0 };
  for (const s of shippedW) {
    const r = at(tierOf(Number(s.med_gmv_revenue ?? 0)));
    if (r) r.samplesW++;
    else belowL3.samplesW++;
  }
  belowL3.postedW = [...posterGmv.keys()].filter((h) => !l3Handles.has(h)).length;
  const total = rows.reduce((a, r) => ({ ...a, creators: a.creators + r.creators, postedW: a.postedW + r.postedW, gmvW: a.gmvW + r.gmvW, samplesW: a.samplesW + r.samplesW }), { level: "L3+ total", creators: 0, postedW: 0, gmvW: 0, samplesW: 0 });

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
    funnel: { shipped: shippedW.length, posted: posted.length, earning: earning.length, asOf: new Date().toISOString().slice(0, 10) },
    check: { shippedRows: shippedW.length, shippedStat: f.statsW.samples_shipped.total_count },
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
  const t = await buildTiers(loadCruvaConfig({ shopId: rc.cruva_shop_id }), f);
  writeFileSync(resolve(dataDir, "tiers.json"), JSON.stringify(t, null, 1));
  for (const r of [...t.rows, t.total]) console.log(`${r.level.padEnd(10)} creators ${r.creators}  posted ${r.postedW}  gmv ${r.gmvW.toFixed(0)}  samples ${r.samplesW}`);
  console.log(`below L3: samples ${t.belowL3.samplesW}, posters ${t.belowL3.postedW}`);
  console.log(`funnel: shipped ${t.funnel.shipped} → posted ${t.funnel.posted} → earning ${t.funnel.earning}; stat shipped ${t.check.shippedStat}`);
}
