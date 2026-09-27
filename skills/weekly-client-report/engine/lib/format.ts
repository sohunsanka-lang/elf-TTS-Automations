/** Number formatting shared by the HTML, markdown and Slack renders. Pure. */
import { asRatio, type Fmt } from "./derive.ts";

const grp = (v: number, dp: number) =>
  v.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });

export function money(v: number): string {
  const sign = v < 0 ? "-" : "";
  const a = Math.abs(v);
  return `${sign}$${a >= 1000 ? grp(a, 0) : grp(a, 2)}`;
}

export function count(v: number): string {
  return grp(v, Number.isInteger(v) ? 0 : 1);
}

/** 8040668 → "8.04M"; used in tiles and Slack only. The tables print the full count. */
export function compact(v: number): string {
  const a = Math.abs(v);
  if (a >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `${(v / 1e3).toFixed(1)}K`;
  return count(v);
}

export function pct(ratio: number | null, dp = 1): string {
  return ratio === null ? "n/a" : `${(ratio * 100).toFixed(dp)}%`;
}

/** Signed WoW percent: "+7.7%", "-5.7%", "0.0%", or "n/a" when there is no basis. */
export function signed(delta: number | null, dp = 1): string {
  if (delta === null) return "n/a";
  const r = Number(delta.toFixed(dp));
  return `${r > 0 ? "+" : ""}${r.toFixed(dp)}%`;
}

export function fmtValue(v: number | null, fmt: Fmt): string {
  if (v === null) return "n/a";
  switch (fmt) {
    case "money": return money(v);
    case "gpm": return `$${grp(v, 2)}`;
    case "ratio": return pct(asRatio(v), 2);
    case "decimal": return grp(v, 2);
    default: return count(v);
  }
}

export function truncate(s: string, n = 60): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
}

/** GMV per 1K views: "$2,211.71"; "n/a" when there were no views. */
export function perK(v: number | null): string {
  return v === null ? "n/a" : `$${grp(v, 2)}`;
}
