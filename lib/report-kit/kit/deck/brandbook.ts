/**
 * deck/brandbook: the second deck theme, a brand-book look.
 *
 * Layout language: one giant uppercase headline per slide, a brand-colour cover with the
 * headline set in the deep tone, small pill labels, soft rounded cards on a tint, and a table
 * that is one rounded card with a tinted header row. Flat: no ink borders, no offset shadows.
 *
 * It is a LAYER over the deck anatomy, not a fork. `deckCss()` stays the house theme and is
 * unchanged; this adds one class (`.bb` on the deck) and the overrides below. Every colour is
 * a skin token or a mix of two, so the client's accent (and its deep partner) carries the whole
 * deck. Nothing here names a client.
 */

/** Tints are mixes of the accent into the card colour: they follow the client, never a literal. */
const TINT = "color-mix(in srgb, var(--clay) 14%, var(--card))";
const TINT_STRONG = "color-mix(in srgb, var(--clay) 28%, var(--card))";
const RULE = "color-mix(in srgb, var(--clay) 30%, var(--card))";
const HEAD_ROW = "color-mix(in srgb, var(--clay) 62%, var(--card))";

export function brandbookCss(): string {
  const S = ".deck.bb .slide";
  return `
/* theme: brandbook */
${S}{border:0;background:var(--card);color:var(--slate);padding:46px 64px 0;font-family:var(--font-body)}
${S} .sl-head{align-items:flex-start;margin-bottom:26px}
${S} .sl-eyebrow{display:inline-block;background:var(--clay);color:var(--card);padding:5px 12px;border-radius:999px;font-size:11px;font-weight:800;letter-spacing:.12em}
${S} h2.sl-title{margin:14px 0 0;font-family:var(--font-body);font-size:50px;line-height:.98;font-weight:900;letter-spacing:-.035em;text-transform:uppercase;color:var(--clay);max-width:840px}
${S} h2.sl-title.long{font-size:42px;line-height:1}
${S} h2.sl-title.xlong{font-size:36px;line-height:1.02}
${S} .sl-head:has(h2.sl-title.long){margin-bottom:18px}
${S} .sl-sub{font-size:13px;line-height:1.45;color:var(--clay-deep);font-weight:700;max-width:300px;padding-top:6px}
${S} .sl-body{gap:16px}
/* a slide with columns above more content is the crowded case: tighter gaps and section labels */
${S} .sl-body:has(> .sl-cols){gap:10px}
${S} .sl-head:has(+ .sl-body > .sl-cols){margin-bottom:16px}
${S} .sl-body:has(> .sl-cols) .sl-h3{margin-bottom:8px}
${S} .sl-foot{border-top:0;height:44px;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--clay)}
${S} .sl-foot .mark img{height:18px}

/* KPI tiles: soft rounded cards, big deep numerals, pill-weight labels */
${S} .kpi{background:${TINT};border:0;box-shadow:none;border-radius:16px;padding:18px 18px 16px}
${S} .kpi .lbl{color:var(--clay);font-size:12px;letter-spacing:.1em}
${S} .kpi .d{font-size:13px}
${S} .kpi .note{font-size:12px}
${S} .kpi .val{font-family:var(--font-body);font-weight:900;font-size:48px;letter-spacing:-.03em;color:var(--clay-deep);margin-top:8px}
${S} .kpi .note{color:var(--clay-deep);opacity:.75}
${S} .panel{background:${TINT};border:0;box-shadow:none;border-radius:16px;padding:14px 16px}
${S} .card,${S} .sl-card{background:${TINT};border:0;box-shadow:none;border-radius:16px}
${S} .card.summary{font-size:15px;line-height:1.5;color:var(--clay-deep);font-weight:600}
${S} .sl-card{padding:12px 16px;gap:4px}
${S} .sl-card .who{font-size:19px;color:var(--clay-deep);font-weight:900;text-transform:uppercase;letter-spacing:-.01em}
${S} .sl-card .figs{color:var(--clay);font-weight:700;font-size:14px}
${S} .sl-card .hook{color:var(--slate);font-size:17px}
${S} .sl-card a{color:var(--clay);border-bottom-color:var(--clay)}
${S} .legend{color:var(--clay-deep);font-size:14px;font-weight:600;opacity:.85}
${S} .sl-h3{display:inline-block;align-self:flex-start;background:var(--clay);color:var(--card);padding:4px 11px;border-radius:999px;font-size:10.5px;letter-spacing:.12em;margin:0 0 12px}
${S} .sl-list{gap:8px;font-size:15px;color:var(--clay-deep);font-weight:600}
${S} .sl-list li::before{width:9px;height:9px;border-radius:50%;background:var(--clay);top:.5em}

/* table: one rounded card, tinted header row with white caps, hairline rules, caps first column */
${S} .table-wrap{border:0;box-shadow:none;border-radius:16px;overflow:hidden;background:var(--card);outline:1px solid ${RULE}}
${S} table{border:0;box-shadow:none}
${S} table{font-size:17px}
${S} thead th{background:${HEAD_ROW};color:var(--card);border:0;font-size:13px;font-weight:900;letter-spacing:.1em;text-transform:uppercase;padding:14px 18px}
${S} tbody td{border:0;border-top:1px solid ${RULE};padding:13px 18px;color:var(--clay-deep);font-weight:600}
${S} tbody tr:first-child td{border-top:0}
${S} .st thead th{padding-top:7px;padding-bottom:7px}
${S} .st tbody td{padding:6px 16px;font-size:15px}
${S} .tc{padding:10px 12px;gap:4px}
${S} tbody td:first-child{color:var(--clay);font-weight:900;text-transform:uppercase;letter-spacing:-.005em}

/* charts: flat fills, no ink outline */
${S} .cbars{gap:12px}
${S} .cbar-row{grid-template-columns:200px 1fr auto;gap:14px;margin:0}
${S} .cbar-track{height:26px;border:0;border-radius:999px;background:${TINT_STRONG}}
${S} .cbar-fill{border-radius:999px}
${S} .cbar-label{font-size:15px;color:var(--clay-deep);font-weight:800;text-transform:uppercase}
${S} .cbar-val{font-size:15px;color:var(--clay-deep)}
${S} .legend-row{color:var(--clay-deep)}
${S} .legend-row .sw{border:0;border-radius:3px}

/* cover: the brand colour is the ground, the headline is white at poster scale */
${S}.cover{background:var(--clay);color:var(--card);padding:56px 64px 0;border:0}
${S}.cover .sl-eyebrow{background:var(--card);color:var(--clay);opacity:1;align-self:flex-start}
${S}.cover h1{font-family:var(--font-body);font-size:96px;line-height:.92;font-weight:900;letter-spacing:-.045em;text-transform:uppercase;color:var(--card);margin:18px 0 22px;max-width:1100px}
${S}.cover .cv-period{font-size:19px;font-weight:700;color:var(--card);opacity:1;letter-spacing:.02em}
${S}.cover .cv-verdict{margin-top:30px;border:0;box-shadow:none;border-radius:16px;background:color-mix(in srgb, var(--clay-deep) 24%, var(--clay));padding:18px 22px;font-size:20px;line-height:1.4;font-weight:700;color:var(--card);max-width:820px}
${S}.cover .cv-logo{position:absolute;right:64px;bottom:44px;margin:0;padding:0;border:0;box-shadow:none;background:none;align-self:auto}
/* a single-colour wordmark goes white on the brand ground so it stays legible */
${S}.cover .cv-logo img{height:72px;filter:brightness(0) invert(1)}
${S}.cover .sl-foot{visibility:hidden}
/* video-led slides: brand-book headlines run to three lines, so the phones are shorter */
.deck.bb .slide .vc-phone.lg{height:290px}.deck.bb .slide .sp-phones.two .vc-phone.lg{height:250px}.deck.bb .slide .vc-phone.md{height:220px}.deck.bb .slide .vc-phone.sm{height:165px}
.deck.bb .slide .sp-chips{width:200px}.deck.bb .slide .sp-why{gap:10px}
/* daily charts and the product board: same reason, tighter rows */
.deck.bb .slide .panel.lc{padding:8px 14px}.deck.bb .slide .lc .svgwrap svg{height:175px}.deck.bb .slide .wt .lc .svgwrap svg{height:88px}.deck.bb .slide .wt .panel.lc{padding:2px 14px}.deck.bb .slide .sl-body:has(> .wt){gap:6px}.deck.bb .slide .sl-body:has(> .wt) .sl-h3{margin-bottom:8px}.deck.bb .slide .sl-body:has(> .wt) .card.summary{padding:10px 14px}.deck.bb .slide .sl-body:has(> .wt) .sl-card{padding:8px 12px}.deck.bb .slide .pb + .card.summary{font-size:14px}.deck.bb .slide .pb + .card.summary{padding:8px 14px}.deck.bb .slide .mt .spark{height:32px}.deck.bb .slide .mt-v{font-size:20px}
.deck.bb .slide .pb-row{padding:2px 0}.deck.bb .slide .pb-img{width:50px;height:50px}.deck.bb .slide .pb .pb-vid .vc-phone.sm{height:50px}.deck.bb .slide .pb-cell b{font-size:16px}.deck.bb .slide .pb-name b{font-size:13px;line-height:1.2}.deck.bb .slide .pb-name span{font-size:11px}.deck.bb .slide .pb-cell{gap:0}
`;
}

/**
 * Optional brand-book surface layer: when the brand kit carries a soft `surface` colour (a signature
 * pale tint from its brand book), cards, chips, KPI tiles and the slide ground use it in place of
 * accent mixes, and pull-quote lines use the heading face in italic sentence case. Status tones
 * are untouched. Nothing here names a client.
 */
export function brandbookSurfaceCss(surface: string): string {
  const S = ".deck.bb .slide";
  const SOFT = "color-mix(in srgb, var(--bb-surface) 45%, #FFFFFF)";
  return `
/* theme: brandbook surface */
.deck.bb{--bb-surface:${surface}}
${S} .kpi,${S} .panel,${S} .card,${S} .sl-card,${S} .tc,${S} .sp-card,${S} .sp-chip{background:${SOFT}}
${S} .sp-chip.alt{background:var(--bb-surface)}
${S} .pb-img,${S} .vc-phone{background:${SOFT}}
${S} .card.summary,${S} .gl-read,${S} .sp-ov{font-family:var(--font-heading);font-style:italic;font-weight:500;text-transform:none}
${S} .cbar-track{background:${SOFT}}
${S} .dv-right{background:var(--bb-surface)}
${S} .pyr-band.b4,${S} .pyr-band.b5,${S} .pyr-band.b6{background:var(--bb-surface)}
${S} .st tr.own td{background:var(--bb-surface)}
`;
}
