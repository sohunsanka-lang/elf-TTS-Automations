/**
 * deck/pill: the fourth deck theme, a clean retail look built on a deep accent and a light partner.
 *
 * Layout language: a white ground with every word in the accent, bold uppercase headlines,
 * tracked uppercase labels, pill-shaped tags and buttons, rounded 20px cards outlined in the
 * light partner colour, tables and card headers on a solid accent bar with white caps, and an
 * accent cover carrying a starburst badge. Built for brands whose accent is dark enough to carry
 * white type and whose second colour is a pale tint.
 *
 * Like brandbook and editorial it is a LAYER over the deck anatomy: one class (`.pl` on the deck)
 * plus the overrides below. The accent arrives as `--pl-accent` and the light partner as
 * `--pl-light` (brand token `surface`; a mix of the accent into white when the brand has none).
 * Every other colour is white or a mix. Nothing here names a client.
 */

const PALE = "color-mix(in srgb, var(--pl-light) 62%, #FFFFFF)";
const HAIR = "color-mix(in srgb, var(--pl-light) 80%, #FFFFFF)";
const SOFT = "color-mix(in srgb, var(--pl-accent) 70%, #FFFFFF)";
const LABEL = "font-weight:600;letter-spacing:.28em;text-transform:uppercase";

export function pillCss(accent: string, light?: string): string {
  const S = ".deck.pl .slide";
  const lightVal = light ?? `color-mix(in srgb, ${accent} 38%, #FFFFFF)`;
  return `
/* theme: pill */
.deck.pl{--pl-accent:${accent};--pl-light:${lightVal}}
${S}{border:0;background:#FFFFFF;color:var(--pl-accent);padding:38px 60px 0;font-family:var(--font-body);--ink:var(--pl-accent);--slate:var(--pl-accent);--muted:${SOFT};--line:${HAIR};--clay:var(--pl-accent);--clay-deep:var(--pl-accent);--card:#FFFFFF}
${S} .sl-head{align-items:flex-end;margin-bottom:16px}
${S} .sl-eyebrow{font-family:var(--font-body);font-size:11px;${LABEL};color:var(--pl-accent)}
${S} h2.sl-title{margin:8px 0 0;font-family:var(--font-heading);font-size:36px;line-height:1.04;font-weight:800;letter-spacing:-.02em;text-transform:uppercase;color:var(--pl-accent);max-width:880px}
${S} h2.sl-title.long{font-size:31px}
${S} .sl-sub{font-size:13px;line-height:1.5;font-weight:500;color:var(--pl-accent);max-width:320px}
${S} .sl-body{gap:14px}
/* a slide with columns above more content is the crowded case: tighter gaps and section labels */
${S} .sl-body:has(> .sl-cols){gap:10px}
${S} .sl-body:has(> .sl-cols) .sl-h3{margin-bottom:8px}
${S} .sl-foot{border-top:1.5px dashed var(--pl-light);height:40px;font-size:10px;${LABEL};letter-spacing:.2em;color:var(--pl-accent)}
${S} .sl-foot b{color:var(--pl-accent)}
${S} .sl-foot .src{color:${SOFT}}

/* KPI tiles: rounded cards outlined in the light colour, bold numerals */
${S} .kpi{background:#FFFFFF;border:1.5px solid var(--pl-light);box-shadow:none;border-radius:20px;padding:16px 18px}
${S} .kpi .lbl{color:var(--pl-accent);font-size:10.5px;${LABEL};letter-spacing:.2em}
${S} .kpi .val{font-family:var(--font-heading);font-weight:800;font-size:40px;letter-spacing:-.02em;color:var(--pl-accent);margin-top:8px}
${S} .kpi .d{font-size:12px;font-weight:600}
${S} .kpi .note{font-size:12px;color:${SOFT}}
${S} .panel{background:#FFFFFF;border:1.5px solid var(--pl-light);box-shadow:none;border-radius:20px;padding:12px 16px}
${S} .card{background:${PALE};border:0;box-shadow:none;border-radius:20px}
${S} .card.summary{font-size:15px;line-height:1.5;font-weight:500;color:var(--pl-accent);padding:14px 18px}
${S} .sl-card{background:#FFFFFF;border:1.5px solid var(--pl-light);box-shadow:none;border-radius:20px;padding:12px 16px;gap:4px}
${S} .sl-card .who{font-weight:800;font-size:17px;text-transform:uppercase;color:var(--pl-accent)}
${S} .sl-card .figs{font-size:12px;font-weight:600;color:${SOFT}}
${S} .sl-card .hook{font-size:15px;color:var(--pl-accent)}
${S} .sl-card a{font-size:10.5px;${LABEL};letter-spacing:.14em;color:var(--pl-accent);border-bottom:1.5px solid var(--pl-accent)}
${S} .legend{font-size:13px;color:${SOFT}}
/* section labels sit between two accent rules, the way the brand sets them */
${S} .sl-h3{display:block;border-top:1.5px solid var(--pl-accent);border-bottom:1.5px solid var(--pl-accent);padding:8px 0 7px;text-align:center;font-size:10.5px;${LABEL};color:var(--pl-accent);margin:0 0 12px}
${S} .sl-list{gap:8px;font-size:15px;line-height:1.4;color:var(--pl-accent)}
${S} .sl-list li{padding-left:20px}
${S} .sl-list li::before{width:8px;height:8px;border-radius:50%;background:var(--pl-light);top:.55em}

/* table: one rounded card, a solid accent header row with white caps */
${S} .table-wrap{border:1.5px solid var(--pl-light);box-shadow:none;border-radius:20px;overflow:hidden;background:#FFFFFF;outline:0}
${S} table{border:0;box-shadow:none;font-size:15px}
${S} thead th{background:var(--pl-accent);color:#FFFFFF;border:0;font-size:10.5px;${LABEL};letter-spacing:.16em;padding:11px 14px}
${S} tbody td{border:0;border-top:1px solid ${HAIR};padding:8px 14px;color:var(--pl-accent);font-weight:500}
${S} tbody tr:first-child td{border-top:0}
${S} tbody td:first-child{font-weight:700}

/* charts: accent bars on a pale track */
${S} .cbars{gap:12px}
${S} .cbar-row{grid-template-columns:210px 1fr auto;gap:16px;margin:0}
${S} .cbar-track{height:18px;border:0;border-radius:999px;background:${PALE}}
${S} .cbar-fill{border-radius:999px;background:var(--pl-accent) !important}
${S} .cbar-label{font-size:14px;font-weight:600;color:var(--pl-accent);text-transform:none}
${S} .cbar-val{font-size:14px;font-weight:700;color:var(--pl-accent)}
${S} .svgwrap,${S} .legend-row{--red:var(--pl-accent)}
${S} .legend-row{color:var(--pl-accent)}
${S} .legend-row .sw{border:0;border-radius:50%}

/* video-led slides: accent phone bezels, light chips, outlined cards */
${S} .vc-phone{border-color:var(--pl-accent);background:${PALE}}
${S} .vc-handle{font-weight:700;font-size:14px}
${S} .vc-title{font-size:10px;${LABEL};letter-spacing:.16em}
${S} .vc-stat{font-size:12px;color:${SOFT}}
${S} .vc-stat b{color:var(--pl-accent)}
${S} .sp-chip{background:${PALE};border-radius:14px;padding:8px 12px}
${S} .sp-chip.alt{background:var(--pl-accent);color:#FFFFFF}
${S} .sp-chip b{font-family:var(--font-heading);font-weight:800;font-size:24px;color:inherit}
${S} .sp-chip span{font-size:9.5px;${LABEL};letter-spacing:.14em;color:inherit}
${S} .sp-tag{font-size:10.5px;${LABEL};color:var(--pl-accent)}
${S} .sp-title{font-family:var(--font-heading);font-weight:800;font-size:30px;line-height:1.1;letter-spacing:-.01em;color:var(--pl-accent)}
${S} .sp-ov{color:var(--pl-accent)}
${S} .sp-card{background:#FFFFFF;border:1.5px solid var(--pl-light);border-radius:20px;padding:0 0 12px;overflow:hidden}
${S} .sp-card b{background:var(--pl-accent);color:#FFFFFF;font-size:13px;font-weight:600;padding:8px 14px;margin:0 0 8px}
${S} .sp-card p{padding:0 14px}
${S} .sp-link{font-size:10.5px;${LABEL};letter-spacing:.14em;color:var(--pl-accent);border-bottom:1.5px solid var(--pl-accent)}
${S} .sp-brief{background:${PALE};border-left:0;border-radius:14px;font-weight:500}
${S} .sp-brief span{${LABEL};letter-spacing:.2em;color:var(--pl-accent)}

/* daily charts and the product board */
${S} .lc-band{fill:var(--pl-light);opacity:.45}
${S} .lc-s1{stroke:var(--pl-light);stroke-width:3.5}
${S} .lc-d1,${S} .sw.lc-sw1{fill:var(--pl-light);background:var(--pl-light)}
${S} .wt-head b{font-size:10.5px;${LABEL};letter-spacing:.2em}
${S} .wt-head span{font-size:12px;color:${SOFT}}
${S} .mt-c{border-top:1.5px solid var(--pl-light)}
${S} .mt-l{font-size:10px;${LABEL};letter-spacing:.18em;color:var(--pl-accent)}
${S} .mt-v{font-family:var(--font-heading);font-weight:800;font-size:26px;color:var(--pl-accent)}
${S} .pb-head{font-size:10px;${LABEL};letter-spacing:.18em;color:var(--pl-accent);border-bottom:1.5px solid var(--pl-accent)}
${S} .pb-rank{font-family:var(--font-heading);font-weight:800;font-size:22px}
${S} .pb-img{background:${PALE};border-radius:12px}
${S} .pb-name b{font-weight:700;font-size:15px}
${S} .pb-name span{font-size:11.5px;color:${SOFT}}
${S} .pb-cell b{font-family:var(--font-heading);font-weight:800;font-size:19px}

/* summary, divider, comparison, pyramid, funnel, actions */
${S} .tc{background:#FFFFFF;border:1.5px solid var(--pl-light);border-radius:20px;padding:12px 16px}
${S} .tc-tag{background:var(--pl-light);color:var(--pl-accent);font-size:9.5px;${LABEL};letter-spacing:.16em;padding:4px 10px}
${S} .tc b{font-weight:800;font-size:16px;text-transform:uppercase;letter-spacing:-.005em}
${S} .gl-fig{font-family:var(--font-heading);font-weight:800;font-size:80px;letter-spacing:-.03em}
${S} .gl-lbl{font-size:11px;${LABEL};color:var(--pl-accent)}
${S} .gl-read{font-size:17px;line-height:1.5;font-weight:500}
${S} .dv{margin:-38px -60px 0}
${S} .dv-left{padding:0 48px 0 60px}
${S} .dv-left h1{font-family:var(--font-heading);font-weight:800;font-size:60px;text-transform:uppercase;letter-spacing:-.02em}
${S} .dv-src{${LABEL};color:var(--pl-accent)}
${S} .dv-right{background:var(--pl-light)}
${S} .dv-right p{font-size:22px;font-weight:600;color:var(--pl-accent)}
${S} .st tr.own td{background:${PALE};font-weight:700}
${S} .pyr-band{border-radius:16px}
${S} .pyr-band.b0{background:var(--pl-accent);color:#FFFFFF}
${S} .pyr-band.b1{background:color-mix(in srgb, var(--pl-accent) 72%, var(--pl-light));color:#FFFFFF}
${S} .pyr-band.b2{background:color-mix(in srgb, var(--pl-accent) 40%, var(--pl-light));color:#FFFFFF}
${S} .pyr-band.b3{background:var(--pl-light);color:var(--pl-accent)}
${S} .pyr-band.b4,${S} .pyr-band.b5,${S} .pyr-band.b6{background:${PALE};color:var(--pl-accent)}
${S} .pyr-band b{font-family:var(--font-heading);font-weight:800;font-size:20px}
${S} .pyr-band span{font-size:10.5px;${LABEL};letter-spacing:.14em}
${S} .sf-step{border-top:1.5px solid var(--pl-accent)}
${S} .sf-lbl{font-size:10px;${LABEL};letter-spacing:.18em;color:var(--pl-accent)}
${S} .sf-step b{font-family:var(--font-heading);font-weight:800;font-size:34px}
${S} .ar-head{font-size:10px;${LABEL};letter-spacing:.18em;color:var(--pl-accent);border-bottom:1.5px solid var(--pl-accent)}
${S} .ar-row{border-bottom:1px solid ${HAIR}}
${S} .ar-what b{font-weight:700;font-size:17px}
${S} .ar-what span{color:${SOFT}}
${S} .ar-own,${S} .ar-due{font-size:13px;font-weight:600}
${S}.divider{padding-bottom:0}
/* What is working slides carry a chart under three blocks: tighter labels and cards */
${S} .sl-body:has(> .wt){gap:6px}
${S} .sl-body:has(> .wt) .sl-h3{margin-bottom:6px;padding:5px 0 4px}
${S} .sl-body:has(> .wt) .card.summary{padding:8px 16px;font-size:14px}
${S} .sl-body:has(> .wt) .sl-card{padding:7px 14px}
${S} .sl-body:has(> .wt) .sl-list{gap:4px;font-size:14px}
${S} .wt .lc .svgwrap svg{height:92px}

/* cover: the accent is the ground, a white headline, the verdict on a white rounded card,
   the headline figure in a starburst badge */
${S}.cover{background:var(--pl-accent);color:#FFFFFF;padding:56px 64px 0}
${S}.cover .sl-eyebrow{color:#FFFFFF;opacity:1}
${S}.cover h1{font-family:var(--font-heading);font-size:72px;line-height:1;font-weight:800;letter-spacing:-.025em;text-transform:uppercase;color:#FFFFFF;margin:18px 0 18px;max-width:880px}
${S}.cover .cv-period{font-size:13px;${LABEL};color:var(--pl-light);opacity:1}
${S}.cover .cv-verdict{margin-top:34px;border:0;box-shadow:none;border-radius:20px;background:#FFFFFF;color:var(--pl-accent);padding:20px 26px;font-size:19px;line-height:1.45;font-weight:500;max-width:860px}
${S}.cover .cv-logo{position:absolute;right:64px;top:52px;margin:0;padding:0;border:0;box-shadow:none;background:none}
${S}.cover .cv-logo img{height:48px;filter:brightness(0) invert(1)}
${S}.cover::after{content:"";position:absolute;right:72px;bottom:70px;width:150px;height:150px;background:var(--pl-light);clip-path:polygon(50% 0%,59.3% 9.4%,71.7% 4.9%,76% 17.4%,89.1% 18.8%,87.5% 31.9%,98.8% 38.8%,91.7% 50%,98.8% 61.2%,87.5% 68.1%,89.1% 81.2%,76% 82.6%,71.7% 95.1%,59.3% 90.6%,50% 100%,40.7% 90.6%,28.3% 95.1%,24% 82.6%,10.9% 81.2%,12.5% 68.1%,1.2% 61.2%,8.3% 50%,1.2% 38.8%,12.5% 31.9%,10.9% 18.8%,24% 17.4%,28.3% 4.9%,40.7% 9.4%)}
${S}.cover .sl-foot{border-top:1.5px dashed var(--pl-light);color:#FFFFFF}
${S}.cover .sl-foot b{color:#FFFFFF}
`;
}
