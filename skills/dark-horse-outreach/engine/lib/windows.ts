/**
 * windows: the two back-to-back complete Sun-Sat weeks the scout diffs.
 *
 * Helpers lifted from skills/biweekly-client-deck/engine/lib/windows.ts (same
 * last-complete-Saturday rule: never hardcode the year; on a Saturday step back
 * one). `twoWeeks()` is local: week2 = the Sun-Sat week ending the anchor
 * Saturday, week1 = the week before it.
 */

export interface DateRange {
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
}

export interface ScoutWindows {
  /** The Saturday week2 ends on. Also the report's date stamp. */
  lastSat: string;
  week1: DateRange;
  week2: DateRange;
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
 * Week1 + week2 ending on `windowEnd` (must be a Saturday: a mid-week end
 * silently misaligns both buckets, so it is an error) or on the last complete
 * Saturday before `now`.
 */
export function twoWeeks(now: Date = new Date(), windowEnd?: string): ScoutWindows {
  const end = windowEnd ? utcDate(windowEnd) : lastCompleteSaturday(now);
  if (end.getUTCDay() !== 6) throw new Error(`windows: --window-end ${iso(end)} is not a Saturday`);
  const w2From = addDays(end, -6);
  const w1To = addDays(w2From, -1);
  const w1From = addDays(w1To, -6);
  return {
    lastSat: iso(end),
    week1: { from: iso(w1From), to: iso(w1To) },
    week2: { from: iso(w2From), to: iso(end) },
  };
}

/** "Sep 6-12" / "Aug 30-Sep 5" (hyphen, never an en or em dash). */
export function weekLabel(r: DateRange): string {
  const f = utcDate(r.from), t = utcDate(r.to);
  const mon = (d: Date) => d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
  return f.getUTCMonth() === t.getUTCMonth()
    ? `${mon(f)} ${f.getUTCDate()}-${t.getUTCDate()}`
    : `${mon(f)} ${f.getUTCDate()}-${mon(t)} ${t.getUTCDate()}`;
}
