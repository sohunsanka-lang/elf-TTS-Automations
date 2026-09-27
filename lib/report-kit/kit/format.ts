/** Number formatting shared by every page. Pages format; data carries numbers. */
export const fmt = (n: number): string => Math.round(n).toLocaleString("en-US");
export const money = (n: number): string => "$" + fmt(n);
export const money2 = (n: number): string => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const moneyK = (n: number): string => {
  const a = Math.abs(n);
  if (a >= 1e6) return "$" + (n / 1e6).toFixed(2).replace(/\.?0+$/, "") + "M";
  if (a >= 1e3) return "$" + (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
  return "$" + fmt(n);
};
export const compact = (n: number): string => {
  const a = Math.abs(n);
  if (a >= 1e6) return (n / 1e6).toFixed(2).replace(/\.?0+$/, "") + "M";
  if (a >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
  return fmt(n);
};
export const pct = (ratio: number | null | undefined, d = 0): string => (ratio == null ? "-" : (ratio * 100).toFixed(d) + "%");
export const signPct = (ratio: number, d = 1): string => (ratio >= 0 ? "+" : "") + (ratio * 100).toFixed(d) + "%";
export const nn = <T,>(v: T | null | undefined, f: (x: T) => string): string => (v == null ? "-" : f(v));

/** ▲/▼ delta between two values with a basis label. `goodWhen` says which direction is green. */
export function delta(cur: number, prev: number | null | undefined, goodWhen: "up" | "down", basis = ""): string {
  if (prev == null || prev === 0) return `<span class="delta flat">-</span>`;
  const d = (cur - prev) / prev;
  const good = goodWhen === "up" ? d > 0 : d < 0;
  const cls = Math.abs(d) < 0.0005 ? "flat" : good ? "pos" : "neg";
  const arrow = d > 0 ? "▲" : d < 0 ? "▼" : "-";
  return `<span class="delta ${cls}">${arrow} ${signPct(d)}${basis ? ` <span class="muted">${basis}</span>` : ""}</span>`;
}

/** A pre-computed delta in percent (e.g. +7.7). */
export function deltaPct(pc: number | null | undefined, goodWhen: "up" | "down" = "up", basis = ""): string {
  if (pc == null) return `<span class="delta flat">-</span>`;
  const good = goodWhen === "up" ? pc > 0 : pc < 0;
  const cls = Math.abs(pc) < 0.05 ? "flat" : good ? "pos" : "neg";
  const arrow = pc > 0 ? "▲" : pc < 0 ? "▼" : "-";
  return `<span class="delta ${cls}">${arrow} ${pc >= 0 ? "+" : ""}${pc.toFixed(1)}%${basis ? ` <span class="muted">${basis}</span>` : ""}</span>`;
}
