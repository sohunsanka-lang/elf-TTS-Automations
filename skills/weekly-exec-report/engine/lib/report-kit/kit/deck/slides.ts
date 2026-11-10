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


// ─── video-led components ─────────────────────────────────────────────────── //

export interface VideoStat {
  value: string;
  label: string;
}
export interface VideoCard {
  /** Optional line above the handle, e.g. a product name. */
  title?: string;
  handle: string;
  /** The public video link. The whole phone frame is the link, so it is clickable in the PDF. */
  url: string;
  /** The cover as an inline `data:image/...` URI (decks are self-contained). Absent = a styled placeholder that still links. */
  cover?: string;
  /** A second frame (e.g. mid-video). Only the spotlight shows it, as a second phone. */
  cover2?: string;
  stats: VideoStat[];
  /** One short line under the stats: the hook, or a best-video note. */
  caption?: string;
}

const safeCover = (c: string | undefined): string | null => (c && /^data:image\/(png|jpe?g|webp);base64,/.test(c) ? c : null);
const safeUrl = (u: string): string => (/^https:\/\//.test(u) ? u : "#");

/** A phone-framed video cover that links to the video. `size` sets the frame height. */
export function phone(v: Pick<VideoCard, "url" | "cover" | "handle">, size: "lg" | "md" | "sm"): string {
  const c = safeCover(v.cover);
  const inner = c ? `<img src="${c}" alt="">` : `<span class="vc-ph">${esc(v.handle)}</span>`;
  // data-vid lets the web deck open TikTok's official Embed Player in a lightbox on click; in the PDF
  // (and with scripts off) it stays a plain link to the video.
  const vid = /\/video\/(\d{8,})/.exec(v.url)?.[1];
  return `<a class="vc-phone ${size}" href="${esc(safeUrl(v.url))}"${vid ? ` data-vid="${vid}"` : ""}>${inner}<span class="vc-play"></span></a>`;
}

/** A row of phone-framed videos with their figures. Max 6. */
export function videoGrid(cards: VideoCard[], where: string, opts: { size?: "md" | "sm"; max?: number } = {}): string {
  const size = opts.size ?? "sm";
  capList(where, cards, opts.max ?? 6);
  return `<div class="vc-grid n${cards.length} ${size}">${cards
    .map(
      (v) => `<div class="vc">${phone(v, size)}<div class="vc-meta">${v.title ? `<div class="vc-title">${esc(capText(`${where}.title`, v.title, 48))}</div>` : ""}<div class="vc-handle">${esc(capText(`${where}.handle`, v.handle, 30))}</div>${capList(`${where}.stats`, v.stats, 3)
        .map((s) => `<div class="vc-stat"><b>${esc(capText(`${where}.stat`, s.value, 14))}</b> ${esc(capText(`${where}.stat`, s.label, 26))}</div>`)
        .join("")}${v.caption ? `<div class="vc-cap">${esc(capText(`${where}.caption`, v.caption, 110))}</div>` : ""}</div></div>`,
    )
    .join("")}</div>`;
}

export interface Spotlight {
  /** Short tag over the title, e.g. "#1 video this week". */
  tag: string;
  /** The hook, used as the slide's headline (the deck puts it in the frame title; cap 90). */
  title: string;
  video: VideoCard;
  overview: string;
  why: Array<{ title: string; body: string }>;
}

/** The single-video deep dive: phone and two stat chips on the left; overview and two "why it works" cards on the right. */
export function spotlightBody(s: Spotlight, where = "spotlight"): string {
  const stats = capList(`${where}.stats`, s.video.stats, 2);
  capList(`${where}.why`, s.why, 2);
  return `<div class="sp">
<div class="sp-left"><div class="sp-phones${safeCover(s.video.cover2) ? " two" : ""}">${phone(s.video, "lg")}${safeCover(s.video.cover2) ? phone({ ...s.video, cover: s.video.cover2 }, "lg") : ""}</div><div class="sp-chips">${stats.map((x, i) => `<div class="sp-chip${i ? " alt" : ""}"><b>${esc(capText(`${where}.stat`, x.value, 10))}</b><span>${esc(capText(`${where}.stat`, x.label, 26))}</span></div>`).join("")}</div></div>
<div class="sp-right"><div class="sp-tag">${esc(capText(`${where}.tag`, s.tag, 40))} &middot; ${esc(capText(`${where}.handle`, s.video.handle, 30))}</div>
<div class="sl-h3">Overview</div><p class="sp-ov" data-slot="${where}.overview">${esc(capText(`${where}.overview`, s.overview, 330))}</p>
<div class="sl-h3">Why this works</div><div class="sp-why">${s.why.map((w) => `<div class="sp-card"><b>${esc(capText(`${where}.why.title`, w.title, 40))}</b><p>${esc(capText(`${where}.why.body`, w.body, 170))}</p></div>`).join("")}</div>
<a class="sp-link" href="${esc(safeUrl(s.video.url))}">Watch on TikTok</a></div>
</div>`;
}
