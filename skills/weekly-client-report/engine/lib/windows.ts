/**
 * windows — the weekly reporting calendar.
 *
 * The run date is passed in (--date), never read from a clock, so a fixture
 * re-render is byte-identical on any day. Current window = the 7 days ending the
 * day BEFORE the run date; prior window = the 7 days before that. A Monday run
 * therefore covers Monday → Sunday of the previous week.
 */

export interface DateRange {
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
}

export interface WeeklyWindows {
  runDate: string;
  current: DateRange;
  prior: DateRange;
}

const DAY = 86_400_000;

export function utcDate(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) throw new Error(`windows: bad date "${iso}" (want YYYY-MM-DD)`);
  const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
  if (d.getUTCMonth() !== +m[2]! - 1 || d.getUTCDate() !== +m[3]!) throw new Error(`windows: "${iso}" is not a real date`);
  return d;
}

export const iso = (d: Date): string => d.toISOString().slice(0, 10);

export function addDays(d: Date, n: number): Date {
  return new Date(d.getTime() + n * DAY);
}

export function weeklyWindows(runDate: string, days = 7): WeeklyWindows {
  if (!Number.isInteger(days) || days < 1) throw new Error(`windows: window_days must be a positive integer, got ${days}`);
  const run = utcDate(runDate);
  const curTo = addDays(run, -1);
  const curFrom = addDays(curTo, -(days - 1));
  const priTo = addDays(curFrom, -1);
  const priFrom = addDays(priTo, -(days - 1));
  return {
    runDate: iso(run),
    current: { from: iso(curFrom), to: iso(curTo) },
    prior: { from: iso(priFrom), to: iso(priTo) },
  };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Sep 17" */
export function shortDay(isoDay: string): string {
  const d = utcDate(isoDay);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/** "Sep 17 to Sep 23, 2026". Uses "to", so no dash character can trip the copy lint. */
export function label(r: DateRange): string {
  const t = utcDate(r.to);
  return `${shortDay(r.from)} to ${shortDay(r.to)}, ${t.getUTCFullYear()}`;
}

/** Parse the vendor's `post_time` ("MM/DD/YYYY", sometimes ISO) to YYYY-MM-DD or null. */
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
