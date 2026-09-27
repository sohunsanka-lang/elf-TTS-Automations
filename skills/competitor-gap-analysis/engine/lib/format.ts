/** Number and string formatting shared by the rules and the token builder. Pure. */

/** Escape for HTML text and double-quoted attributes (every attribute in the template is double-quoted). */
export function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function int(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return "n/a";
  return Math.round(n).toLocaleString("en-US");
}

/** $115K, $7.9K, $672, $1.2M. */
export function money(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return "n/a";
  const a = Math.abs(n), sign = n < 0 ? "-" : "";
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e4) return `${sign}$${Math.round(a / 1e3)}K`;
  if (a >= 1e3) return `${sign}$${(a / 1e3).toFixed(1)}K`;
  return `${sign}$${Math.round(a)}`;
}

/** Unit prices keep cents: $38.68. */
export function price(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return "n/a";
  return `$${n.toFixed(2)}`;
}

/** A percent value (already x100): 46%, 28,281%. */
export function pct(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return "n/a";
  return `${Math.round(n).toLocaleString("en-US")}%`;
}

/** A 0..1 ratio as a percent. */
export function ratioPct(r: number | null): string {
  return r === null ? "n/a" : pct(r * 100);
}

/** Signed percent delta: +14%, -22%. */
export function signed(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return "n/a";
  const r = Math.round(n);
  return `${r > 0 ? "+" : ""}${r.toLocaleString("en-US")}%`;
}

/** 3.0 */
export function one(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return "n/a";
  return n.toFixed(1);
}

/** A nice axis ceiling at or above v. */
export function niceCeil(v: number): number {
  if (!(v > 0)) return 1;
  const e = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * e >= v) return m * e;
  return 10 * e;
}

/** "2026-09-19" → "Sep 19". */
export function dayLabel(isoDay: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDay);
  if (!m) throw new Error(`format: bad date "${isoDay}"`);
  const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
  return `${d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })} ${d.getUTCDate()}`;
}
