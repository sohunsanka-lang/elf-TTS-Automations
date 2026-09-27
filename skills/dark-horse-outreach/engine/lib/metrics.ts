/**
 * Number formatters, trimmed from the library's competitor-scout metrics.ts.
 * Non-finite values render as "n/a" (the library used an em-dash, which the
 * client-facing copy rules here forbid).
 */

export function pct(v: number, decimals = 0): string {
  if (!Number.isFinite(v)) return "n/a";
  return `${(v * 100).toFixed(decimals)}%`;
}

export function fmtMoney(v: number): string {
  if (!Number.isFinite(v)) return "$0";
  return `$${Math.round(v).toLocaleString("en-US")}`;
}

export function fmtInt(v: number): string {
  if (!Number.isFinite(v)) return "0";
  return Math.round(v).toLocaleString("en-US");
}

/** 12,400 -> "12.4K", 1,250,000 -> "1.3M". */
export function fmtCompact(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return "0";
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 10_000) return `${Math.round(v / 1_000)}K`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}K`;
  return String(Math.round(v));
}
