/**
 * report-chassis/sections: the markup half of the chassis.
 *
 * These builders emit the exact element structure the component CSS in
 * ./components.ts is written against. Using them means a renderer cannot pair
 * the right stylesheet with the wrong markup.
 *
 * Everything here is content-agnostic: pass strings, get markup. Escaping is
 * the caller's job for fields that carry trusted inline markup; plain-text
 * fields are escaped here.
 */
import { esc } from "../house-skin/index.ts";

/**
 * The client identity bar. A logo when the client has one, otherwise the brand
 * name set in the house display face. There is no vendor or product chrome:
 * these documents read as the client's own.
 */
export function brandbar(opts: { logoSrc?: string; brand: string; height?: number; stamp?: string }): string {
  const inner = opts.logoSrc
    ? `<span class="mark"><img class="logo" src="${opts.logoSrc}" alt="${esc(opts.brand)}" style="height:${opts.height ?? 44}px"></span>`
    : `<span class="brand-word">${esc(opts.brand)}</span>`;
  return `<div class="brandbar"><span class="brand">${inner}</span>${opts.stamp ? `<span class="stamp">${esc(opts.stamp)}</span>` : ""}</div>`;
}

/** The accent hero box. `dek` and `metaline` may carry inline markup. */
export function hero(opts: { eyebrow: string; title: string; dek?: string; metaline?: string; extra?: string }): string {
  return `<div class="hero">
  <div class="eyebrow">${esc(opts.eyebrow)}</div>
  <h1>${esc(opts.title)}</h1>
  ${opts.dek ? `<div class="dek">${opts.dek}</div>` : ""}
  ${opts.metaline ? `<div class="metaline">${opts.metaline}</div>` : ""}
  ${opts.extra ?? ""}
</div>`;
}

/** A numbered section heading: white display type on an ink box. */
export function numberedH2(n: number | string, title: string): string {
  return `<h2><span class="n">${esc(n)}</span>${esc(title)}</h2>`;
}

/** One KPI tile. `value` and `delta` may be pre-built markup. */
export function kpiTile(opts: { label: string; value: string; delta?: string; note?: string; tag?: string }): string {
  return `<div class="kpi"><div class="lbl">${esc(opts.label)}${opts.tag ? `<span class="tag">${esc(opts.tag)}</span>` : ""}</div><div class="val">${opts.value}</div>` +
    `<div class="d">${opts.delta ?? ""}</div><div class="note">${esc(opts.note ?? "")}</div></div>`;
}

/** The four-up KPI scorecard. */
export function kpiRow(tiles: string[]): string {
  return `<div class="kpis">\n${tiles.join("\n")}\n</div>`;
}

export type ChipTone = "scale" | "maintain" | "replace" | "cut" | "good" | "warn" | "bad" | "ink";

/** A verdict chip. `tone` is the house semantic, not a colour. */
export function chip(label: string, tone: ChipTone): string {
  return `<span class="chip chip-${tone}">${esc(label)}</span>`;
}

/** A basis tag (LIFE, 7D, L30D) for any metric off the document's window. */
export function basisTag(label: string): string {
  return `<span class="tag">${esc(label)}</span>`;
}

/** A caveat or read banner. `body` may carry inline markup. */
export function banner(body: string, tone: "" | "warn" | "alert" | "quiet" = ""): string {
  return `<div class="banner${tone ? ` ${tone}` : ""}">${body}</div>`;
}

/**
 * The scrolling wrapper every table sits in. A table wider than the page
 * scrolls sideways inside its card instead of squeezing its columns.
 */
export function tableWrap(tableHtml: string, opts: { fit?: boolean; dense?: boolean } = {}): string {
  return `<div class="table-wrap${opts.dense ? " dense" : ""}"${opts.fit ? ` data-fit="1"` : ""}>${tableHtml}</div>`;
}

/** The footer: client mark or name, the document name, and the data-basis line. */
export function foot(opts: { logoSrc?: string; brand: string; height?: number; label: string; basis: string }): string {
  const mark = opts.logoSrc
    ? `<span class="mark"><img class="logo" src="${opts.logoSrc}" alt="" style="height:${opts.height ?? 22}px"></span>`
    : `<b>${esc(opts.brand)}</b>`;
  return `<div class="foot">
  <span class="fb">${mark} &nbsp;&middot;&nbsp; ${esc(opts.label)}</span>
  <span>${esc(opts.basis)}</span>
</div>`;
}
