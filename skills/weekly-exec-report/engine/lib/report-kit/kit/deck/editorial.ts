/**
 * deck/editorial: the third deck theme, an upscale beauty-editorial look.
 *
 * Layout language: a pale stone ground, a light serif headline in sentence case (never caps),
 * small mono eyebrows in an outline pill, numerals set in the serif, hairline black rules
 * instead of cards, and the brand colour used ONLY as a fill (cover block, bars, swatches) with
 * black type on it. Built for brands whose colour is a light tint that cannot carry white text.
 *
 * Like brandbook it is a LAYER over the deck anatomy: one class (`.ed` on the deck) plus the
 * overrides below. The brand colour arrives as `--ed-accent` (the raw brand accent, before the
 * house contrast guard darkens it for white text); every other colour is black, white or a mix.
 * Nothing here names a client.
 */

const STONE = "color-mix(in srgb, var(--ed-accent) 4%, color-mix(in srgb, #000000 7%, #FFFFFF))";
const PANEL = "color-mix(in srgb, #000000 4%, #FFFFFF)";
const HAIR = "color-mix(in srgb, #000000 18%, transparent)";
const SOFT = "color-mix(in srgb, #000000 62%, transparent)";

export function editorialCss(accent: string): string {
  const S = ".deck.ed .slide";
  return `
/* theme: editorial */
.deck.ed{--ed-accent:${accent}}
${S}{border:0;background:${STONE};color:#000000;padding:40px 72px 0;font-family:var(--font-body)}
${S} .sl-head{align-items:flex-end;margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid #000000}
${S} .sl-eyebrow{display:inline-block;border:1px solid #000000;color:#000000;padding:5px 12px 4px;border-radius:999px;font-family:var(--font-mono);font-size:10.5px;font-weight:500;letter-spacing:.14em;text-transform:uppercase}
${S} h2.sl-title{margin:12px 0 0;font-family:var(--font-heading);font-size:40px;line-height:1.05;font-weight:400;letter-spacing:-.01em;text-transform:none;color:#000000;max-width:860px}
${S} .sl-sub{font-family:var(--font-mono);font-size:11px;line-height:1.6;letter-spacing:.08em;text-transform:uppercase;color:${SOFT};max-width:320px;text-align:right}
${S} .sl-body{gap:12px}
${S} .sl-foot{border-top:1px solid ${HAIR};height:40px;font-family:var(--font-mono);font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:${SOFT}}
${S} .sl-foot b{color:#000000;font-family:var(--font-body);font-weight:800;letter-spacing:.32em}

/* KPI tiles: no box, a hairline above, serif numerals */
${S} .kpis{gap:0 28px}
${S} .kpi{background:transparent;border:0;border-top:1px solid #000000;border-radius:0;box-shadow:none;padding:14px 0 16px}
${S} .kpi .lbl{font-family:var(--font-mono);color:#000000;font-size:10.5px;font-weight:500;letter-spacing:.14em}
${S} .kpi .val{font-family:var(--font-heading);font-weight:400;font-size:52px;letter-spacing:-.02em;color:#000000;margin-top:10px}
${S} .kpi .d{font-size:12px}
${S} .kpi .note{font-size:12px;color:${SOFT}}
${S} .panel,${S} .card{background:${PANEL};border:0;box-shadow:none;border-radius:2px}
${S} .card.summary{font-family:var(--font-heading);font-size:18px;line-height:1.35;font-weight:400;color:#000000;background:transparent;padding:0}
${S} .sl-card{background:#FFFFFF;border:0;box-shadow:none;border-radius:2px;padding:9px 14px;gap:3px;border-top:3px solid var(--ed-accent)}
${S} .sl-card .who{font-family:var(--font-heading);font-size:18px;font-weight:400;color:#000000;text-transform:none}
${S} .sl-card .figs{font-family:var(--font-mono);font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:${SOFT}}
${S} .sl-card .hook{font-size:13.5px;line-height:1.35;color:#000000}
${S} .sl-grid3{gap:10px}
${S} .sl-card a{font-family:var(--font-mono);font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;color:#000000;border-bottom:1px solid #000000;font-weight:500}
${S} .legend{font-size:13px;color:${SOFT}}
${S} .sl-h3{display:inline-block;align-self:flex-start;background:var(--ed-accent);color:#000000;padding:5px 12px 4px;border-radius:999px;font-family:var(--font-mono);font-size:10px;font-weight:500;letter-spacing:.14em;margin:0 0 14px}
${S} .sl-list{gap:6px;font-size:14px;line-height:1.35;color:#000000}
${S} .sl-list li{padding-left:20px}
${S} .sl-list li::before{width:7px;height:7px;border-radius:50%;background:var(--ed-accent);top:.62em}

/* table: open, hairlines only */
${S} .table-wrap{border:0;box-shadow:none;border-radius:0;background:transparent;outline:0}
${S} table{border:0;box-shadow:none;font-size:16px;background:transparent}
${S} thead th{background:transparent;color:#000000;border:0;border-bottom:1px solid #000000;font-family:var(--font-mono);font-size:10.5px;font-weight:500;letter-spacing:.14em;text-transform:uppercase;padding:10px 4px}
${S} tbody td{background:transparent;border:0;border-bottom:1px solid ${HAIR};padding:8px 4px;color:#000000;font-weight:400;line-height:1.3}
${S} tbody td:first-child{font-family:var(--font-heading);font-size:16px}
/* a list that is the whole slide body (takeaways) reads as editorial copy */
${S} .sl-body > .sl-list:only-child{gap:0;font-family:var(--font-heading);font-size:20px;line-height:1.3;max-width:1060px}
${S} .sl-body > .sl-list:only-child li{padding:11px 0 11px 30px;border-bottom:1px solid ${HAIR}}
${S} .sl-body > .sl-list:only-child li::before{width:10px;height:10px;top:1.05em}

/* charts: brand-colour fills on a quiet track, sentence-case labels */
${S} .cbars{gap:12px}
${S} .cbar-row{grid-template-columns:220px 1fr auto;gap:18px;margin:0}
${S} .cbar-track{height:12px;border:0;border-radius:999px;background:color-mix(in srgb, #000000 8%, transparent)}
${S} .cbar-fill{border-radius:999px;background:var(--ed-accent) !important}
${S} .cbar-label{font-size:15px;color:#000000;font-weight:500;text-transform:none}
${S} .cbar-val{font-family:var(--font-mono);font-size:12px;letter-spacing:.06em;color:#000000}
${S} .svgwrap,${S} .legend-row{--clay:var(--ed-accent);--red:#000000;--line:${HAIR}}
${S} .panel{background:transparent;padding:0}
${S} .legend-row{color:${SOFT}}
${S} .legend-row .sw{border:0;border-radius:50%}

/* video-led slides: black phone bezels, brand-colour chips, hairline cards */
${S} .vc-phone{border-color:#000000;background:${PANEL}}
${S} .vc-handle{font-family:var(--font-heading);font-weight:400;font-size:15px}
${S} .vc-title{font-family:var(--font-mono);font-weight:500;font-size:10px;letter-spacing:.12em;text-transform:uppercase}
${S} .vc-stat{font-family:var(--font-mono);font-size:10.5px;letter-spacing:.06em;text-transform:uppercase;color:${SOFT}}
${S} .vc-stat b{font-family:var(--font-body);color:#000000;font-weight:600;letter-spacing:0}
${S} .vc-cap{font-size:12px;color:#000000}
${S} .sp-chip{background:#FFFFFF;border-radius:2px;border-top:1px solid #000000}
${S} .sp-chip.alt{background:var(--ed-accent);border-top-color:var(--ed-accent)}
${S} .sp-chip b{font-family:var(--font-heading);font-weight:400;font-size:30px;color:#000000}
${S} .sp-chip span{font-family:var(--font-mono);font-size:9.5px;letter-spacing:.14em;color:#000000}
${S} .sp-tag{font-family:var(--font-mono);font-weight:500;font-size:10.5px;letter-spacing:.14em;color:#000000}
${S} .sp-title{font-family:var(--font-heading);font-weight:400;font-size:38px;line-height:1.08;letter-spacing:-.01em;color:#000000}
${S} .sp-ov{color:#000000}
${S} .sp-card{background:#FFFFFF;border-radius:2px;border-top:3px solid var(--ed-accent)}
${S} .sp-card b{font-family:var(--font-heading);font-weight:400;font-size:19px}
/* daily charts and the product board: accent fills, hairlines, serif numerals */
${S} .lc,${S} .pb,${S} .mt{--clay:var(--ed-accent);--line:${HAIR}}
${S} .pb{--pb-img:70px}
${S} .pb .pb-vid .vc-phone.sm{height:70px}
${S} .mt-c{border-top-color:#000000}
${S} .mt-l{font-family:var(--font-mono);font-weight:500;color:#000000}
${S} .mt-v{font-family:var(--font-heading);font-weight:400;font-size:34px;color:#000000}
${S} .mt-n{font-family:var(--font-mono);font-size:10px;letter-spacing:.06em;text-transform:uppercase;color:${SOFT}}
${S} .lc-band{opacity:.35}
${S} .wt-head{border-top:1px solid #000000;padding-top:8px}
${S} .wt-head b{font-family:var(--font-mono);font-size:10.5px;font-weight:500;letter-spacing:.14em;text-transform:uppercase;color:#000000}
${S} .wt-head span{font-family:var(--font-mono);font-size:10px;letter-spacing:.06em;text-transform:uppercase;color:${SOFT}}
${S} .lc-s1{stroke-width:3.5}
${S} .pb-head{font-family:var(--font-mono);font-weight:500;color:#000000;border-bottom:1px solid #000000}
${S} .pb-rank{font-family:var(--font-heading);font-weight:400;font-size:24px}
${S} .pb-img{background:#FFFFFF}
${S} .pb-name b{font-family:var(--font-heading);font-weight:400;font-size:17px;color:#000000}
${S} .pb-name span{font-family:var(--font-mono);font-size:10.5px;letter-spacing:.08em;text-transform:uppercase;color:${SOFT}}
${S} .pb-cell b{font-family:var(--font-heading);font-weight:400;font-size:24px;color:#000000}
${S} .pb-cell i{font-family:var(--font-mono);font-size:9.5px;letter-spacing:.08em;text-transform:uppercase;color:${SOFT}}
${S} .sp-link{font-family:var(--font-mono);font-weight:500;letter-spacing:.14em;text-transform:uppercase;color:#000000;border-bottom:1px solid #000000}

/* summary, divider, comparison, pyramid, funnel, actions */
${S} .tc{background:#FFFFFF;border-radius:2px;border-top:3px solid var(--ed-accent)}
${S} .tc-tag{background:var(--ed-accent);color:#000000;font-family:var(--font-mono);font-weight:500;letter-spacing:.14em}
${S} .tc b{font-family:var(--font-heading);font-weight:400;font-size:19px}
${S} .gl-fig{font-family:var(--font-heading);font-weight:400;font-size:96px}
${S} .gl-lbl{font-family:var(--font-mono);color:#000000;letter-spacing:.14em}
${S} .gl-read{font-family:var(--font-heading);font-size:21px;line-height:1.35}
${S} .dv{margin:-40px -72px 0}
${S} .dv-left{padding:0 48px 0 72px}
${S} .dv-left h1{font-family:var(--font-heading);font-weight:400;font-size:84px}
${S} .dv-src{font-family:var(--font-mono);color:#000000;letter-spacing:.14em}
${S} .dv-right{background:var(--ed-accent)}
${S} .dv-right p{font-family:var(--font-heading);font-size:28px;color:#000000}
${S} .st tr.own td{background:color-mix(in srgb, var(--ed-accent) 45%, transparent);font-weight:600}
${S} .st tr.muted td{color:${SOFT}}
${S} .pyr{--clay:var(--ed-accent)}
${S} .pyr-band b{font-family:var(--font-heading);font-weight:400;font-size:22px}
${S} .pyr-band span{font-family:var(--font-mono);font-size:10.5px;letter-spacing:.08em;text-transform:uppercase}
${S} .sf-step{border-top-color:#000000}
${S} .sf-lbl{font-family:var(--font-mono);font-weight:500;color:#000000;letter-spacing:.14em}
${S} .sf-step b{font-family:var(--font-heading);font-weight:400;font-size:40px}
${S} .sf-step i{font-family:var(--font-mono);font-size:10px;letter-spacing:.06em;text-transform:uppercase;color:${SOFT}}
${S} .ar-head{font-family:var(--font-mono);font-weight:500;color:#000000;letter-spacing:.14em;border-bottom:1px solid #000000}
${S} .ar-row{border-bottom:1px solid ${HAIR}}
${S} .ar-what b{font-family:var(--font-heading);font-weight:400;font-size:20px}
${S} .ar-what span{color:${SOFT}}
${S} .ar-own,${S} .ar-due{font-family:var(--font-mono);font-size:11px;letter-spacing:.08em;text-transform:uppercase}
${S} .sp-brief{background:#FFFFFF;border-left-color:var(--ed-accent);font-family:var(--font-heading);font-size:16px}
${S} .sp-brief span{font-family:var(--font-mono);font-weight:500;color:#000000;letter-spacing:.14em}
${S} .sl-foot .src{color:${SOFT}}
${S}.divider{padding-bottom:0}

/* cover: stone ground, a full-height brand-colour block on the right carrying the verdict */
${S}.cover{background:linear-gradient(90deg, ${STONE} 0 58%, var(--ed-accent) 58% 100%);color:#000000;padding:64px 72px 0}
${S}.cover::before{content:attr(data-mark);position:absolute;left:72px;top:58px;font-family:var(--font-body);font-weight:800;font-size:15px;letter-spacing:.42em;color:#000000}
${S}.cover .sl-body{display:grid;grid-template-columns:58% 42%;grid-template-rows:auto auto 1fr;column-gap:0;margin:0 -72px 0 0;padding-top:120px}
${S}.cover .sl-eyebrow{grid-column:1;justify-self:start;border:1px solid #000000;background:transparent;color:#000000;padding:5px 12px 4px;border-radius:999px;font-family:var(--font-mono);font-size:10.5px;letter-spacing:.14em}
${S}.cover h1{grid-column:1;font-family:var(--font-heading);font-size:84px;line-height:1.02;font-weight:400;letter-spacing:-.02em;text-transform:none;color:#000000;margin:26px 48px 22px 0}
${S}.cover .cv-period{grid-column:1;font-family:var(--font-mono);font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#000000;opacity:1}
${S}.cover .cv-verdict{grid-column:2;grid-row:1 / span 3;align-self:end;margin:0 0 72px 48px;border:0;box-shadow:none;background:transparent;padding:0 64px 0 0;font-family:var(--font-heading);font-size:30px;line-height:1.3;font-weight:400;color:#000000;max-width:none}
${S}.cover .cv-logo{position:absolute;left:72px;top:52px;margin:0;padding:0;border:0;box-shadow:none;background:none}
${S}.cover .cv-logo img{height:22px;filter:brightness(0)}
${S}.cover .sl-foot{border-top:0;color:#000000}
${S}.cover .sl-foot > span:last-child{visibility:hidden}
`;
}
