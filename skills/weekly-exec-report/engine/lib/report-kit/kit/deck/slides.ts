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
/**
 * A plain table. `dense` tightens the rows (for a table that shares a slide with a chart or a second
 * table); a table of more than 4 rows is always dense, because the roomier themes (brandbook, pill)
 * set ~46px rows and a 6-row table then pushes everything below it off its box.
 */
export function simpleTable(head: string[], rows: string[][], opts: { maxRows: number; where: string; links?: boolean; dense?: boolean } = { maxRows: 10, where: "table" }): string {
  capList(opts.where, rows, opts.maxRows);
  const th = head.map((h, i) => `<th${i ? ' class="num"' : ""}>${esc(h)}</th>`).join("");
  const body = rows.map((r) => `<tr>${r.map((c, i) => `<td${i ? ' class="num"' : ""}>${esc(capText(opts.where, c, 40))}</td>`).join("")}</tr>`).join("");
  return tableWrap(`<table><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table>`, { fit: true, dense: opts.dense || rows.length > 4 });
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
export function traitChips(traits: Array<{ label: string; value: string }>, where = "traits", max = 6): string {
  capList(where, traits, max);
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
  /** Cruva's qualitative read of this video. Shown beside the cover in the "row" layout; ignored by the plain grid. */
  analysis?: VideoAnalysisNote;
}

/** What a video does, in Cruva's words: its top hook, a one-line overview, its strongest selling points and a few tags (tone, integration, face on camera). Never invented: absent fields stay out. */
export interface VideoAnalysisNote {
  hook?: string;
  overview?: string;
  points?: string[];
  tags?: string[];
}

function analysisBlock(a: VideoAnalysisNote | undefined, where: string, caps: { overview: number; points: number }): string {
  if (!a || !(a.hook || a.overview || a.points?.length || a.tags?.length)) return `<div class="vc-an empty">No content analysis from Cruva for this video yet.</div>`;
  const pts = capList(`${where}.points`, a.points ?? [], 2);
  const tags = capList(`${where}.tags`, a.tags ?? [], 3);
  return `<div class="vc-an">${a.hook ? `<div class="vc-hook">\u201C${esc(capText(`${where}.hook`, a.hook, 100))}\u201D</div>` : ""}${a.overview ? `<div class="vc-ov">${esc(capText(`${where}.overview`, a.overview, caps.overview))}</div>` : ""}${pts.length ? `<ul class="vc-pts">${pts.map((p) => `<li>${esc(capText(`${where}.point`, p, caps.points))}</li>`).join("")}</ul>` : ""}${tags.length ? `<div class="vc-tags">${tags.map((t) => `<span>${esc(capText(`${where}.tag`, t, 22))}</span>`).join("")}</div>` : ""}</div>`;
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
export function videoGrid(cards: VideoCard[], where: string, opts: { size?: "md" | "sm"; max?: number; layout?: "grid" | "row" } = {}): string {
  const size = opts.size ?? "sm";
  capList(where, cards, opts.max ?? 6);
  if (opts.layout === "row") return videoRows(cards, where, Math.min(cards.length, opts.max ?? 3));
  return `<div class="vc-grid n${cards.length} ${size}">${cards
    .map(
      (v) => `<div class="vc">${phone(v, size)}<div class="vc-meta">${v.title ? `<div class="vc-title">${esc(capText(`${where}.title`, v.title, 48))}</div>` : ""}<div class="vc-handle">${esc(capText(`${where}.handle`, v.handle, 30))}</div>${capList(`${where}.stats`, v.stats, 3)
        .map((s) => `<div class="vc-stat"><b>${esc(capText(`${where}.stat`, s.value, 14))}</b> ${esc(capText(`${where}.stat`, s.label, 26))}</div>`)
        .join("")}${v.caption ? `<div class="vc-cap">${esc(capText(`${where}.caption`, v.caption, 110))}</div>` : ""}</div></div>`,
    )
    .join("")}</div>`;
}

/**
 * Up to 3 videos, each a full-width column: the cover on the left, and beside it the handle, figures and
 * Cruva's read of the video (hook, overview, selling points, tags). Columns share the slide width evenly,
 * so there is no dead space beside or under the covers.
 */
function videoRows(cards: VideoCard[], where: string, n: number): string {
  capList(where, cards, 3);
  const caps = n >= 3 ? { overview: 150, points: 70 } : { overview: 220, points: 100 };
  return `<div class="vr-grid n${n}">${cards
    .map(
      (v, i) => `<div class="vr">${phone(v, "md")}<div class="vr-side"><div class="vc-meta">${v.title ? `<div class="vc-title">${esc(capText(`${where}.title`, v.title, 48))}</div>` : ""}<div class="vc-handle">${esc(capText(`${where}.handle`, v.handle, 30))}</div>${capList(`${where}.stats`, v.stats, 3)
        .map((s) => `<div class="vc-stat"><b>${esc(capText(`${where}.stat`, s.value, 14))}</b> ${esc(capText(`${where}.stat`, s.label, 26))}</div>`)
        .join("")}</div>${analysisBlock(v.analysis, `${where}[${i}]`, caps)}</div></div>`,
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
  /** Optional: the one thing this video puts in the next creator brief. */
  brief?: string;
  /** Optional: the window the video's figures cover when it is not the report week, e.g. "Last 30 days". */
  window?: string;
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
${s.brief ? `<div class="sp-brief" data-slot="${where}.brief"><span>Next brief</span>${esc(capText(`${where}.brief`, s.brief, 140))}</div>` : ""}<a class="sp-link" href="${esc(safeUrl(s.video.url))}">Watch on TikTok</a></div>
</div>`;
}


// ─── time series and the product board ───────────────────────────────────── //

export interface Series {
  label: string;
  /** One value per date; null = no data that day (a gap, never drawn as zero). */
  values: Array<number | null>;
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-11-02" -> "Nov 2". */
export const dayLabel = (d: string): string => `${MON[Number(d.slice(5, 7)) - 1] ?? ""} ${Number(d.slice(8, 10))}`;
const niceTop = (m: number): number => {
  if (m <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(m)));
  const f = m / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
};
const path = (vals: Array<number | null>, x: (i: number) => number, y: (v: number) => number): string => {
  let d = "", pen = false;
  vals.forEach((v, i) => {
    if (v == null) { pen = false; return; }
    d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    pen = true;
  });
  return d;
};

/**
 * Daily line chart, up to 3 series on one axis, with the report week shaded. Markup (SVG), no canvas.
 * Series 1 is ink, 2 the accent, 3 muted and dashed. Max 92 days.
 */
export function lineChart(o: { dates: string[]; series: Series[]; highlightFrom?: number; highlightLabel?: string; fmt?: (n: number) => string; height?: number; where?: string }): string {
  const where = o.where ?? "lineChart";
  capList(`${where}.dates`, o.dates, 92);
  capList(`${where}.series`, o.series, 3);
  for (const s of o.series) if (s.values.length !== o.dates.length) throw new CapError(`${where}.${s.label}: ${s.values.length} values for ${o.dates.length} dates`);
  const W = 1000, H = o.height ?? 300, L = 62, R = 930, T = 14, B = H - 30;
  const n = o.dates.length;
  const fmt = o.fmt ?? ((x: number) => x.toLocaleString("en-US"));
  const top = niceTop(Math.max(0, ...o.series.flatMap((s) => s.values.filter((v): v is number => v != null))));
  const x = (i: number) => (n <= 1 ? (L + R) / 2 : L + ((R - L) * i) / (n - 1));
  const y = (v: number) => B - ((B - T) * v) / top;
  let s = "";
  if (o.highlightFrom != null && o.highlightFrom < n) {
    const x0 = o.highlightFrom > 0 ? (x(o.highlightFrom) + x(o.highlightFrom - 1)) / 2 : L;
    s += `<rect class="lc-band" x="${x0.toFixed(1)}" y="${T}" width="${(R - x0).toFixed(1)}" height="${B - T}"/>`;
    if (o.highlightLabel) s += `<text class="lc-bandlbl" x="${(x0 + 8).toFixed(1)}" y="${T + 16}" font-size="12">${esc(capText(`${where}.highlightLabel`, o.highlightLabel, 24))}</text>`;
  }
  for (let i = 0; i <= 4; i++) {
    const gy = B - ((B - T) * i) / 4;
    s += `<line class="lc-grid" x1="${L}" x2="${R}" y1="${gy.toFixed(1)}" y2="${gy.toFixed(1)}"/><text class="lc-ax" x="${L - 10}" y="${(gy + 4).toFixed(1)}" text-anchor="end" font-size="12">${esc(fmt((top * i) / 4))}</text>`;
  }
  const anchor = o.highlightFrom ?? n - 1;
  o.dates.forEach((d, i) => {
    if ((((i - anchor) % 7) + 7) % 7 === 0) s += `<line class="lc-tick" x1="${x(i).toFixed(1)}" x2="${x(i).toFixed(1)}" y1="${B}" y2="${B + 5}"/><text class="lc-ax" x="${x(i).toFixed(1)}" y="${B + 22}" text-anchor="middle" font-size="12">${esc(dayLabel(d))}</text>`;
  });
  o.series.forEach((ser, k) => {
    s += `<path class="lc-s${k}" d="${path(ser.values, x, y)}"/>`;
    const last = ser.values.map((v, i) => [v, i] as const).filter(([v]) => v != null).pop();
    if (last) s += `<circle class="lc-d${k}" cx="${x(last[1]).toFixed(1)}" cy="${y(last[0]!).toFixed(1)}" r="4.5"/>`;
  });
  const legend = `<div class="legend-row">${o.series.map((ser, k) => `<span><span class="sw lc-sw${k}"></span>${esc(capText(`${where}.label`, ser.label, 40))}</span>`).join("")}</div>`;
  return `<div class="panel lc">${legend}<div class="svgwrap"><svg viewBox="0 0 ${W} ${H}" role="img">${s}</svg></div></div>`;
}

/** A small daily line with the report week shaded, for table rows. */
export function sparkline(values: Array<number | null>, opts: { highlightFrom?: number } = {}): string {
  capList("sparkline", values, 92);
  const W = 170, H = 46, P = 3, n = values.length;
  const top = Math.max(1e-9, ...values.filter((v): v is number => v != null));
  const x = (i: number) => (n <= 1 ? W / 2 : P + ((W - 2 * P) * i) / (n - 1));
  const y = (v: number) => H - P - ((H - 2 * P) * v) / top;
  let s = "";
  if (opts.highlightFrom != null && opts.highlightFrom < n) {
    const x0 = opts.highlightFrom > 0 ? (x(opts.highlightFrom) + x(opts.highlightFrom - 1)) / 2 : 0;
    s += `<rect class="lc-band" x="${x0.toFixed(1)}" y="0" width="${(W - x0).toFixed(1)}" height="${H}"/>`;
  }
  s += `<path class="lc-s0 thin" vector-effect="non-scaling-stroke" d="${path(values, x, y)}"/>`;
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img">${s}</svg>`;
}

export interface BoardCell {
  value: string;
  /** Percent change vs the prior window; shown under the value. */
  delta?: number | null;
  note?: string;
}
export interface BoardRow {
  name: string;
  /** e.g. the price. */
  sub?: string;
  /** Product photo as an inline data URI. Absent = the slot says the photo is unavailable. */
  image?: string;
  cells: BoardCell[];
  spark?: { values: Array<number | null>; highlightFrom?: number };
  /** The row's best video, as a small linked phone. */
  video?: Pick<VideoCard, "url" | "cover" | "handle">;
}

const safeImage = (c: string | undefined): string | null => (c && /^data:image\/(png|jpe?g|webp);base64,/.test(c) ? c : null);

/** Ranked product rows in the style of a marketplace leaderboard: photo, name, figures, daily trend, top video. Max 5 rows, 4 figure columns. */
export function productBoard(rows: BoardRow[], opts: { columns: string[]; sparkLabel?: string; where?: string }): string {
  const where = opts.where ?? "board";
  capList(where, rows, 5);
  capList(`${where}.columns`, opts.columns, 4);
  const k = opts.columns.length;
  const hasSpark = rows.some((r) => r.spark);
  const hasVideo = rows.some((r) => r.video);
  const cols = `28px var(--pb-img,60px) minmax(0,2.3fr) repeat(${k},minmax(0,1fr))${hasSpark ? " 170px" : ""}${hasVideo ? " 52px" : ""}`;
  const head = `<div class="pb-row pb-head" style="grid-template-columns:${cols}"><span></span><span></span><span>Product</span>${opts.columns.map((c) => `<span class="num">${esc(capText(`${where}.column`, c, 18))}</span>`).join("")}${hasSpark ? `<span>${esc(capText(`${where}.sparkLabel`, opts.sparkLabel ?? "Daily", 22))}</span>` : ""}${hasVideo ? `<span>Video</span>` : ""}</div>`;
  const body = rows
    .map((r, i) => {
      if (r.cells.length !== k) throw new CapError(`${where}[${i}]: ${r.cells.length} cells for ${k} columns`);
      const img = safeImage(r.image);
      return `<div class="pb-row" style="grid-template-columns:${cols}"><span class="pb-rank">${i + 1}</span><span class="pb-img">${img ? `<img src="${img}" alt="">` : `<span class="pb-noimg">Photo unavailable</span>`}</span><span class="pb-name"><b>${esc(capText(`${where}.name`, r.name, 48))}</b>${r.sub ? `<span>${esc(capText(`${where}.sub`, r.sub, 28))}</span>` : ""}</span>${r.cells
        .map((c) => `<span class="pb-cell num"><b>${esc(capText(`${where}.value`, c.value, 12))}</b>${c.delta !== undefined ? deltaPct(c.delta, "up", "") : ""}${c.note ? `<i>${esc(capText(`${where}.note`, c.note, 16))}</i>` : ""}</span>`)
        .join("")}${hasSpark ? `<span class="pb-spark">${r.spark ? sparkline(r.spark.values, { highlightFrom: r.spark.highlightFrom }) : ""}</span>` : ""}${hasVideo ? `<span class="pb-vid">${r.video ? phone(r.video, "sm") : ""}</span>` : ""}</div>`;
    })
    .join("");
  return `<div class="pb">${head}${body}</div>`;
}

/** Up to 4 small daily trends side by side: a label, the report-week figure, a sparkline. */
export function miniTrends(items: Array<{ label: string; value: string; note?: string; values: Array<number | null>; highlightFrom?: number }>, where = "miniTrends"): string {
  capList(where, items, 4);
  return `<div class="mt n${items.length}">${items
    .map((m) => `<div class="mt-c"><div class="mt-l">${esc(capText(`${where}.label`, m.label, 30))}</div><div class="mt-v">${esc(capText(`${where}.value`, m.value, 12))}</div>${m.note ? `<div class="mt-n">${esc(capText(`${where}.note`, m.note, 40))}</div>` : ""}${sparkline(m.values, { highlightFrom: m.highlightFrom })}</div>`)
    .join("")}</div>`;
}


// ─── summary, category and action components ─────────────────────────────── //

export interface TagCard {
  /** A short action verb in a pill, e.g. "Double down", "Fix", "Confirm", "Watch". */
  tag: string;
  title: string;
  body: string;
}

/** Tagged action cards: a pill, a serif title and one or two sentences. Max 4 (a 2x2 grid). */
export function tagCards(items: TagCard[], where = "tagCards", max = 4): string {
  capList(where, items, max);
  return `<div class="tc-grid n${items.length}">${items
    .map((c) => `<div class="tc"><span class="tc-tag">${esc(capText(`${where}.tag`, c.tag, 16))}</span><b>${esc(capText(`${where}.title`, c.title, 48))}</b><p>${esc(capText(`${where}.body`, c.body, 150))}</p></div>`)
    .join("")}</div>`;
}

/** The at-a-glance page: one headline figure, an optional lead line (the verdict, when the cover does not carry it), a short read, then the tagged actions it asks for. */
export function glanceBody(g: { figure: string; figureLabel: string; read: string; actions: TagCard[]; lead?: string }, where = "glance"): string {
  return `<div class="gl"><div class="gl-left"><div class="gl-fig">${esc(capText(`${where}.figure`, g.figure, 14))}</div><div class="gl-lbl">${esc(capText(`${where}.figureLabel`, g.figureLabel, 60))}</div>${g.lead ? `<p class="gl-lead">${esc(capText(`${where}.lead`, g.lead, 200))}</p>` : ""}<p class="gl-read" data-slot="${where}.read">${esc(capText(`${where}.read`, g.read, 420))}</p></div><div class="gl-right"><div class="sl-h3">Decisions this week</div>${tagCards(g.actions, `${where}.actions`)}</div></div>`;
}

/** A section divider: the section name, what it answers, and its source. */
export function dividerBody(d: { kicker: string; title: string; lead: string; source: string }, where = "divider"): string {
  return `<div class="dv"><div class="dv-left"><div class="sl-eyebrow">${esc(capText(`${where}.kicker`, d.kicker, 30))}</div><h1>${esc(capText(`${where}.title`, d.title, 40))}</h1><div class="dv-src">Source: ${esc(capText(`${where}.source`, d.source, 80))}</div></div><div class="dv-right"><p>${esc(capText(`${where}.lead`, d.lead, 200))}</p></div></div>`;
}

/** A comparison table where one row is the client's own (highlighted). First column left, the rest right-aligned. */
export function scoreTable(head: string[], rows: Array<{ cells: string[]; own?: boolean; muted?: boolean }>, opts: { maxRows: number; where: string }): string {
  capList(opts.where, rows, opts.maxRows);
  const th = head.map((h, i) => `<th${i ? ' class="num"' : ""}>${esc(capText(`${opts.where}.head`, h, 24))}</th>`).join("");
  const body = rows
    .map((r) => `<tr class="${r.own ? "own" : ""}${r.muted ? " muted" : ""}">${r.cells.map((c, i) => `<td${i ? ' class="num"' : ""}>${esc(capText(opts.where, c, 32))}</td>`).join("")}</tr>`)
    .join("");
  return `<div class="st">${tableWrap(`<table><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table>`, { fit: true })}</div>`;
}

/** A level pyramid, top level first: each band narrower than the one below, darkest at the top. Max 7 bands. */
export function pyramid(levels: Array<{ label: string; value: string }>, where = "pyramid"): string {
  capList(where, levels, 7);
  const n = levels.length;
  return `<div class="pyr">${levels
    .map((l, i) => {
      const top = 34 + (i * 66) / n, bottom = 34 + ((i + 1) * 66) / n; // % widths
      const inset = (w: number) => ((100 - w) / 2).toFixed(1);
      return `<div class="pyr-band b${i}" style="clip-path:polygon(${inset(top)}% 0,${(100 - Number(inset(top))).toFixed(1)}% 0,${(100 - Number(inset(bottom))).toFixed(1)}% 100%,${inset(bottom)}% 100%)"><b>${esc(capText(`${where}.label`, l.label, 8))}</b><span>${esc(capText(`${where}.value`, l.value, 24))}</span></div>`;
    })
    .join("")}</div>`;
}

/** A left-to-right step funnel: each step's count, and the share carried from the step before. Max 5 steps. */
export function stepFunnel(steps: Array<{ label: string; value: string; note?: string }>, where = "funnel"): string {
  capList(where, steps, 5);
  return `<div class="sf n${steps.length}">${steps
    .map((s) => `<div class="sf-step"><span class="sf-lbl">${esc(capText(`${where}.label`, s.label, 30))}</span><b>${esc(capText(`${where}.value`, s.value, 12))}</b>${s.note ? `<i>${esc(capText(`${where}.note`, s.note, 40))}</i>` : ""}</div>`)
    .join("")}</div>`;
}

/** The closing action list: what, why, owner and due date. Max 5 rows. */
export function actionRows(items: Array<{ action: string; detail?: string; owner: string; due: string }>, where = "actions"): string {
  capList(where, items, 5);
  return `<div class="ar"><div class="ar-row ar-head"><span>Action</span><span>Owner</span><span>Due</span></div>${items
    .map((a) => `<div class="ar-row"><div class="ar-what"><b>${esc(capText(`${where}.action`, a.action, 90))}</b>${a.detail ? `<span>${esc(capText(`${where}.detail`, a.detail, 110))}</span>` : ""}</div><span class="ar-own">${esc(capText(`${where}.owner`, a.owner, 24))}</span><span class="ar-due">${esc(capText(`${where}.due`, a.due, 16))}</span></div>`)
    .join("")}</div>`;
}
