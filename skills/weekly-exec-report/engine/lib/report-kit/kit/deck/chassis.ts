/**
 * deck/chassis: the fixed-stage half of the kit.
 *
 * A deck is one self-contained HTML file of 1280x720 slides. Screen view stacks
 * them centred on the paper colour; print gives one slide per PDF page
 * (`@page` is the slide size, margin 0). Colour and type come from the same
 * skin tokens as every report, so a deck and a report from one client match.
 *
 * Slides are built by ./slides.ts. Nothing outside the kit writes a `.slide`.
 */
import { esc } from "../house-skin/index.ts";
import type { HouseSkin } from "../house-skin/index.ts";
import { chassisCss, type DocumentBrand } from "../report-chassis/index.ts";
import { brandbookCss } from "./brandbook.ts";
import { editorialCss } from "./editorial.ts";

/** "house" is the original deck look; "brandbook" is the brand-book theme (./brandbook.ts); "editorial" the beauty-editorial theme (./editorial.ts). */
export type DeckTheme = "house" | "brandbook" | "editorial";

export const SLIDE_W = 1280;
export const SLIDE_H = 720;

/** The deck anatomy. Tokens and geometry only, no literals. */
export function deckCss(): string {
  return `
@page{size:${SLIDE_W}px ${SLIDE_H}px;margin:0}
html,body{margin:0}
body{background:var(--paper);-webkit-print-color-adjust:exact;print-color-adjust:exact}
.deck{display:flex;flex-direction:column;align-items:center;gap:24px;padding:24px 0}
.slide{position:relative;box-sizing:border-box;width:${SLIDE_W}px;height:${SLIDE_H}px;overflow:hidden;background:var(--paper);display:flex;flex-direction:column;padding:34px 52px 0;border:3px solid var(--ink)}
.slide .sl-head{display:flex;align-items:flex-end;justify-content:space-between;gap:24px;margin-bottom:18px}
.slide .sl-eyebrow{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.1em;color:var(--clay-deep)}
.slide h2.sl-title{margin:4px 0 0;font-size:30px;line-height:1.1;letter-spacing:-.02em;display:block;background:none;color:var(--ink);box-shadow:none;padding:0;border:0}
.slide .sl-sub{font-size:13px;color:var(--muted);text-align:right;max-width:340px}
.slide .sl-body{flex:1;min-height:0;display:flex;flex-direction:column;gap:14px}
.slide .sl-foot{display:flex;justify-content:space-between;align-items:center;height:40px;margin-top:auto;border-top:3px solid var(--ink);font-size:11px;color:var(--muted)}
.slide .sl-foot .mark img{height:18px;display:block}
.slide .kpis{margin:0;gap:12px;grid-template-columns:repeat(4,1fr)}
.slide .kpi{padding:12px 13px}
.slide .kpi .val{font-size:28px}
.slide table{font-size:14px}
.slide th,.slide td{padding:7px 10px}
.slide .table-wrap{margin:0}
.slide .cbars{gap:6px}
.slide .card{padding:14px 16px}
.slide p{margin:0}
.slide .sl-cols{display:grid;gap:16px;flex:1;min-height:0}
.slide .sl-cols.two{grid-template-columns:1fr 1fr}
.slide .sl-cols.wide-left{grid-template-columns:1.4fr 1fr}
.slide .sl-h3{font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.08em;color:var(--muted);margin:0 0 8px}
.slide .sl-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:9px;font-size:15px;line-height:1.35}
.slide .sl-list li{padding-left:16px;position:relative}
.slide .sl-list li::before{content:"";position:absolute;left:0;top:.55em;width:7px;height:7px;background:var(--clay)}
.slide .sl-card{background:var(--card);border:3px solid var(--ink);box-shadow:5px 5px 0 var(--ink);padding:12px 14px;display:flex;flex-direction:column;gap:5px;min-width:0}
.slide .sl-grid3{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
.slide .sl-card .who{font-weight:800;font-size:16px}
.slide .sl-card .figs{font-size:13px;color:var(--slate)}
.slide .sl-card .hook{font-size:15px;line-height:1.35}
.slide .sl-card a{font-size:11px;font-weight:800;color:var(--clay-deep);text-decoration:none;border-bottom:2px solid var(--clay-deep);align-self:flex-start}
.slide.cover{background:var(--clay-deep);color:var(--paper);padding:48px 64px 0;justify-content:flex-start;border-color:var(--ink)}
.slide.cover .cv-logo{align-self:flex-start;background:var(--paper);padding:12px 18px;border:3px solid var(--ink);box-shadow:5px 5px 0 var(--ink);margin-bottom:34px}
.slide.cover .cv-logo img{height:44px;display:block}
.slide.cover .sl-eyebrow{color:var(--paper);opacity:.8}
.slide.cover h1{font-size:54px;line-height:1.05;margin:14px 0 10px;color:var(--paper);letter-spacing:-.02em;max-width:900px}
.slide.cover .cv-period{font-size:18px;color:var(--paper);opacity:.85}
.slide.cover .cv-verdict{margin-top:34px;border:3px solid var(--paper);padding:18px 22px;font-size:20px;line-height:1.35;max-width:940px;box-shadow:8px 8px 0 var(--ink)}
.slide.cover .sl-foot{border-top-color:var(--paper);color:var(--paper)}
.slide.cover .sl-foot b{color:var(--paper)}
.slide.divider{justify-content:center}
@media print{html,body{width:${SLIDE_W}px}.deck{display:block;padding:0}.slide{margin:0;break-after:page;page-break-after:always;border:0}.slide:last-child{break-after:auto;page-break-after:auto}}
`;
}

/** One slide's frame: header, body, footer with the client mark and page number. */
export function slideFrame(opts: { eyebrow: string; title: string; sub?: string; body: string; cls?: string; bare?: boolean; n: number; total: number; brand: DocumentBrand; label: string }): string {
  const cover = opts.cls === "cover";
  // the cover sits on the brand colour, where a navy mark would vanish: its logo goes on a paper chip and the footer uses the name
  const mark = opts.brand.logoSrc && !cover ? `<span class="mark"><img src="${opts.brand.logoSrc}" alt=""></span>` : `<b>${esc(opts.brand.name)}</b>`;
  const coverLogo = cover && opts.brand.logoSrc ? `<div class="cv-logo"><img src="${opts.brand.logoSrc}" alt="${esc(opts.brand.name)}"></div>` : "";
  return `<section class="slide${opts.cls ? ` ${opts.cls}` : ""}" data-slide="${opts.n}"${cover && !opts.brand.logoSrc ? ` data-mark="${esc(opts.brand.name.toUpperCase())}"` : ""}>
${opts.bare ? "" : `<div class="sl-head"><div data-slot="title"><div class="sl-eyebrow">${esc(opts.eyebrow)}</div><h2 class="sl-title">${esc(opts.title)}</h2></div>${opts.sub ? `<div class="sl-sub" data-slot="sub">${esc(opts.sub)}</div>` : ""}</div>`}
<div class="sl-body" data-slot="body">${coverLogo}${opts.body}</div>
<div class="sl-foot"><span>${mark} &nbsp;&middot;&nbsp; ${esc(opts.label)}</span><span>${opts.n} / ${opts.total}</span></div>
</section>`;
}

/** Wrap finished slide markup into one offline-safe document. */
export function deckDocument(opts: { title: string; slides: string[]; skin: HouseSkin; brand: DocumentBrand; theme?: DeckTheme; accent?: string }): string {
  const bb = opts.theme === "brandbook";
  const ed = opts.theme === "editorial";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=${SLIDE_W}">
<title>${esc(opts.title)}</title>
<style>${chassisCss(opts.skin, opts.brand.faces ?? [])}${deckCss()}${bb ? brandbookCss() : ""}${ed ? editorialCss(opts.accent ?? opts.skin.clay) : ""}</style></head><body>
<main class="deck${bb ? " bb" : ""}${ed ? " ed" : ""}">${opts.slides.join("\n")}</main>
</body></html>`;
}
