/**
 * deck/slides: typed slide components. Each takes values, returns the markup
 * for ONE slide body (the frame is added by the deck). Every text field has a
 * cap; `assertCaps` throws before render so a slide can never be asked to hold
 * more than it can show.
 */
import { esc } from "../house-skin/index.ts";
import { kpiRow, kpiTile, rankedBars, tableWrap, trajectory, type RankedBar } from "../report-chassis/index.ts";
import { deltaPct } from "../format.ts";

export class CapError extends Error {}

/** Throw when `value` exceeds `max` characters. */
export function capText(where: string, value: string, max: number): string {
  if (value.length > max) throw new CapError(`${where}: ${value.length} chars, cap ${max}`);
  return value;
}
/** Throw when a list is longer than `max`. */
export function capList<T>(where: string, items: T[], max: number): T[] {
  if (items.length > max) throw new CapError(`${where}: ${items.length} items, cap ${max}`);
  return items;
}

export interface Kpi {
  label: string;
  value: string;
  /** Percent change vs the comparison window, e.g. 7.7. Null = no delta shown. */
  delta: number | null;
  note?: string;
  goodWhen?: "up" | "down";
}

export function kpiGrid(kpis: Kpi[], where = "kpis"): string {
  capList(where, kpis, 8);
  const tiles = kpis.map((k) => kpiTile({ label: capText(`${where}.label`, k.label, 24), value: esc(capText(`${where}.value`, k.value, 12)), delta: k.delta == null ? "" : deltaPct(k.delta, k.goodWhen ?? "up", "vs prior"), note: capText(`${where}.note`, k.note ?? "", 48) }));
  const rows: string[] = [];
  for (let i = 0; i < tiles.length; i += 4) rows.push(kpiRow(tiles.slice(i, i + 4)));
  return rows.join("");
}

export interface Row {
  cells: string[];
}

/** A must-fit table. `head` and rows are plain text and escaped; the first column is left, the rest right-aligned. */
export function simpleTable(head: string[], rows: string[][], opts: { maxRows: number; where: string; links?: boolean } = { maxRows: 10, where: "table" }): string {
  capList(opts.where, rows, opts.maxRows);
  const th = head.map((h, i) => `<th${i ? ' class="num"' : ""}>${esc(h)}</th>`).join("");
  const body = rows.map((r) => `<tr>${r.map((c, i) => `<td${i ? ' class="num"' : ""}>${esc(capText(opts.where, c, 40))}</td>`).join("")}</tr>`).join("");
  return tableWrap(`<table><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table>`, { fit: true });
}

export function ranked(rows: RankedBar[], where = "ranked"): string {
  capList(where, rows, 10);
  return rankedBars(rows);
}

export interface TrendPoint {
  label: string;
  bar: number;
  line?: number | null;
}
export function trend(points: TrendPoint[], opts: { barLabel: string; lineLabel?: string; fmtBar?: (n: number) => string; fmtLine?: (n: number) => string; note?: string }): string {
  capList("trend", points, 12);
  return trajectory({ points, ...opts });
}

export function bulletList(items: string[], where: string, maxItems = 5, maxChars = 190): string {
  capList(where, items, maxItems);
  return `<ul class="sl-list">${items.map((t) => `<li>${esc(capText(where, t, maxChars))}</li>`).join("")}</ul>`;
}

export function columns(kind: "two" | "wide-left", ...cols: string[]): string {
  return `<div class="sl-cols ${kind}">${cols.map((c) => `<div>${c}</div>`).join("")}</div>`;
}
export const heading = (t: string): string => `<div class="sl-h3">${esc(t)}</div>`;

export interface CreativeCard {
  handle: string;
  figs: string;
  hook: string;
  url: string | null;
}
/** Three-up creative cards with a link. Max 6 (two rows). */
export function creativeCards(cards: CreativeCard[], where = "creatives"): string {
  capList(where, cards, 6);
  return `<div class="sl-grid3">${cards
    .map(
      (c) => `<div class="sl-card"><div class="who">${esc(capText(`${where}.handle`, c.handle, 28))}</div><div class="figs">${esc(capText(`${where}.figs`, c.figs, 70))}</div><div class="hook">${esc(capText(`${where}.hook`, c.hook, 120))}</div>${c.url ? `<a href="${esc(c.url)}">Watch on TikTok</a>` : ""}</div>`,
    )
    .join("")}</div>`;
}

/** Positive-trait chips for the What's Working slides. */
export function traitChips(traits: Array<{ label: string; value: string }>, where = "traits"): string {
  capList(where, traits, 6);
  return `<div class="sl-grid3">${traits.map((t) => `<div class="sl-card"><div class="figs">${esc(capText(where, t.label, 40))}</div><div class="who">${esc(capText(where, t.value, 40))}</div></div>`).join("")}</div>`;
}

