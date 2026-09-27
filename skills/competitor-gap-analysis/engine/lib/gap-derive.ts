/**
 * gap-derive: RawGapPulls (the fixture) → GapData (what the rules and tokens read).
 *
 * PURE. No network, no clock: every date comes from the fixture, so a live run and
 * a replay of its capture produce the same bytes.
 *
 * The four levers follow SKILL.md and the biweekly deck (selectCohort / levers /
 * pacing are the deck's, vendored in competitors.ts):
 *   Recruitment = creators        Retention = videos ÷ creators
 *   Conversion  = GMV ÷ videos    Sales     = GMV
 * The target is scored as a % of the peer cohort's median.
 *
 * A shop with no marketplace listing (a new or demo shop) has no target row in the
 * brand search. When the config names its category, the target row is built from
 * the shop's own /shop/stats for the same window (the deck's `selfRow`), and the
 * basis difference is carried as a caveat: its creators are the ones who POSTED in
 * the window, while a peer's marketplace creator count is its cumulative roster.
 */

import type { FunnelResult, ShopProduct, StatRow } from "./cruva-gap.ts";
import type { BrandRow } from "./cruva-intel.ts";
import { levers, pacing, selectCohort, type CohortSelection, type IntelPulls, type Levers, type Pacing } from "./competitors.ts";
import type { DateRange, GapWindows } from "./windows.ts";

export const RAW_SCHEMA = "competitor-gap-analysis/raw@1";

export interface Calibration {
  stat_keys: string[];
  cohort_size: number;
  leaders: number;
  scale_ratio: number;
  pace_ahead: number;
  pace_far_behind: number;
  /** Multipliers on the measured sample-to-post rate for the recruitment-math band. */
  activation_band: [number, number, number];
  /** Posted ÷ delivered below this makes "chase the delivered samples" a step. */
  activation_floor: number;
  /** Top-listing share of catalog sales at or above this makes catalog a step. */
  catalog_material_share: number;
  /** Lever-chart axis ceiling (%). Bars past it are clipped and labelled with the true value. */
  axis_cap: number;
}

/** The run's settings, snapshotted into the fixture so a replay needs no config. */
export interface GapSettings {
  target_brand_name: string;
  category: string | null;
  region: string;
  window_days: number;
  trajectory_weeks: number;
  sample_capacity_per_month: number | null;
  data_caveats: string[];
  calibration: Calibration;
}

/** Everything a run pulled, verbatim after row normalisation. This IS the fixture. */
export interface RawGapPulls {
  schema: typeof RAW_SCHEMA;
  brand: string;
  preparedAt: string;
  windows: GapWindows;
  settings: GapSettings;
  stats: { current: StatRow[]; prior: StatRow[]; weeks: StatRow[][] };
  products: ShopProduct[] | null;
  funnel: FunnelResult | null;
  intel: IntelPulls;
  /** Routes that failed softly. */
  degraded: string[];
}

export type LeverRow = BrandRow & { levers: Levers };

export interface WeekPoint { range: DateRange; gmv: number; videos: number }

export interface CatalogRow { name: string; price: number; units: number; sales: number; share: number; live: boolean }

export interface GapData {
  brand: string;
  /** The run date shown as "Prepared" (pinned in the fixture, so replays are clock-free). */
  preparedAt: string;
  category: string;
  region: string;
  windows: GapWindows;
  /** True when the target row was built from the shop's own stats. */
  selfRow: boolean;
  target: LeverRow;
  targetPrior: BrandRow | null;
  peers: LeverRow[];
  leaders: LeverRow[];
  selection: CohortSelection;
  pacing: Pacing;
  median: { gmv: number | null; creators: number | null; videos: number | null; posting: number | null; conversion: number | null };
  /** Largest peer ÷ target GMV, and smallest. */
  scale: { maxRatio: number | null; minRatio: number | null; outsideBand: string[] };
  trajectory: { weeks: WeekPoint[]; peakIdx: number; lastVsPeakPct: number | null; gmv30DeltaPct: number | null };
  catalog: { rows: CatalogRow[]; total: number; top1Share: number | null; top3Share: number | null; inactive: number } | null;
  funnel: { requested: number | null; delivered: number | null; posted: number | null; postRate: number | null } | null;
  capacity: number | null;
  caveats: string[];
  degraded: string[];
}

// --------------------------------------------------------------------------- //

export function val(rows: StatRow[], key: string): number | null {
  const r = rows.find((x) => x.key === key);
  return r ? r.total_count : null;
}

export function median(xs: (number | null)[]): number | null {
  const v = xs.filter((x): x is number => x !== null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m]! : (v[m - 1]! + v[m]!) / 2;
}

export function pctDelta(cur: number | null, prior: number | null): number | null {
  if (cur === null || prior === null || prior === 0) return null;
  return ((cur - prior) / Math.abs(prior)) * 100;
}

/** The target row built from the shop's own stats (the deck's selfRow). */
export function selfRow(brand: string, category: string, rows: StatRow[]): BrandRow {
  return {
    brand_id: "self",
    brand_name: brand,
    top_category: category,
    shop_name: brand,
    gmv: val(rows, "affiliate_gmv") ?? 0,
    creator_count: val(rows, "distinct_creators"),
    video_count: val(rows, "videos_posted") ?? 0,
    views: val(rows, "video_views") ?? 0,
  };
}

function stageCount(f: FunnelResult, key: string): number | null {
  const s = f.funnel.find((x) => x.stage.toLowerCase().startsWith(key));
  return s ? s.count : null;
}

export function deriveGap(raw: RawGapPulls): GapData {
  if (raw.schema !== RAW_SCHEMA) throw new Error(`gap-derive: fixture schema "${raw.schema}" is not ${RAW_SCHEMA}`);
  const cal = raw.settings.calibration;
  const I0 = raw.intel;
  const caveats: string[] = [...raw.settings.data_caveats];

  if (!I0.category) throw new Error(`gap-derive: no category resolved (${I0.error ?? "no intel"}); set "category" in the client config`);
  if (!I0.cohort.current.length) throw new Error(`gap-derive: the ${I0.category} category page came back empty (${I0.error ?? "no rows"}); check the taxonomy string`);

  // Target: the marketplace row when the brand is listed, else the shop's own stats.
  let I: IntelPulls = I0;
  let isSelf = false;
  if (!I0.target.current) {
    isSelf = true;
    I = {
      ...I0,
      error: null,
      target: {
        current: selfRow(raw.brand, I0.category, raw.stats.current),
        prior: raw.stats.prior.length ? selfRow(raw.brand, I0.category, raw.stats.prior) : null,
        resolvedBy: "category-page",
      },
    };
    caveats.push(
      `${raw.brand} is not listed in marketplace search, so its row is built from its own shop stats for the same window: ` +
      `affiliate GMV, videos posted, and creators who posted. Peer creator counts are cumulative rosters, so ${raw.brand}'s ` +
      `recruitment reads low and its posting rate reads high by construction. Conversion and sales compare on the same basis.`,
    );
  }
  const target = I.target.current!;

  const sel = selectCohort(I, cal.cohort_size, cal.leaders, cal.scale_ratio);
  if (!sel.peers.length) throw new Error("gap-derive: no peers selected; the category has no selling brands this window");
  const priorOf = (id: string) => I.cohort.prior.find((r) => r.brand_id === id) ?? null;
  const pace = pacing(
    target, sel.peers, I.target.prior,
    sel.peers.map((p) => priorOf(p.brand_id)).filter((x): x is BrandRow => !!x),
    { ahead: cal.pace_ahead, farBehind: cal.pace_far_behind },
  );
  if (sel.caveat) caveats.push(sel.caveat);

  const withLevers = (r: BrandRow): LeverRow => ({ ...r, levers: levers(r) });
  const peers = sel.peers.map(withLevers);
  const med = {
    gmv: median(peers.map((p) => p.gmv)),
    creators: median(peers.map((p) => p.creator_count)),
    videos: median(peers.map((p) => p.video_count)),
    posting: median(peers.map((p) => p.levers.retention)),
    conversion: median(peers.map((p) => p.levers.conversion)),
  };

  const ratios = target.gmv > 0 ? peers.map((p) => p.gmv / target.gmv) : [];
  const scale = {
    maxRatio: ratios.length ? Math.max(...ratios) : null,
    minRatio: ratios.length ? Math.min(...ratios) : null,
    outsideBand: target.gmv > 0
      ? peers.filter((p) => p.gmv > target.gmv * cal.scale_ratio || p.gmv < target.gmv / cal.scale_ratio).map((p) => p.brand_name)
      : [],
  };

  // Trajectory: one /shop/stats call per week, same keys.
  const weeks: WeekPoint[] = raw.windows.weeks.map((range, i) => {
    const rows = raw.stats.weeks[i] ?? [];
    return { range, gmv: val(rows, "affiliate_gmv") ?? 0, videos: val(rows, "videos_posted") ?? 0 };
  });
  let peakIdx = 0;
  weeks.forEach((w, i) => { if (w.gmv > weeks[peakIdx]!.gmv) peakIdx = i; });
  const last = weeks[weeks.length - 1];
  const lastVsPeakPct = last ? pctDelta(last.gmv, weeks[peakIdx]!.gmv) : null;
  const gmv30DeltaPct = pctDelta(val(raw.stats.current, "affiliate_gmv"), val(raw.stats.prior, "affiliate_gmv"));

  // Catalog: price × lifetime units (the endpoint has no gmv field).
  let catalog: GapData["catalog"] = null;
  if (raw.products && raw.products.length) {
    const rows0 = raw.products.map((p) => ({ name: p.product_name || p.product_id, price: p.price, units: p.units_sold, sales: p.price * p.units_sold, live: p.status !== 0 }));
    const total = rows0.reduce((s, r) => s + r.sales, 0);
    const rows = rows0
      .map((r) => ({ ...r, share: total > 0 ? r.sales / total : 0 }))
      .sort((a, b) => b.sales - a.sales || a.name.localeCompare(b.name));
    catalog = {
      rows,
      total,
      top1Share: total > 0 ? rows[0]!.share : null,
      top3Share: total > 0 ? rows.slice(0, 3).reduce((s, r) => s + r.share, 0) : null,
      inactive: rows.filter((r) => !r.live).length,
    };
  }

  let funnel: GapData["funnel"] = null;
  if (raw.funnel && raw.funnel.funnel.length) {
    const requested = stageCount(raw.funnel, "request");
    const delivered = stageCount(raw.funnel, "deliver");
    const posted = stageCount(raw.funnel, "post") ?? stageCount(raw.funnel, "content");
    funnel = { requested, delivered, posted, postRate: delivered && posted !== null ? posted / delivered : null };
  }

  const cap = raw.settings.sample_capacity_per_month;
  return {
    brand: raw.brand,
    preparedAt: raw.preparedAt,
    category: I.category!,
    region: I.region,
    windows: raw.windows,
    selfRow: isSelf,
    target: withLevers(target),
    targetPrior: I.target.prior,
    peers,
    leaders: sel.leaders.map(withLevers),
    selection: sel,
    pacing: pace,
    median: med,
    scale,
    trajectory: { weeks, peakIdx, lastVsPeakPct, gmv30DeltaPct },
    catalog,
    funnel,
    capacity: typeof cap === "number" && cap > 0 ? cap : null,
    caveats,
    degraded: raw.degraded,
  };
}
