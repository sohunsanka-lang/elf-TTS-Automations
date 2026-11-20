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
import { brandbookCss, brandbookSurfaceCss } from "./brandbook.ts";
import { editorialCss } from "./editorial.ts";
import { pillCss } from "./pill.ts";

/** "house" is the original deck look; "brandbook" is the brand-book theme (./brandbook.ts); "editorial" the beauty-editorial theme (./editorial.ts); "pill" the clean retail theme (./pill.ts). */
export type DeckTheme = "house" | "brandbook" | "editorial" | "pill";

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
/* dense tables: every theme but editorial, whose rows are already tight (its design-team spec stays as drawn). Specific enough to beat each theme's row padding */
.deck:not(.ed) .slide .table-wrap.dense thead th{padding-top:7px;padding-bottom:7px}
.deck:not(.ed) .slide .table-wrap.dense tbody td{padding-top:5px;padding-bottom:5px;line-height:1.3}
/* a chart in a column with more content below it: cap its height (it keeps its aspect and centres) so it cannot paint over the next block */
.deck.bb .slide .sl-cols:not(:only-child) .svgwrap svg{max-height:170px}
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
.slide .vc-grid{display:grid;gap:18px;justify-content:start}
.slide .vc-grid.n1{grid-template-columns:repeat(1,200px)}.slide .vc-grid.n2{grid-template-columns:repeat(2,200px)}.slide .vc-grid.n3{grid-template-columns:repeat(3,1fr)}.slide .vc-grid.n4{grid-template-columns:repeat(4,1fr)}.slide .vc-grid.n5{grid-template-columns:repeat(5,1fr)}.slide .vc-grid.n6{grid-template-columns:repeat(6,1fr)}
.slide .vc{display:flex;flex-direction:column;align-items:flex-start;gap:8px;min-width:0}
.slide .vc-phone{position:relative;display:block;aspect-ratio:9/16;border:6px solid var(--ink);border-radius:18px;overflow:hidden;background:var(--card);text-decoration:none;width:auto;flex:none}
.slide .vc-phone.sm{height:215px}.slide .vc-phone.md{height:260px}.slide .vc-phone.lg{height:370px;border-width:8px;border-radius:26px}
.slide .vc-phone img{width:100%;height:100%;object-fit:cover;display:block}
.slide .vc-ph{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:10px;text-align:center;font-size:12px;color:var(--muted)}
.slide .vc-play{position:absolute;right:8px;bottom:8px;width:0;height:0;border-left:12px solid #FFFFFF;border-top:8px solid transparent;border-bottom:8px solid transparent;opacity:.9}
.slide .vc-meta{display:flex;flex-direction:column;gap:2px;min-width:0}
.slide .vc-title{font-size:13px;font-weight:800;line-height:1.2}
.slide .vc-handle{font-size:13px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.slide .vc-stat{font-size:12px;color:var(--slate)}
.slide .vc-stat b{color:var(--ink)}
.slide .vc-cap{font-size:12px;line-height:1.3;color:var(--ink);margin-top:3px}
.slide .vr-grid{display:grid;gap:28px;align-items:start}
.slide .vr-grid.n1{grid-template-columns:minmax(0,640px)}.slide .vr-grid.n2{grid-template-columns:repeat(2,minmax(0,1fr))}.slide .vr-grid.n3{grid-template-columns:repeat(3,minmax(0,1fr))}
.slide .vr{display:grid;grid-template-columns:auto minmax(0,1fr);gap:16px;align-items:start;min-width:0}
.slide .vr .vc-phone.md{height:300px}
.slide .vr-side{display:flex;flex-direction:column;gap:10px;min-width:0}
.slide .vc-an{display:flex;flex-direction:column;gap:6px;border-top:1px solid var(--line);padding-top:8px}
.slide .vc-an.empty{font-size:11px;color:var(--muted)}
.slide .vc-hook{font-size:14px;line-height:1.3;font-weight:700;color:var(--ink)}
.slide .vc-ov{font-size:12px;line-height:1.35;color:var(--slate)}
.slide .vc-pts{margin:0;padding-left:14px;display:flex;flex-direction:column;gap:3px}
.slide .vc-pts li{font-size:12px;line-height:1.3;color:var(--ink)}
.slide .vc-tags{display:flex;flex-wrap:wrap;gap:5px}
.slide .vc-tags span{font-size:10px;letter-spacing:.06em;text-transform:uppercase;border:1px solid var(--line);padding:2px 6px;color:var(--slate)}
.slide .sp{display:grid;grid-template-columns:auto 1fr;gap:48px;flex:1;min-height:0}
.slide .sp-left{display:flex;flex-direction:column;gap:12px;align-items:flex-start}
.slide .sp-phones{display:flex;gap:12px}
.slide .sp-chips{display:grid;grid-template-columns:1fr 1fr;gap:8px;width:224px}
.slide .sp-phones.two + .sp-chips{width:100%}
.slide .sp-phones.two .vc-phone.lg{height:330px}
.slide .sp-chip{background:var(--card);padding:8px 10px;display:flex;flex-direction:column}
.slide .sp-chip b{font-size:24px;line-height:1.1}
.slide .sp-chip span{font-size:10px;text-transform:uppercase;letter-spacing:.08em}
.slide .sp-right{display:flex;flex-direction:column;gap:8px;min-width:0}
.slide .sp-tag{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.1em;color:var(--clay-deep)}
.slide .sp-title{font-size:30px;line-height:1.12;margin-bottom:10px}
.slide .sp-ov{font-size:15px;line-height:1.45;margin-bottom:10px}
.slide .sp-why{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.slide .sp-card{background:var(--card);padding:12px 14px}
.slide .sp-card b{display:block;font-size:15px;margin-bottom:4px}
.slide .sp-card p{font-size:13px;line-height:1.4}
.slide .sp-link{align-self:flex-start;margin-top:6px;font-size:11px;font-weight:800;color:var(--clay-deep);text-decoration:none;border-bottom:2px solid var(--clay-deep)}
.slide .lc .svgwrap svg{width:100%;height:auto;display:block}
.slide .lc-band{fill:var(--clay);opacity:.12}
.slide .lc-bandlbl{fill:var(--muted);font-family:var(--font-mono)}
.slide .lc-grid,.slide .lc-tick{stroke:var(--line);stroke-width:1}
.slide .lc-ax{fill:var(--muted);font-family:var(--font-mono)}
.slide .lc-s0,.slide .lc-s1,.slide .lc-s2{fill:none;stroke-width:3;stroke-linejoin:round;stroke-linecap:round}
.slide .lc-s0{stroke:var(--ink)}.slide .lc-s1{stroke:var(--clay)}.slide .lc-s2{stroke:var(--muted);stroke-dasharray:6 5}
.slide .lc-s0.thin{stroke-width:2}
.slide .lc-d0{fill:var(--ink)}.slide .lc-d1{fill:var(--clay)}.slide .lc-d2{fill:var(--muted)}
.slide .sw.lc-sw0{background:var(--ink)}.slide .sw.lc-sw1{background:var(--clay)}.slide .sw.lc-sw2{background:var(--muted)}
.slide .spark{width:170px;height:46px;display:block}
.slide .wt{margin-top:4px;flex-shrink:0}
.slide .sl-body:has(> .wt) > *{flex:0 0 auto}
.slide .sl-body:has(> .wt){gap:10px}
.slide .wt .panel.lc{padding:6px 14px}
.slide .wt-head{display:flex;align-items:baseline;gap:12px;margin-bottom:4px}
.slide .wt-head b{font-size:14px}
.slide .wt-head span{font-size:12px;color:var(--muted)}
.slide .pb{display:flex;flex-direction:column}.deck.bb .slide .pb{--pb-img:50px}
.slide .pb-row{display:grid;gap:14px;align-items:center;padding:3px 0;border-bottom:1px solid var(--line)}
.slide .pb-head{font-size:10.5px;text-transform:uppercase;letter-spacing:.12em;color:var(--muted);font-weight:700;padding:2px 0 8px}
.slide .pb-row .num{text-align:right}
.slide .pb-rank{font-size:20px;font-weight:800}
.slide .pb-img{width:var(--pb-img,60px);height:var(--pb-img,60px);background:var(--card);display:flex;align-items:center;justify-content:center;overflow:hidden}
.slide .pb-img img{width:100%;height:100%;object-fit:cover;display:block}
.slide .pb-noimg{font-size:10px;color:var(--muted);text-align:center;padding:4px}
.slide .pb-name{display:flex;flex-direction:column;gap:3px;min-width:0}
.slide .pb-name b{font-size:15px;line-height:1.25}
.slide .pb-name span{font-size:12px;color:var(--slate)}
.slide .pb-cell{display:flex;flex-direction:column;align-items:flex-end;gap:2px}
.slide .pb-cell b{font-size:18px}
.slide .pb-cell .delta{font-size:11px}
.slide .pb-cell i{font-style:normal;white-space:nowrap;font-size:11px;color:var(--muted)}
.deck .slide .pb .pb-vid .vc-phone.sm{height:60px;border-width:3px;border-radius:8px}
.deck .slide .pb .pb-vid .vc-play{right:4px;bottom:4px;border-left-width:8px;border-top-width:5px;border-bottom-width:5px}
.slide .mt{display:grid;gap:22px}.slide .mt.n1{grid-template-columns:1fr}.slide .mt.n2{grid-template-columns:repeat(2,1fr)}.slide .mt.n3{grid-template-columns:repeat(3,1fr)}.slide .mt.n4{grid-template-columns:repeat(4,1fr)}
.slide .mt-c{display:flex;flex-direction:column;gap:3px;border-top:1px solid var(--line);padding-top:10px}
.slide .mt-l{font-size:10.5px;text-transform:uppercase;letter-spacing:.12em;color:var(--muted);font-weight:700}
.slide .mt-v{font-size:24px;font-weight:800}
.slide .mt-n{font-size:11px;color:var(--muted)}
.slide .mt .spark{width:100%;height:46px;margin-top:4px}
.slide.cover{background:var(--clay-deep);color:var(--paper);padding:48px 64px 0;justify-content:flex-start;border-color:var(--ink)}
.slide.cover .cv-logo{align-self:flex-start;background:var(--paper);padding:12px 18px;border:3px solid var(--ink);box-shadow:5px 5px 0 var(--ink);margin-bottom:34px}
.slide.cover .cv-logo img{height:44px;display:block}
.slide.cover .sl-eyebrow{color:var(--paper);opacity:.8}
.slide.cover h1{font-size:54px;line-height:1.05;margin:14px 0 10px;color:var(--paper);letter-spacing:-.02em;max-width:900px}
.slide.cover .cv-period{font-size:18px;color:var(--paper);opacity:.85}
.slide.cover .cv-verdict{margin-top:34px;border:3px solid var(--paper);padding:18px 22px;font-size:20px;line-height:1.35;max-width:940px;box-shadow:8px 8px 0 var(--ink)}
.slide.cover .sl-foot{border-top-color:var(--paper);color:var(--paper)}
.slide.cover .sl-foot b{color:var(--paper)}
.slide.cover .cv-photo{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;z-index:0}
.slide.cover .sl-body > :not(.cv-photo),.slide.cover .sl-foot{position:relative;z-index:1}
.slide.cover .cv-mono{width:64px;height:64px;border-radius:50%;background:var(--clay);color:var(--paper);display:flex;align-items:center;justify-content:center;font-size:30px;font-weight:800;margin-bottom:18px}
.slide.divider{justify-content:center}
.slide .tc-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.slide .tc-grid.n1{grid-template-columns:1fr}
.slide .tc{background:var(--card);padding:12px 14px;display:flex;flex-direction:column;gap:6px;min-width:0}
.slide .tc-tag{align-self:flex-start;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.12em;padding:3px 9px;border-radius:999px;background:var(--clay);color:var(--paper)}
.slide .tc b{font-size:16px;line-height:1.2}
.slide .tc p{font-size:13px;line-height:1.4}
.slide .gl{display:grid;grid-template-columns:1fr 1.25fr;gap:44px;flex:1;min-height:0}
.slide .gl-left{display:flex;flex-direction:column;gap:6px}
.slide .gl-fig{font-size:76px;line-height:1;font-weight:800;letter-spacing:-.02em}
.slide .gl-lbl{font-size:12px;text-transform:uppercase;letter-spacing:.12em;color:var(--muted)}
.slide .gl-read{font-size:17px;line-height:1.45;margin-top:18px}
.slide .gl-right{display:flex;flex-direction:column}
.slide .dv{display:grid;grid-template-columns:58% 42%;flex:1;margin:-34px -52px 0;min-height:0}
.slide .dv-left{display:flex;flex-direction:column;justify-content:center;gap:16px;padding:0 48px 0 52px}
.slide .dv-left h1{font-size:64px;line-height:1.02;margin:0;letter-spacing:-.02em}
.slide .dv-src{font-size:12px;text-transform:uppercase;letter-spacing:.12em;color:var(--muted)}
.slide .dv-right{background:var(--clay);display:flex;align-items:flex-end;padding:0 56px 64px 48px}
.slide .dv-right p{font-size:24px;line-height:1.35}
.slide .st tr.own td{background:color-mix(in srgb, var(--clay) 22%, transparent);font-weight:800}
.slide .st tr.muted td{color:var(--muted)}
.slide .pyr{display:flex;flex-direction:column;gap:6px;width:100%}
.slide .pyr-band{height:72px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;background:var(--clay)}
.slide .pyr-band b{font-size:20px}
.slide .pyr-band span{font-size:12px}
.slide .pyr-band b,.slide .pyr-band span{color:inherit}
.slide .pyr-band.b0{background:var(--ink);color:var(--paper)}
.slide .pyr-band.b1{background:color-mix(in srgb, var(--ink) 65%, var(--clay));color:var(--paper)}
.slide .pyr-band.b2{background:color-mix(in srgb, var(--ink) 30%, var(--clay));color:var(--paper)}
.slide .pyr-band.b3{background:var(--clay);color:var(--paper)}
.slide .pyr-band.b4,.slide .pyr-band.b5,.slide .pyr-band.b6{background:color-mix(in srgb, var(--clay) 45%, var(--paper))}
.slide .sf{display:grid;gap:0}
.slide .sf.n2{grid-template-columns:repeat(2,1fr)}.slide .sf.n3{grid-template-columns:repeat(3,1fr)}.slide .sf.n4{grid-template-columns:repeat(4,1fr)}.slide .sf.n5{grid-template-columns:repeat(5,1fr)}
.slide .sf-step{display:flex;flex-direction:column;gap:3px;padding:10px 18px 10px 0;border-top:1px solid var(--ink);position:relative}
.slide .sf-step + .sf-step{padding-left:22px}
.slide .sf-step + .sf-step::before{content:"\\2192";position:absolute;left:0;top:30px;font-size:16px;color:var(--muted)}
.slide .sf-lbl{font-size:10.5px;text-transform:uppercase;letter-spacing:.12em;color:var(--muted)}
.slide .sf-step b{font-size:34px;line-height:1.1}
.slide .sf-step i{font-style:normal;font-size:12px;color:var(--muted)}
.slide .ar{display:flex;flex-direction:column}
.slide .ar-row{display:grid;grid-template-columns:1fr 170px 110px;gap:20px;align-items:baseline;padding:11px 0;border-bottom:1px solid var(--line)}
.slide .ar-head{font-size:10.5px;text-transform:uppercase;letter-spacing:.12em;color:var(--muted);border-bottom-color:var(--ink);padding:4px 0 8px}
.slide .ar-what{display:flex;flex-direction:column;gap:3px}
.slide .ar-what b{font-size:18px;line-height:1.25}
.slide .ar-what span{font-size:13px;line-height:1.35;color:var(--slate)}
.slide .ar-own,.slide .ar-due{font-size:13px}
.slide .sp-brief{margin-top:10px;padding:10px 14px;border-left:4px solid var(--clay);background:var(--card);font-size:14px;line-height:1.4}
.slide .sp-brief span{display:block;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.12em;color:var(--muted);margin-bottom:3px}
.slide .sl-foot .src{color:var(--muted)}
.vp-box{position:fixed;inset:0;z-index:50;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center}
.vp-in{display:flex;flex-direction:column;align-items:center;gap:12px}
.vp-in iframe{height:min(78vh,720px);aspect-ratio:9/16;border:0;border-radius:18px;background:#000}
.vp-msg{width:min(44vh,405px);aspect-ratio:9/16;display:flex;align-items:center;justify-content:center;text-align:center;padding:24px;border-radius:18px;background:var(--card);color:var(--ink);font:500 18px/1.4 var(--font-body)}
.vp-msg[hidden]{display:none}
.vp-bar{display:flex;gap:16px;align-items:center}
.vp-bar a,.vp-bar button{font:600 14px/1 var(--font-mono);letter-spacing:.06em;text-transform:uppercase;color:#fff;background:none;border:1px solid rgba(255,255,255,.6);border-radius:999px;padding:10px 16px;cursor:pointer;text-decoration:none}
.slide a[data-vid]{cursor:pointer}
@media print{.vp-box{display:none!important}}
@media print{html,body{width:${SLIDE_W}px}.deck{display:block;padding:0}.slide{margin:0;break-after:page;page-break-after:always;border:0}.slide:last-child{break-after:auto;page-break-after:auto}}
`;
}

/** One slide's frame: header, body, footer with the client mark and page number. */
export function slideFrame(opts: { eyebrow: string; title: string; sub?: string; body: string; cls?: string; bare?: boolean; n: number; total: number; brand: DocumentBrand; label: string; source?: string }): string {
  const cover = opts.cls === "cover";
  // the cover sits on the brand colour, where a navy mark would vanish: its logo goes on a paper chip and the footer uses the name
  const mark = opts.brand.logoSrc && !cover ? `<span class="mark"><img src="${opts.brand.logoSrc}" alt=""></span>` : `<b>${esc(opts.brand.name)}</b>`;
  const coverLogo = cover && opts.brand.logoSrc ? `<div class="cv-logo"><img src="${opts.brand.logoSrc}" alt="${esc(opts.brand.name)}"></div>` : "";
  return `<section class="slide${opts.cls ? ` ${opts.cls}` : ""}" data-slide="${opts.n}"${cover && !opts.brand.logoSrc ? ` data-mark="${esc(opts.brand.name.toUpperCase())}"` : ""}>
${opts.bare ? "" : `<div class="sl-head"><div data-slot="title"><div class="sl-eyebrow">${esc(opts.eyebrow)}</div><h2 class="sl-title${opts.title.length > 44 ? " long" : ""}${opts.title.length > 64 ? " xlong" : ""}">${esc(opts.title)}</h2></div>${opts.sub ? `<div class="sl-sub${opts.sub.length > 40 ? " long" : ""}" data-slot="sub">${esc(opts.sub)}</div>` : ""}</div>`}
<div class="sl-body" data-slot="body">${coverLogo}${opts.body}</div>
<div class="sl-foot"><span>${mark} &nbsp;&middot;&nbsp; ${esc(opts.label)}${opts.source ? ` &nbsp;&middot;&nbsp; <span class="src">Source: ${esc(opts.source)}</span>` : ""}</span><span>${opts.n} / ${opts.total}</span></div>
</section>`;
}

/** Wrap finished slide markup into one offline-safe document. */
/**
 * Watch in the deck: a click on a phone frame (data-vid) opens TikTok's official Embed Player
 * (https://developers.tiktok.com/doc/embed-player, player/v1/<id>) in a lightbox. Nothing loads until
 * the click, so the static page and the PDF make no external request. Closing removes the iframe, which
 * stops playback. The player's onPlayerError (documented: 1001 invalid, 2001 server, 3001 playback; seen
 * 2026-11-09 but undocumented: 2005 TOO_MANY_REQUESTS, TikTok's per-domain limit) shows a plain message
 * and the TikTok link; 3002 (autoplay blocked) just leaves the play button.
 * Modifier-clicks keep the normal link behaviour.
 */
const PLAYER_JS = `(function(){
var box,frame;
function close(){if(box){box.remove();box=null;frame=null;document.removeEventListener('keydown',esc);}}
function esc(e){if(e.key==='Escape')close();}
function open(id,url){
  close();
  box=document.createElement('div');box.className='vp-box';
  box.innerHTML='<div class="vp-in"><iframe allow="autoplay; fullscreen; encrypted-media" allowfullscreen title="TikTok video"></iframe><div class="vp-msg" hidden></div><div class="vp-bar"><a target="_blank" rel="noopener">Open on TikTok</a><button type="button" aria-label="Close">Close</button></div></div>';
  frame=box.querySelector('iframe');
  frame.src='https://www.tiktok.com/player/v1/'+id+'?autoplay=1&rel=0&description=0&music_info=0&native_context_menu=0';
  box.querySelector('a').href=url;
  box.addEventListener('click',function(e){if(e.target===box||e.target.tagName==='BUTTON')close();});
  document.addEventListener('keydown',esc);
  document.body.appendChild(box);
}
window.addEventListener('message',function(e){
  if(!frame||e.source!==frame.contentWindow)return;
  var d=e.data;if(typeof d==='string'){try{d=JSON.parse(d);}catch(_){return;}}
  if(!d||!d['x-tiktok-player']||d.type!=='onPlayerError')return;
  var c=d.value&&d.value.errorCode;if(c===3002)return;
  var m=box.querySelector('.vp-msg');m.hidden=false;
  m.textContent=c===1001?'This video is no longer available on TikTok.':c===2005?'TikTok is limiting plays right now. Try again in a few minutes, or open it on TikTok.':'TikTok could not play this video here.';
  frame.remove();frame=null;
});
document.addEventListener('click',function(e){
  var a=e.target.closest&&e.target.closest('a[data-vid]');
  if(!a||e.metaKey||e.ctrlKey||e.shiftKey||e.button!==0)return;
  e.preventDefault();open(a.getAttribute('data-vid'),a.href);
});
})();`;

export function deckDocument(opts: { title: string; slides: string[]; skin: HouseSkin; brand: DocumentBrand; theme?: DeckTheme; accent?: string; surface?: string }): string {
  const bb = opts.theme === "brandbook";
  const ed = opts.theme === "editorial";
  const pl = opts.theme === "pill";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=${SLIDE_W}">
<title>${esc(opts.title)}</title>
<style>${chassisCss(opts.skin, opts.brand.faces ?? [])}${deckCss()}${bb ? brandbookCss() : ""}${ed ? editorialCss(opts.accent ?? opts.skin.clay) : ""}${pl ? pillCss(opts.accent ?? opts.skin.clay, opts.surface) : ""}${bb && opts.surface ? brandbookSurfaceCss(opts.surface) : ""}</style></head><body>
<main class="deck${bb ? " bb" : ""}${ed ? " ed" : ""}${pl ? " pl" : ""}">${opts.slides.join("\n")}</main>
${opts.slides.some((x) => x.includes("data-vid=")) ? `<script>${PLAYER_JS}</script>` : ""}
</body></html>`;
}
