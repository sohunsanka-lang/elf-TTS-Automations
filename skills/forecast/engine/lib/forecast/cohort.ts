/**
 * cohort — creator retention and efficiency from the affiliate video roster. Pure.
 *
 * A creator is "posting" in a month when they posted at least one affiliate video that month.
 * Retained = share of last month's posting creators who posted again. New = posting creators whose
 * first video in the roster is this month. Top-50 kept = of the 50 creators with the most lifetime
 * GMV in the roster who posted last month, how many posted again.
 *
 * These rows are evidence for the growth rates the user sets. They do not drive the projection.
 */
import type { VideoRow } from "./pull.ts";

export interface CohortRow {
  m: string;
  active: number;
  perActive: number;
  ret: number | null;
  neu: number | null;
  top50: string | null;
  peak?: boolean;
}

/** "09/27/2026" → "2026-09". Returns null for unusable dates (the API emits 1970 for unknown). */
export function monthKeyOf(postTime: string): string | null {
  const [m, , y] = postTime.split("/");
  if (!m || !y || y === "1970") return null;
  return `${y}-${m.padStart(2, "0")}`;
}

/**
 * One row per `months` entry (each needs the month before it in the roster to compute retention).
 * `affiliateGmv` is the month's affiliate GMV from /shop/stats, so GMV per creator uses the shop's
 * own ledger rather than the per-video sum.
 */
export function buildCohort(videos: VideoRow[], months: Array<{ key: string; label: string; affiliateGmv: number }>): CohortRow[] {
  const byMonth = new Map<string, Set<string>>();
  const first = new Map<string, string>();
  const life = new Map<string, number>();
  for (const v of videos) {
    const k = monthKeyOf(v.postTime);
    if (!k) continue;
    (byMonth.get(k) ?? byMonth.set(k, new Set()).get(k)!).add(v.handle);
    life.set(v.handle, (life.get(v.handle) ?? 0) + (v.gmv || 0));
    const f = first.get(v.handle);
    if (!f || k < f) first.set(v.handle, k);
  }
  const top50 = new Set([...life.entries()].sort((a, b) => b[1] - a[1]).slice(0, 50).map(([h]) => h));
  const prevKey = (k: string) => {
    const [y, m] = k.split("-").map(Number) as [number, number];
    return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  };

  return months.map(({ key, label, affiliateGmv }) => {
    const cur = byMonth.get(key) ?? new Set<string>();
    const prev = byMonth.get(prevKey(key));
    const active = cur.size;
    const kept = prev ? [...prev].filter((h) => cur.has(h)).length : 0;
    const topPrev = prev ? [...top50].filter((h) => prev.has(h)) : [];
    return {
      m: label,
      active,
      perActive: active ? Math.round(affiliateGmv / active) : 0,
      ret: prev && prev.size ? +(kept / prev.size).toFixed(3) : null,
      neu: [...cur].filter((h) => first.get(h) === key).length,
      top50: prev ? `${topPrev.filter((h) => cur.has(h)).length} / ${topPrev.length}` : null,
    };
  });
}
