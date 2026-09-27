/* GENERATED FILE — DO NOT EDIT.
 * Source of truth: lib/report-chassis/sections.ts (repo root).
 * Edit there, then run: bun run sync-house-skin
 * `bun run check-presentation` fails if this copy drifts.
 */
/**
 * report-chassis/sections — the markup half of the chassis.
 *
 * These builders emit the exact element structure the component CSS in
 * ./components.ts is written against. Using them means a renderer cannot pair
 * the right stylesheet with the wrong markup — the failure mode that leaves a
 * report technically on-canon and visually wrong.
 *
 * Everything here is content-agnostic: pass strings, get markup. Escaping is the
 * caller's job, because callers differ on which fields carry trusted HTML.
 */

/** Minimal HTML escape. Renderers with their own `esc` may keep using it. */
export function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * The client identity bar. A logo when the client shipped one, otherwise the
 * brand name set in the house display face. There is no vendor or product
 * chrome — these reports go to the client.
 */
export function brandbar(opts: { logoDataUri?: string; brand: string; height?: number }): string {
  const inner = opts.logoDataUri
    ? `<img class="mark logo" src="${opts.logoDataUri}" alt="${esc(opts.brand)}" style="height:${opts.height ?? 46}px">`
    : `<span class="brand-word">${esc(opts.brand)}</span>`;
  return `<div class="brandbar"><span class="brand">${inner}</span></div>`;
}

/** The accent hero box. `dek` and `metaline` may carry inline markup. */
export function hero(opts: {
  eyebrow: string;
  title: string;
  dek?: string;
  metaline?: string;
  extra?: string;
}): string {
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

/** One KPI tile. `delta` carries a `.delta-*` span; both may be pre-built markup. */
export function kpiTile(opts: { label: string; value: string; delta?: string; note?: string }): string {
  return `<div class="kpi"><div class="lbl">${esc(opts.label)}</div><div class="val">${opts.value}</div>` +
    `<div class="d">${opts.delta ?? ""}</div><div class="note">${esc(opts.note ?? "")}</div></div>`;
}

/** The four-up KPI scorecard. */
export function kpiRow(tiles: string[]): string {
  return `<div class="kpis">\n${tiles.join("\n")}\n</div>`;
}

/** A verdict chip. `tone` is the house semantic, not a colour. */
export function chip(label: string, tone: "scale" | "maintain" | "replace" | "cut" | "good" | "warn" | "bad"): string {
  return `<span class="chip chip-${tone}">${esc(label)}</span>`;
}

/** A basis tag — LIFE / WEEKLY / L30D — for any metric off the report's window. */
export function basisTag(label: string): string {
  return `<span class="tag">${esc(label)}</span>`;
}

/** The footer: client mark or name, the report name, and the data-basis line. */
export function foot(opts: { logoDataUri?: string; brand: string; height?: number; label: string; basis: string }): string {
  const mark = opts.logoDataUri
    ? `<img class="mark logo" src="${opts.logoDataUri}" alt="" style="height:${opts.height ?? 24}px">`
    : `<b>${esc(opts.brand)}</b>`;
  return `<div class="foot">
  <span class="fb">${mark} &nbsp;·&nbsp; ${esc(opts.label)}</span>
  <span>${esc(opts.basis)}</span>
</div>`;
}
