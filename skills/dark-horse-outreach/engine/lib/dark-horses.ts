/**
 * dark-horses: the competitor-creator scout pipeline, minus the HTML.
 *
 * Composed from the library competitor-scout engine (lib/dark-horses.ts). The
 * math (resolve each competitor's top SKU, diff two weekly windows of per-SKU
 * creator GMV, keep the floor-to-ceiling growth band) is unchanged. What moved:
 *
 *   - FETCH and COMPUTE are split. `pullRaw()` makes every network call and
 *     returns a `RawPulls` capture; `computeDarkHorses()` is pure over it. That
 *     split is what makes `--dump-fixture` / `--fixture` and the golden render
 *     possible.
 *   - The two weekly pulls run sequentially (the library ran them in parallel,
 *     which bursts past the ~3 req/s cap).
 *   - The HTML block is gone: it hardcoded an off-canon palette and named the
 *     data vendor. The poach list renders on the house chassis in render.ts.
 *   - Sorting has a handle tiebreak so equal-growth rows order deterministically.
 *
 * Read-only: GET /account/shops and POST /intelligence/* search/list only.
 */

import {
  http,
  searchMarketplaceProducts,
  fetchProductCreators,
  defaultSleep,
  SLEEP_BETWEEN_CALLS_MS,
  type CruvaCredentials,
  type Region,
  type Sleeper,
} from "./fetchers.ts";
import { requireKeys } from "./api-guard.ts";
import type { DateRange, ScoutWindows } from "./windows.ts";
import { tierOf, type Tier } from "./tiers.ts";

// --------------------------------------------------------------------------- //
// Config
// --------------------------------------------------------------------------- //

/** One competitor brand + the substrings that pick its SKU out of the search.
 *  Case-insensitive against `product_name + shop_name`. Empty needles = the
 *  brand name itself is the needle. */
export interface ScoutCompetitor {
  brand: string;
  needles: string[];
}

export interface ScoutThresholds {
  /** Minimum week-over-week growth (fraction; 0.5 = +50%). Default 0.5. */
  minGrowth?: number;
  /** Week-1 floor; guards near-zero denominators. Default $50. */
  minWeek1Gmv?: number;
  /** Week-2 floor: real revenue this week. Default $500. */
  minWeek2Gmv?: number;
  /** Week-2 ceiling: above it a creator is established, not a dark horse. Default $10,000. */
  maxWeek2Gmv?: number;
}

export interface ResolvedThresholds {
  minGrowth: number;
  minWeek1Gmv: number;
  minWeek2Gmv: number;
  maxWeek2Gmv: number;
}

export function resolveThresholds(t: ScoutThresholds | undefined): ResolvedThresholds {
  return {
    minGrowth: t?.minGrowth ?? 0.5,
    minWeek1Gmv: t?.minWeek1Gmv ?? 50,
    minWeek2Gmv: t?.minWeek2Gmv ?? 500,
    maxWeek2Gmv: t?.maxWeek2Gmv ?? 10_000,
  };
}

export interface ScoutInput {
  brand: string;
  region: Region;
  searchTerm: string;
  competitors: ScoutCompetitor[];
  windows: ScoutWindows;
  thresholds?: ScoutThresholds;
}

// --------------------------------------------------------------------------- //
// Raw capture (the fixture shape)
// --------------------------------------------------------------------------- //

export interface RawPulls {
  schema: 1;
  region: Region;
  search_term: string;
  windows: ScoutWindows;
  /** The single search page used for SKU resolution, verbatim. */
  search_rows: unknown[];
  /** Creator rows per resolved product id, per window, verbatim. */
  creators: Record<string, { week1: unknown[]; week2: unknown[] }>;
}

// --------------------------------------------------------------------------- //
// Helpers
// --------------------------------------------------------------------------- //

function num(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "string") {
    const n = parseFloat(v.replace(/[$,]/g, ""));
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : v == null ? "" : String(v);
}

export function median(xs: number[]): number {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Growth desc, then handle asc: deterministic under ties. */
export function byGrowth(a: { growth: number; handle: string }, b: { growth: number; handle: string }): number {
  return b.growth - a.growth || (a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0);
}

// --------------------------------------------------------------------------- //
// Domain types
// --------------------------------------------------------------------------- //

export interface CreatorRow {
  handle: string;
  gmv: number; // product_gmv for the window
  follower_cnt: number;
  med_gmv_revenue: number; // platform-wide 30d GMV
  category: string[];
}

export interface DarkHorse {
  handle: string;
  week1_gmv: number;
  week2_gmv: number;
  growth: number; // fraction (0.5 = +50%)
  source_brand: string;
  source_product: string;
  follower_cnt: number;
  med_gmv_revenue: number;
  category: string[];
  tier: Tier;
}

export interface Pick {
  brand: string;
  product_id: string;
  product_name: string;
  gmv: number;
}

export interface DiffStats {
  week1: number; // creators in week 1
  week2: number; // creators in week 2
  both: number; // present in both windows
  belowFloor: number; // Wk1 GMV < floor
  grew: number; // cleared floor + growth + Wk2 floor
  excludedBig: number; // grew but Wk2 GMV > ceiling
  kept: number;
}

export function parseCreator(raw: unknown): CreatorRow | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const handle = str(o.handle).trim();
  if (!handle) return null;
  const cat = Array.isArray(o.category) ? o.category.map(str) : [];
  return {
    handle,
    gmv: num(o.product_gmv),
    follower_cnt: num(o.follower_cnt),
    med_gmv_revenue: num(o.med_gmv_revenue),
    category: cat,
  };
}

// --------------------------------------------------------------------------- //
// Credentials
// --------------------------------------------------------------------------- //

/**
 * Resolve credentials. An explicit shopId short-circuits; otherwise the first
 * active shop from GET /account/shops is used (drift-guarded).
 */
export async function resolveCredentials(apiKey: string, shopId?: string): Promise<CruvaCredentials> {
  if (!apiKey) throw new Error("FAIL: no Cruva API key supplied.");
  let resolved = shopId ?? "";
  if (!resolved) {
    const r = await http("GET", "/account/shops", undefined, { apiKey, shopId: "" });
    if (!r.ok) throw new Error(`/account/shops -> HTTP ${r.status}: ${r.rawText.slice(0, 300)}`);
    const body = requireKeys((r.body ?? {}) as Record<string, unknown>, ["data"], "GET /account/shops envelope");
    const shops = (body.data ?? []) as Array<Record<string, unknown>>;
    const active = shops.find((s) => s.is_active !== false) ?? shops[0];
    if (!active) throw new Error("FAIL: /account/shops returned no shops for this key.");
    requireKeys(active, ["shop_id"], "GET /account/shops row shape");
    resolved = str(active.shop_id);
  }
  return { apiKey, shopId: resolved };
}

// --------------------------------------------------------------------------- //
// Steps
// --------------------------------------------------------------------------- //

/** The union span both weeks cover: SKU discovery searches over this. */
export function unionSpan(w: ScoutWindows): DateRange {
  return { from: w.week1.from, to: w.week2.to };
}

/**
 * Pick each competitor's top-GMV SKU from ONE search page. Pure. A brand whose
 * needles match nothing is reported in `unmatched`, not thrown.
 */
export function resolvePicks(
  searchRows: unknown[],
  competitors: ScoutCompetitor[],
): { picks: Pick[]; unmatched: string[] } {
  const products = searchRows
    .map((r) => r as Record<string, unknown>)
    .filter((p) => str(p.product_id));
  const picks: Pick[] = [];
  const unmatched: string[] = [];
  for (const { brand, needles } of competitors) {
    const ns = (needles.length ? needles : [brand]).map((n) => n.toLowerCase());
    const matches = products
      .filter((p) => {
        const hay = `${str(p.product_name)} ${str(p.shop_name)}`.toLowerCase();
        return ns.some((n) => hay.includes(n));
      })
      .sort((a, b) => num(b.gmv) - num(a.gmv) || (str(a.product_id) < str(b.product_id) ? -1 : 1));
    const top = matches[0];
    if (!top) {
      unmatched.push(brand);
      continue;
    }
    picks.push({ brand, product_id: str(top.product_id), product_name: str(top.product_name), gmv: num(top.gmv) });
  }
  return { picks, unmatched };
}

export function diffWindows(
  brand: string,
  productName: string,
  week1: CreatorRow[],
  week2: CreatorRow[],
  th: ResolvedThresholds,
): { kept: DarkHorse[]; stats: DiffStats } {
  const w1ByHandle = new Map(week1.map((c) => [c.handle, c]));
  const w2ByHandle = new Map(week2.map((c) => [c.handle, c]));
  const stats: DiffStats = {
    week1: w1ByHandle.size,
    week2: w2ByHandle.size,
    both: 0,
    belowFloor: 0,
    grew: 0,
    excludedBig: 0,
    kept: 0,
  };
  const kept: DarkHorse[] = [];
  for (const [handle, c2] of w2ByHandle) {
    const c1 = w1ByHandle.get(handle);
    if (!c1) continue;
    stats.both++;
    if (c1.gmv < th.minWeek1Gmv || c1.gmv <= 0) { stats.belowFloor++; continue; }
    const growth = (c2.gmv - c1.gmv) / c1.gmv;
    if (c2.gmv < th.minWeek2Gmv || growth < th.minGrowth) continue;
    stats.grew++;
    if (c2.gmv > th.maxWeek2Gmv) { stats.excludedBig++; continue; }
    const follower_cnt = c2.follower_cnt || c1.follower_cnt;
    kept.push({
      handle,
      week1_gmv: c1.gmv,
      week2_gmv: c2.gmv,
      growth,
      source_brand: brand,
      source_product: productName,
      follower_cnt,
      med_gmv_revenue: c2.med_gmv_revenue || c1.med_gmv_revenue,
      category: c2.category.length ? c2.category : c1.category,
      tier: tierOf(follower_cnt),
    });
  }
  kept.sort(byGrowth);
  stats.kept = kept.length;
  return { kept, stats };
}

// --------------------------------------------------------------------------- //
// Fetch (network) and compute (pure)
// --------------------------------------------------------------------------- //

/** Every network call the skill makes. Returns the fixture-shaped capture. */
export async function pullRaw(
  creds: CruvaCredentials,
  input: ScoutInput,
  sleep: Sleeper = defaultSleep,
): Promise<RawPulls> {
  const span = unionSpan(input.windows);
  let searchRows: unknown[];
  try {
    searchRows = await searchMarketplaceProducts(creds, {
      region: input.region,
      search: input.searchTerm,
      sort: "gmv",
      tsStart: span.from,
      tsEnd: span.to,
      pageSize: 50,
    });
  } catch (err) {
    throw tierError(err);
  }
  const { picks, unmatched } = resolvePicks(searchRows, input.competitors);
  for (const b of unmatched) console.warn(`  ! No '${input.searchTerm}' product matched ${b}: skipping.`);
  if (picks.length === 0) {
    throw new Error(`FAIL: no competitor products matched "${input.searchTerm}". Adjust needles or search_term.`);
  }
  const creators: RawPulls["creators"] = {};
  for (const p of picks) {
    await sleep(SLEEP_BETWEEN_CALLS_MS);
    try {
      const week1 = await fetchProductCreators(creds, {
        region: input.region, productId: p.product_id, tsStart: input.windows.week1.from, tsEnd: input.windows.week1.to, sleep,
      });
      await sleep(SLEEP_BETWEEN_CALLS_MS);
      const week2 = await fetchProductCreators(creds, {
        region: input.region, productId: p.product_id, tsStart: input.windows.week2.from, tsEnd: input.windows.week2.to, sleep,
      });
      creators[p.product_id] = { week1, week2 };
    } catch (err) {
      throw tierError(err);
    }
  }
  return {
    schema: 1,
    region: input.region,
    search_term: input.searchTerm,
    windows: input.windows,
    search_rows: searchRows,
    creators,
  };
}

function tierError(err: unknown): Error {
  const msg = err instanceof Error ? err.message : String(err);
  if (/HTTP 40[13]/.test(msg)) {
    return new Error(
      "FAIL: an intelligence endpoint rejected the key (40x). /intelligence/* is gated per key: " +
        "confirm this key has intelligence access. Nothing was faked.\n  " + msg,
    );
  }
  return err instanceof Error ? err : new Error(msg);
}

export interface ScoutResult {
  picks: Pick[];
  unmatched: string[];
  thresholds: ResolvedThresholds;
  perBrand: Array<{ pick: Pick; kept: DarkHorse[]; stats: DiffStats }>;
  /** Every kept row, one per (handle, brand), sorted by growth. */
  all: DarkHorse[];
  /** Creators scanned across every product and both windows (unique handles). */
  creatorsScanned: number;
}

/** Pure: RawPulls + config -> dark horses. */
export function computeDarkHorses(raw: RawPulls, competitors: ScoutCompetitor[], thresholds?: ScoutThresholds): ScoutResult {
  const th = resolveThresholds(thresholds);
  const { picks, unmatched } = resolvePicks(raw.search_rows, competitors);
  const perBrand: ScoutResult["perBrand"] = [];
  const seen = new Set<string>();
  for (const pick of picks) {
    const pulls = raw.creators[pick.product_id];
    if (!pulls) throw new Error(`fixture has no creator pulls for ${pick.brand} product ${pick.product_id}`);
    const w1 = pulls.week1.map(parseCreator).filter((c): c is CreatorRow => c !== null);
    const w2 = pulls.week2.map(parseCreator).filter((c): c is CreatorRow => c !== null);
    for (const c of [...w1, ...w2]) seen.add(c.handle);
    const { kept, stats } = diffWindows(pick.brand, pick.product_name, w1, w2, th);
    perBrand.push({ pick, kept, stats });
  }
  const all = perBrand.flatMap((b) => b.kept).sort(byGrowth);
  return { picks, unmatched, thresholds: th, perBrand, all, creatorsScanned: seen.size };
}

/**
 * One row per handle for outreach: a creator ramping on two competitors is one
 * DM, not two. Keeps the fastest-growing row and lists every source brand.
 */
export interface Prospect extends DarkHorse {
  source_brands: string[];
}

export function prospects(all: DarkHorse[]): Prospect[] {
  const byHandle = new Map<string, Prospect>();
  for (const r of [...all].sort(byGrowth)) {
    const hit = byHandle.get(r.handle);
    if (hit) {
      if (!hit.source_brands.includes(r.source_brand)) hit.source_brands.push(r.source_brand);
      continue;
    }
    byHandle.set(r.handle, { ...r, source_brands: [r.source_brand] });
  }
  return [...byHandle.values()].sort(byGrowth);
}

// --------------------------------------------------------------------------- //
// CSV
// --------------------------------------------------------------------------- //

export function buildCsv(rows: DarkHorse[]): string {
  const header = [
    "handle", "tier", "followers", "week1_gmv", "week2_gmv", "growth_pct",
    "source_brand", "source_product", "platform_30d_gmv", "category",
  ];
  const lines = [header.join(",")];
  for (const r of [...rows].sort(byGrowth)) {
    lines.push([
      csvCell(r.handle),
      r.tier,
      String(Math.round(r.follower_cnt)),
      r.week1_gmv.toFixed(2),
      r.week2_gmv.toFixed(2),
      (r.growth * 100).toFixed(1),
      csvCell(r.source_brand),
      csvCell(r.source_product),
      r.med_gmv_revenue.toFixed(2),
      csvCell(r.category.join("; ")),
    ].join(","));
  }
  return lines.join("\n") + "\n";
}
