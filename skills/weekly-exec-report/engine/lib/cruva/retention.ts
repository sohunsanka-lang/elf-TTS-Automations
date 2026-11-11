/**
 * Creator retention from the posted-video history (lib/cruva/video-history.ts).
 * Pure functions: no network, fully unit-tested.
 *
 * Definitions (all POSTING rosters: a creator is "active" in a window if they
 * posted at least one affiliate video for this shop in it):
 *   new         first post ever in the history falls inside the window
 *   returning   active and not new
 *   retained    active in this window AND the previous equal window
 *   reactivated returning but not active in the previous window
 *   churned     active in the previous window, not in this one
 *   retention   retained ÷ active(previous window)
 *
 * "Ever" means since the history begins (first month with data on Cruva). The
 * first month is left-censored: creators who posted before it look new, so it is
 * never reported as a cohort.
 */

import type { HistVideo } from "./video-history.ts";

export interface Win {
  from: string; // YYYY-MM-DD inclusive
  to: string;
}

export const inWin = (d: string, w: Win) => d >= w.from && d <= w.to;

/** handle → first posted date across the whole history. */
export function firstPosts(videos: readonly HistVideo[]): Map<string, string> {
  const first = new Map<string, string>();
  for (const v of videos) {
    if (!v.handle || !v.posted) continue;
    const cur = first.get(v.handle);
    if (!cur || v.posted < cur) first.set(v.handle, v.posted);
  }
  return first;
}

export function activeIn(videos: readonly HistVideo[], w: Win): Set<string> {
  const s = new Set<string>();
  for (const v of videos) if (v.handle && inWin(v.posted, w)) s.add(v.handle);
  return s;
}

export interface WindowRetention {
  window: Win;
  previous: Win;
  active: number;
  new: number;
  returning: number;
  retained: number;
  reactivated: number;
  churned: number;
  /** retained ÷ active(previous), percent; null when the previous window had nobody */
  retentionPct: number | null;
  activePrevious: number;
}

export function windowRetention(videos: readonly HistVideo[], first: Map<string, string>, w: Win, prev: Win): WindowRetention {
  const cur = activeIn(videos, w);
  const before = activeIn(videos, prev);
  let isNew = 0, retained = 0;
  for (const h of cur) {
    if (inWin(first.get(h) ?? "", w)) isNew++;
    if (before.has(h)) retained++;
  }
  const returning = cur.size - isNew;
  return {
    window: w,
    previous: prev,
    active: cur.size,
    new: isNew,
    returning,
    retained,
    reactivated: returning - retained,
    churned: before.size - retained,
    retentionPct: before.size ? (retained / before.size) * 100 : null,
    activePrevious: before.size,
  };
}

export interface CohortRow {
  cohort: string; // YYYY-MM
  size: number;
  /** offset (months since cohort) → percent of cohort that posted in that month */
  posted: Record<number, number>;
  /** offset → percent of cohort whose videos posted that month have earned GMV to date */
  earned: Record<number, number>;
  /** offsets whose month is the current, still-running month */
  partial: number[];
}

const addMonths = (ym: string, k: number) => {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  const t = y * 12 + (m - 1) + k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
};

/**
 * Monthly cohorts by first-post month. `currentMonth` is the month containing the
 * report's last day; an offset landing in it is partial. Cohort months before
 * `firstFullMonth` are dropped (left-censored).
 */
export function monthlyCohorts(
  videos: readonly HistVideo[],
  first: Map<string, string>,
  opts: { firstFullMonth: string; currentMonth: string; maxOffset?: number },
): CohortRow[] {
  const maxOffset = opts.maxOffset ?? 3;
  const members = new Map<string, Set<string>>();
  for (const [h, d] of first) {
    const c = d.slice(0, 7);
    if (c < opts.firstFullMonth || c > opts.currentMonth) continue;
    if (!members.has(c)) members.set(c, new Set());
    members.get(c)!.add(h);
  }
  const postedBy = new Map<string, Set<string>>(); // month → handles who posted
  const earnedBy = new Map<string, Set<string>>(); // month → handles with an earning video posted that month
  for (const v of videos) {
    const m = v.posted.slice(0, 7);
    if (!postedBy.has(m)) postedBy.set(m, new Set());
    postedBy.get(m)!.add(v.handle);
    if (v.gmv > 0) {
      if (!earnedBy.has(m)) earnedBy.set(m, new Set());
      earnedBy.get(m)!.add(v.handle);
    }
  }
  const rows: CohortRow[] = [];
  for (const cohort of [...members.keys()].sort()) {
    const set = members.get(cohort)!;
    const row: CohortRow = { cohort, size: set.size, posted: {}, earned: {}, partial: [] };
    for (let k = 1; k <= maxOffset; k++) {
      const m = addMonths(cohort, k);
      if (m > opts.currentMonth) break;
      if (m === opts.currentMonth) row.partial.push(k);
      const p = postedBy.get(m) ?? new Set();
      const e = earnedBy.get(m) ?? new Set();
      let np = 0, ne = 0;
      for (const h of set) {
        if (p.has(h)) np++;
        if (e.has(h)) ne++;
      }
      row.posted[k] = (np / set.size) * 100;
      row.earned[k] = (ne / set.size) * 100;
    }
    rows.push(row);
  }
  return rows;
}

/** The last `n` cohorts whose month+2 is fully settled (not the current month). */
export function settledCohorts(rows: CohortRow[], n = 3, needOffset = 2): CohortRow[] {
  return rows.filter((r) => r.posted[needOffset] !== undefined && !r.partial.includes(needOffset)).slice(-n);
}

/**
 * The cohorts a report shows: the last `n` settled cohorts plus every newer cohort that has
 * reached month+1. The newer ones are still filling in; their open offsets stay in `partial`.
 * Direction calls (retentionRead) use settledCohorts only, so a half-finished month never sways them.
 */
export function displayCohorts(rows: CohortRow[], n = 3): CohortRow[] {
  const settled = settledCohorts(rows, n);
  const last = settled.at(-1)?.cohort ?? "";
  return [...settled, ...rows.filter((r) => r.cohort > last && r.posted[1] !== undefined)];
}

/** Monday-start weeks, oldest first, the last one ending on or before `lastDay`. */
export function mondayWeeks(lastDay: string, count: number): Win[] {
  const d = new Date(`${lastDay}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0 … Sunday = 6
  const lastSunday = new Date(d.getTime() - ((dow + 1) % 7) * 86_400_000);
  const out: Win[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const to = new Date(lastSunday.getTime() - i * 7 * 86_400_000);
    const from = new Date(to.getTime() - 6 * 86_400_000);
    out.push({ from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) });
  }
  return out;
}
