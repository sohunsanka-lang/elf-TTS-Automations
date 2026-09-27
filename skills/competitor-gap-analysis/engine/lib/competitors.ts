/**
 * competitors: the peer cohort, the levers, and how the client paces.
 *
 * Vendored from skills/biweekly-client-deck/engine/lib/competitors.ts (with the
 * null-target patch). Keep the two in step: the deck and the gap analysis must
 * pick the same cohort for the same window.
 *
 * Follows /competitor-gap-analysis (SKILL.md Step 2–3) so the two skills agree:
 *   Recruitment  = creator_count               (cumulative → LIFE basis)
 *   Retention    = video_count ÷ creator_count (shown as %; LIFE basis)
 *   Conversion   = gmv ÷ video_count           ($ per video; windowed)
 *   Sales        = gmv                         (windowed)
 * Target ÷ peer median = % of norm. Rank of n+1. ahead ≥100%, behind 50–100%,
 * far behind <50% (thresholds in calibration).
 *
 * The cohort rule. A category's top brands can be 100x the client, which the
 * gap-analysis skill's ≤10x scale check rejects. So:
 *   - config `competitors[]` (brand ids) wins when filled;
 *   - otherwise AUTO: the N brands nearest the target in current-window GMV
 *     (by log distance, either direction) within `scale_ratio`×, supplemented
 *     with the next-nearest if fewer qualify (and the deck says so). Nearest in
 *     BOTH directions, so the target sits inside the band and the median is a
 *     fair bar rather than a rank-last-by-construction. The category LEADERS (top 3) are shown separately
 *     as "what the leaders are doing"; they are never in the pacing median.
 * The resolved cohort is recorded in the fixture and on the Method page: an
 * unrecorded cohort is an unreproducible report.
 *
 * `gatherIntel` is the only network function; everything else is pure so it
 * runs identically on a fixture.
 */

import type { ClientConfig } from "./cruva-gap.ts";
import { throttle } from "./cruva-gap.ts";
import { fetchBrandSearch, fetchBrandVideos, isIntelForbidden, type BrandRow, type PeerVideoRow } from "./cruva-intel.ts";
import type { DateRange } from "./windows.ts";

export interface CompetitorConfig {
  target_brand_name?: string;
  marketplace_brand_id?: string | null;
  category?: string;
  region?: string;
  competitors?: ({ brand_id: string; name?: string } | string)[];
}

/** Everything the intelligence family returned this run. Lives in RawPulls.intel. */
export interface IntelPulls {
  region: string;
  target: { current: BrandRow | null; prior: BrandRow | null; resolvedBy: "config" | "search" | "category-page" | "none" };
  category: string | null;
  /** The FULL category pages, untrimmed, so the cohort can be re-tuned offline. */
  cohort: { current: BrandRow[]; prior: BrandRow[] };
  /** Top videos of the top leader and of the top peer, current window. */
  videos: { leader: { brand: BrandRow; rows: PeerVideoRow[] } | null; peer: { brand: BrandRow; rows: PeerVideoRow[] } | null };
  configCompetitors: string[];
  hint: string | null;
  error: string | null;
}

const isFilled = (v: unknown): v is string => typeof v === "string" && v.length > 0 && !v.startsWith("[FILL") && !v.startsWith("<");

export function configIds(cc: CompetitorConfig | null): string[] {
  return (cc?.competitors ?? []).map((c) => (typeof c === "string" ? c : c.brand_id)).filter(isFilled);
}

export async function gatherIntel(
  cfg: ClientConfig,
  brand: string,
  W: { current: DateRange; prior: DateRange },
  cc: CompetitorConfig | null,
  opts: { leaders: number; cohortSize: number; videoRows: number },
): Promise<IntelPulls> {
  const region = cc?.region ?? "us";
  const out: IntelPulls = {
    region,
    target: { current: null, prior: null, resolvedBy: "none" },
    category: null,
    cohort: { current: [], prior: [] },
    videos: { leader: null, peer: null },
    configCompetitors: configIds(cc),
    hint: null,
    error: null,
  };
  try {
    // 1. Resolve the target: by config id, else by name search.
    const name = isFilled(cc?.target_brand_name) ? cc!.target_brand_name! : brand;
    const found = await fetchBrandSearch(cfg, { window: W.current, search: name, pageSize: 20, region });
    await throttle();
    const byId = isFilled(cc?.marketplace_brand_id) ? found.find((r) => r.brand_id === cc!.marketplace_brand_id) : undefined;
    const byName = found.find((r) => r.brand_name.toLowerCase() === name.toLowerCase())
      ?? found.find((r) => r.brand_name.toLowerCase().includes(name.toLowerCase().split(/\s+/)[0]!));
    const target = byId ?? byName ?? null;
    if (!target && !isFilled(cc?.category)) {
      out.error = `target "${name}" not found in marketplace search (${found.length} rows)`;
      return out;
    }
    // A brand with no marketplace listing (a new or demo shop) still gets a cohort when the
    // config names its category: selectCohort treats a null target as "no marketplace sales".
    out.target.current = target;
    out.target.resolvedBy = target ? (byId ? "config" : "search") : "category-page";
    out.category = isFilled(cc?.category) ? cc!.category! : target?.top_category || null;
    if (target && (!isFilled(cc?.marketplace_brand_id) || !isFilled(cc?.category))) {
      out.hint = `fill configs/competitor-gap-analysis.json: "target_brand_name": "${target.brand_name}", "marketplace_brand_id": "${target.brand_id}", "category": "${target.top_category}"`;
    }
    if (!out.category) {
      out.error = "target has no top_category; cannot build a cohort";
      return out;
    }

    // 2–3. The category page, both windows.
    out.cohort.current = await fetchBrandSearch(cfg, { window: W.current, category: out.category, pageSize: 100, region });
    await throttle();
    out.cohort.prior = await fetchBrandSearch(cfg, { window: W.prior, category: out.category, pageSize: 100, region });
    await throttle();

    // 4. Target in the prior window: from the page when present, else one resolve.
    const tp = target ? out.cohort.prior.find((r) => r.brand_id === target.brand_id) : undefined;
    if (!target) {
      out.target.prior = null;
    } else if (tp) {
      out.target.prior = tp;
    } else {
      const prev = await fetchBrandSearch(cfg, { window: W.prior, search: name, pageSize: 20, region });
      await throttle();
      out.target.prior = prev.find((r) => r.brand_id === target.brand_id) ?? null;
    }
    // Keep the current-window target row from the category page when it is there
    // (same call, same basis as the peers).
    const tc = target ? out.cohort.current.find((r) => r.brand_id === target.brand_id) : undefined;
    if (tc) out.target.current = tc;

    // 5. Videos: the top leader and the top peer.
    const sel = selectCohort(out, opts.cohortSize, opts.leaders, 10);
    const leader = sel.leaders[0] ?? null;
    const peer = sel.peers[0] ?? null;
    // The gap analysis passes videoRows 0: it reads no peer videos.
    if (leader && opts.videoRows > 0) {
      out.videos.leader = { brand: leader, rows: await fetchBrandVideos(cfg, { brandId: leader.brand_id, window: W.current, pageSize: opts.videoRows, region }) };
      await throttle();
    }
    if (peer && opts.videoRows > 0 && peer.brand_id !== leader?.brand_id) {
      out.videos.peer = { brand: peer, rows: await fetchBrandVideos(cfg, { brandId: peer.brand_id, window: W.current, pageSize: opts.videoRows, region }) };
    }
    return out;
  } catch (e) {
    out.error = isIntelForbidden(e)
      ? "intelligence family not reachable on this key (403)"
      : e instanceof Error ? e.message.slice(0, 200) : String(e);
    return out;
  }
}

// --------------------------------------------------------------------------- //
// Pure
// --------------------------------------------------------------------------- //

export interface CohortSelection {
  mode: "config" | "auto";
  leaders: BrandRow[];
  peers: BrandRow[];
  supplemented: boolean;
  excluded: { brand_id: string; reason: string }[];
  caveat: string | null;
}

export function selectCohort(intel: IntelPulls, n: number, leadersN: number, ratio: number): CohortSelection {
  const target = intel.target.current;
  const page = [...intel.cohort.current].sort((a, b) => b.gmv - a.gmv);
  const others = page.filter((r) => !target || r.brand_id !== target.brand_id);
  const leaders = others.slice(0, leadersN);
  const excluded: CohortSelection["excluded"] = [];

  if (intel.configCompetitors.length) {
    const peers: BrandRow[] = [];
    for (const id of intel.configCompetitors) {
      const r = page.find((x) => x.brand_id === id);
      if (r) peers.push(r); else excluded.push({ brand_id: id, reason: "not on the category page this window" });
    }
    return { mode: "config", leaders, peers, supplemented: false, excluded, caveat: excluded.length ? `${excluded.length} configured peer(s) were not on the category page this window and are omitted.` : null };
  }

  if (!target || target.gmv <= 0) {
    // No target sales: nearest N by rank from the bottom is meaningless; take the smallest N with sales.
    const peers = others.filter((r) => r.gmv > 0).slice(-n);
    return { mode: "auto", leaders, peers, supplemented: true, excluded, caveat: "The brand had no marketplace sales this window, so the peers are the smallest selling brands in the category." };
  }

  const lo = target.gmv / ratio, hi = target.gmv * ratio;
  const dist = (r: BrandRow) => Math.abs(Math.log(r.gmv / target.gmv));
  const selling = others.filter((r) => r.gmv > 0);
  const inBand = selling.filter((r) => r.gmv >= lo && r.gmv <= hi).sort((x, y) => dist(x) - dist(y));
  let peers = inBand.slice(0, n);
  let supplemented = false;
  if (peers.length < n) {
    supplemented = true;
    const rest = selling.filter((r) => !peers.includes(r)).sort((x, y) => dist(x) - dist(y));
    peers = [...peers, ...rest.slice(0, n - peers.length)];
  }
  peers.sort((x, y) => y.gmv - x.gmv);
  const caveat = supplemented
    ? `Fewer than ${n} brands sit within ${ratio}x of the brand's sales, so the cohort was filled with the next-nearest brands by size.`
    : null;
  return { mode: "auto", leaders, peers, supplemented, excluded, caveat };
}

export interface Levers { recruitment: number | null; retention: number | null; conversion: number | null; sales: number }

export function levers(r: BrandRow): Levers {
  const c = r.creator_count;
  return {
    recruitment: c,
    retention: c && c > 0 ? r.video_count / c : null,
    conversion: r.video_count > 0 ? r.gmv / r.video_count : null,
    sales: r.gmv,
  };
}

export type PaceStatus = "ahead" | "behind" | "far behind" | "n/a";

export interface LeverPace {
  key: keyof Levers;
  label: string;
  basis: "WINDOW" | "LIFE";
  value: number | null;
  prior: number | null;
  median: number | null;
  medianPrior: number | null;
  pctOfMedian: number | null;
  rank: number | null;
  of: number;
  status: PaceStatus;
  deltaPct: number | null;
  medianDeltaPct: number | null;
}

export interface Pacing { levers: LeverPace[]; peerCount: number; behindCount: number; aheadCount: number }

function median(xs: (number | null)[]): number | null {
  const v = xs.filter((x): x is number => x !== null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m]! : (v[m - 1]! + v[m]!) / 2;
}

const pct = (a: number | null, b: number | null): number | null => (a === null || b === null || b === 0 ? null : ((a - b) / Math.abs(b)) * 100);

export function pacing(
  target: BrandRow, peers: BrandRow[], targetPrior: BrandRow | null, peersPrior: BrandRow[],
  thresholds: { ahead: number; farBehind: number },
): Pacing {
  const T = levers(target), TP = targetPrior ? levers(targetPrior) : null;
  const P = peers.map(levers);
  const PP = peersPrior.map(levers);
  const defs: { key: keyof Levers; label: string; basis: "WINDOW" | "LIFE" }[] = [
    { key: "recruitment", label: "Creators recruited", basis: "LIFE" },
    { key: "retention", label: "Videos per creator", basis: "LIFE" },
    { key: "conversion", label: "GMV per video", basis: "WINDOW" },
    { key: "sales", label: "Two-week sales", basis: "WINDOW" },
  ];
  const out: LeverPace[] = defs.map((d) => {
    const value = T[d.key], prior = TP ? TP[d.key] : null;
    const med = median(P.map((p) => p[d.key])), medPrior = median(PP.map((p) => p[d.key]));
    const pctOf = value === null || med === null || med === 0 ? null : (value / med) * 100;
    const all = [value, ...P.map((p) => p[d.key])].filter((x): x is number => x !== null).sort((a, b) => b - a);
    const rank = value === null ? null : all.indexOf(value) + 1;
    const status: PaceStatus = pctOf === null ? "n/a" : pctOf >= thresholds.ahead ? "ahead" : pctOf >= thresholds.farBehind ? "behind" : "far behind";
    return { ...d, value, prior, median: med, medianPrior: medPrior, pctOfMedian: pctOf, rank, of: peers.length + 1, status, deltaPct: pct(value, prior), medianDeltaPct: pct(med, medPrior) };
  });
  return {
    levers: out,
    peerCount: peers.length,
    behindCount: out.filter((l) => l.status === "behind" || l.status === "far behind").length,
    aheadCount: out.filter((l) => l.status === "ahead").length,
  };
}
