/**
 * windows — the biweekly reporting calendar.
 *
 * Anchored to the last COMPLETE Sun–Sat week, the same rule /gmv-max-weekly-audit
 * uses (never hardcode the year; on a Saturday step back one). The current window
 * is the last two complete weeks ending that Saturday; the prior window is the
 * two before it. `weeks` are the four Sun–Sat buckets inside both, oldest first,
 * for the trend page.
 *
 * Parity: "every other Monday" is not a crontab expression, so the cadence is a
 * committed anchor Saturday plus multiples of 14 days. A weekly cron can fire
 * every Monday and the engine no-ops on off-weeks.
 */

export interface DateRange {
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
}

export interface BiweeklyWindows {
  /** The Saturday the current window ends on. */
  lastSat: string;
  current: DateRange;
  prior: DateRange;
  /** Four Sun–Sat weeks, oldest → newest. weeks[2..3] are the current window. */
  weeks: DateRange[];
}

const DAY = 86_400_000;

export function utcDate(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) throw new Error(`windows: bad date "${iso}" (want YYYY-MM-DD)`);
  return new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
}

export const iso = (d: Date): string => d.toISOString().slice(0, 10);

export function addDays(d: Date, n: number): Date {
  return new Date(d.getTime() + n * DAY);
}

/** The last complete Saturday strictly before `now` (UTC calendar). */
export function lastCompleteSaturday(now: Date = new Date()): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dow = d.getUTCDay(); // 0=Sun … 6=Sat
  const lastSat = addDays(d, -((dow + 1) % 7));
  return dow === 6 ? addDays(d, -7) : lastSat;
}

/**
 * Build the windows. `windowEnd` overrides the anchor Saturday (must be a Saturday
 * — a mid-week end silently misaligns every bucket, so it is an error).
 */
export function biweeklyWindows(now: Date = new Date(), windowEnd?: string): BiweeklyWindows {
  const end = windowEnd ? utcDate(windowEnd) : lastCompleteSaturday(now);
  if (end.getUTCDay() !== 6) throw new Error(`windows: --window-end ${iso(end)} is not a Saturday`);
  const curFrom = addDays(end, -13);
  const priorTo = addDays(curFrom, -1);
  const priorFrom = addDays(priorTo, -13);
  const weeks: DateRange[] = [];
  for (let i = 0; i < 4; i++) {
    const from = addDays(priorFrom, i * 7);
    weeks.push({ from: iso(from), to: iso(addDays(from, 6)) });
  }
  return {
    lastSat: iso(end),
    current: { from: iso(curFrom), to: iso(end) },
    prior: { from: iso(priorFrom), to: iso(priorTo) },
    weeks,
  };
}

/** True when `lastSat` sits on the 14-day cadence that starts at `anchor`. */
export function onCadence(lastSat: string, anchor: string): boolean {
  const diffDays = Math.round((utcDate(lastSat).getTime() - utcDate(anchor).getTime()) / DAY);
  if (diffDays % 7 !== 0) throw new Error(`windows: cadence_anchor ${anchor} is not a Saturday-aligned date`);
  return ((diffDays / 7) % 2 + 2) % 2 === 0;
}

/** The next cadence Saturday at or after `lastSat`. */
export function nextCadenceSaturday(lastSat: string, anchor: string): string {
  return onCadence(lastSat, anchor) ? lastSat : iso(addDays(utcDate(lastSat), 7));
}

/** Human window label: "Aug 23 – Sep 5, 2026". */
export function label(r: DateRange): string {
  const f = utcDate(r.from), t = utcDate(r.to);
  const mon = (d: Date) => d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
  const sameYear = f.getUTCFullYear() === t.getUTCFullYear();
  const left = `${mon(f)} ${f.getUTCDate()}${sameYear ? "" : `, ${f.getUTCFullYear()}`}`;
  return `${left} – ${mon(t)} ${t.getUTCDate()}, ${t.getUTCFullYear()}`;
}

/** Short week label for a bar: "Aug 9–15". */
export function weekLabel(r: DateRange): string {
  const f = utcDate(r.from), t = utcDate(r.to);
  const mon = (d: Date) => d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
  return f.getUTCMonth() === t.getUTCMonth()
    ? `${mon(f)} ${f.getUTCDate()}–${t.getUTCDate()}`
    : `${mon(f)} ${f.getUTCDate()} – ${mon(t)} ${t.getUTCDate()}`;
}

/** Parse Cruva's `post_time` ("MM/DD/YYYY", sometimes ISO) to YYYY-MM-DD or null. */
export function parsePostTime(v: unknown): string | null {
  if (typeof v !== "string" || !v) return null;
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(v);
  if (us) return `${us[3]}-${us[1]!.padStart(2, "0")}-${us[2]!.padStart(2, "0")}`;
  const isoM = /^(\d{4}-\d{2}-\d{2})/.exec(v);
  return isoM ? isoM[1]! : null;
}

export function inRange(day: string, r: DateRange): boolean {
  return day >= r.from && day <= r.to;
}

/** Today as YYYY-MM-DD in the agency's timezone (a UTC evening in Los Angeles is not tomorrow). */
export function localIso(now: Date = new Date(), timeZone = "America/Los_Angeles"): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}

// --------------------------------------------------------------------------- //
// Gap-analysis calendar (added for /competitor-gap-analysis)
// --------------------------------------------------------------------------- //

export interface GapWindows {
  /** The Saturday every window ends on. */
  end: string;
  days: number;
  /** The trailing `days` ending `end`. */
  current: DateRange;
  /** The `days` before that. */
  prior: DateRange;
  /** `weeks` Sun–Sat buckets ending `end`, oldest first (the trajectory). */
  weeks: DateRange[];
}

/**
 * Current + prior N-day windows and the trajectory weeks, all ending on one
 * Saturday. `windowEnd` pins the run (must be a Saturday so the weeks align);
 * the default is the last complete Saturday.
 */
export function gapWindows(now: Date = new Date(), windowEnd?: string, days = 30, weeks = 6): GapWindows {
  const end = windowEnd ? utcDate(windowEnd) : lastCompleteSaturday(now);
  if (end.getUTCDay() !== 6) throw new Error(`windows: --window-end ${iso(end)} is not a Saturday`);
  if (!Number.isInteger(days) || days < 7) throw new Error(`windows: window_days ${days} must be an integer >= 7`);
  if (!Number.isInteger(weeks) || weeks < 2) throw new Error(`windows: trajectory_weeks ${weeks} must be an integer >= 2`);
  const curFrom = addDays(end, -(days - 1));
  const priorTo = addDays(curFrom, -1);
  const priorFrom = addDays(priorTo, -(days - 1));
  const wk: DateRange[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const to = addDays(end, -7 * i);
    wk.push({ from: iso(addDays(to, -6)), to: iso(to) });
  }
  return { end: iso(end), days, current: { from: iso(curFrom), to: iso(end) }, prior: { from: iso(priorFrom), to: iso(priorTo) }, weeks: wk };
}
