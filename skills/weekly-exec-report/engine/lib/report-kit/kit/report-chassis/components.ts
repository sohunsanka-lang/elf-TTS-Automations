/**
 * report-chassis/components: the component anatomy, as data.
 *
 * `lib/house-skin/` owns COLOUR and TYPE. This file owns SHAPE: borders,
 * shadows, headings, tables, chips, tiles. Both halves make one visual system.
 *
 * Every rule below is skin-independent: it references `var(--...)` custom
 * properties emitted by houseRootCss(), never a literal. The signature moves
 * are constants, not repeated literals, so "3px" exists once.
 *
 * Two anatomies live here. Skin B (reports) is neo-brutalist. Skin C (the
 * creator-facing brief) is flat, because hard borders and offset shadows read
 * as a ledger at phone width. `componentCss(name)` picks by skin name so a
 * renderer cannot pair one skin's palette with the other's shape.
 */

// --------------------------------------------------------------------------- //
// Signature moves, Skin B. One definition each.
// --------------------------------------------------------------------------- //

/** Cards, tiles, tables. */
export const BORDER_CARD = "3px solid var(--ink)";
/** Hero only. */
export const BORDER_HERO = "4px solid var(--ink)";
/** Chips and basis tags. */
export const BORDER_CHIP = "2px solid var(--ink)";
/** Table row rules. */
export const RULE_ROW = "2px solid var(--ink)";
/** Inline link underline: the one rule that tracks the accent, not ink. */
export const RULE_LINK = "2px solid var(--clay-deep)";

/** Offset hard shadows. No blur, ever. */
export const SHADOW_TILE = "5px 5px 0 var(--ink)";
export const SHADOW_H2 = "6px 6px 0 var(--clay)";
export const SHADOW_HERO = "12px 12px 0 var(--ink)";

/** Page width. Wide enough for a 12-column table without a scrollbar at laptop width. */
export const PAGE_MAX = "1100px";

// --------------------------------------------------------------------------- //
// Skin B component groups
// --------------------------------------------------------------------------- //

/** Reset, page frame, base type. */
export function baseCss(): string {
  return `*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);line-height:1.55;-webkit-font-smoothing:antialiased}
.wrap{max-width:${PAGE_MAX};margin:0 auto;padding:0 20px 80px}
h1,h2,h3,.serif,.kpi .val{font-family:var(--font-heading);font-weight:900}
h3{font-size:17px;margin:26px 0 8px}
p{margin:0 0 12px}
b,strong{color:var(--ink);font-weight:800}
.muted{color:var(--muted);font-size:11px;font-weight:500}
.sub{font-size:13.5px;color:var(--slate);margin:18px 0 14px;max-width:80ch}
.legend{font-size:11.5px;color:var(--muted);margin-top:10px;line-height:1.5}
.mono{font-family:var(--font-mono);font-size:12px}
a.vlink{color:var(--clay-deep);text-decoration:none;border-bottom:${RULE_LINK};font-weight:800;white-space:nowrap}
a.vlink:hover{background:var(--clay-deep);color:#fff}`;
}

/** The client identity bar: the client's logo, or the brand name in display type. */
export function brandbarCss(): string {
  return `.brandbar{display:flex;align-items:center;justify-content:center;gap:18px;padding:26px 0 18px}
.brandbar:has(.stamp){justify-content:space-between}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;letter-spacing:-.01em}
.mark{display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;flex:none}
.mark img{display:block;width:auto;height:auto}
.brand-word{font-size:26px;font-weight:900;letter-spacing:-.03em;color:var(--ink);font-family:var(--font-heading)}
.brandbar .stamp{font-size:10px;letter-spacing:.16em;text-transform:uppercase;font-weight:800;color:var(--muted)}`;
}

/** Accent hero box: 4px ink border, 12px ink shadow, white type on the accent. */
export function heroCss(): string {
  // Every rule is scoped under .hero on purpose: these names (.eyebrow, .dek,
  // .metaline) are generic, and unscoped the white-on-accent colours would leak
  // onto cream and the text would disappear.
  return `.hero{background:var(--clay);border:${BORDER_HERO};box-shadow:${SHADOW_HERO};padding:38px 34px 32px;margin:4px 0 40px}
.hero .eyebrow{font-size:12px;text-transform:uppercase;letter-spacing:.18em;font-weight:800;color:#fff;opacity:.82}
.hero h1{font-size:48px;line-height:1.02;margin:12px 0 14px;color:#fff;letter-spacing:-.02em}
.hero .dek{font-size:16px;color:#fff;opacity:.93;max-width:66ch;margin:0}
.hero .dek b{color:#fff;font-weight:900}
.hero .metaline{font-size:13px;color:#fff;opacity:.82;margin-top:16px}
.hero .metaline b{color:#fff;font-weight:800}
.hero .metaline a{color:#fff}`;
}

/** KPI scorecard tiles and the generic card. */
export function tileCss(): string {
  return `.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin:28px 0 0}
.kpi{background:var(--card);padding:16px 15px;border:${BORDER_CARD};box-shadow:${SHADOW_TILE};text-align:left}
.kpi .lbl{font-size:10.5px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted);font-weight:800;white-space:nowrap}
.kpi .val{font-size:32px;margin-top:4px;color:var(--ink);letter-spacing:-.02em;line-height:1.08}
.kpi .d{font-size:12px;margin-top:3px;font-weight:800}
.kpi .note{font-size:10.5px;color:var(--muted);margin-top:2px}
.card{background:var(--card);border:${BORDER_CARD};box-shadow:${SHADOW_TILE};padding:16px 18px;margin:12px 0}
.hero .kpis{margin-top:24px}
/* the verdict matrix: four counts, one per call */
.matrix{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin:14px 0}
.mq{border:${BORDER_CARD};box-shadow:${SHADOW_TILE};padding:14px;background:var(--card)}
.mq .qn{font-family:var(--font-heading);font-size:32px;line-height:1.05;font-weight:900}
.mq .ql{font-size:11px;font-weight:900;text-transform:uppercase;letter-spacing:.04em;margin-top:3px}
.mq .qd{font-size:10.5px;color:var(--muted);margin-top:5px}
.mq.scale{background:var(--green-tint)}.mq.scale .ql{color:var(--green)}
.mq.maintain{background:var(--blue-tint)}.mq.maintain .ql{color:var(--blue)}
.mq.replace{background:var(--clay-tint)}.mq.replace .ql{color:var(--clay-deep)}
.mq.cut .ql{color:var(--slate)}
.cap{display:block;font-size:11px;color:var(--muted);margin-top:2px;white-space:normal;max-width:34ch}
.moves td.n{width:34px;font-weight:900}
.moves .why{display:block;font-size:12px;color:var(--slate);margin-top:4px;white-space:normal;max-width:78ch}
.tag{display:inline-block;font-size:8px;font-weight:900;text-transform:uppercase;letter-spacing:.04em;padding:2px 6px;border:${BORDER_CHIP};background:var(--card);color:var(--ink);vertical-align:middle;margin-left:5px}`;
}

/** h2 = white display type on an ink box with a clay shadow and a numbered square. */
export function h2Css(): string {
  return `h2{font-size:24px;margin:54px 0 0;display:inline-flex;align-items:center;gap:12px;background:var(--ink);color:#fff;padding:8px 16px;box-shadow:${SHADOW_H2}}
h2 .n{font-size:13px;font-weight:900;color:var(--ink);background:#fff;min-width:26px;height:26px;padding:0 6px;display:inline-flex;align-items:center;justify-content:center;flex:none}
h2 + *{margin-top:18px}`;
}

/** Caveat and read banners. Tone classes are status, house-locked. */
export function bannerCss(): string {
  return `.banner{padding:18px 20px;background:var(--clay-tint);border:${BORDER_CARD};box-shadow:${SHADOW_H2};font-size:14px;color:var(--slate);margin:24px 0 8px}
.banner b{color:var(--ink)}
.banner .bh{font-weight:900;color:var(--ink);font-size:13px;display:block;margin-bottom:6px;text-transform:uppercase;letter-spacing:.06em}
.banner.warn{background:var(--amber-tint)}
.banner.alert{background:var(--red-tint)}
.banner.quiet{background:var(--card);box-shadow:none}`;
}

/**
 * Tables. Ink header, 2px ink row rules, hard border and offset shadow on the
 * WRAPPER, which scrolls sideways when a table is wider than the page.
 *
 * Cells do not wrap by default, so a 12-column table lays out at its natural
 * width instead of squeezing every column to a sliver and turning each row
 * into six lines. Prose columns opt in to wrapping with `td.text`, bounded so
 * one long product title cannot widen the whole table.
 */
export function tableCss(): string {
  return `.table-wrap{overflow-x:auto;margin:14px 0 8px;border:${BORDER_CARD};box-shadow:${SHADOW_TILE};background:var(--card)}
.table-wrap table{border:0;box-shadow:none;margin:0}
.table-wrap + .table-wrap{margin-top:18px}
table{border-collapse:collapse;width:100%;font-size:13px;background:var(--card)}
th,td{padding:10px 12px;text-align:left;border-bottom:${RULE_ROW};vertical-align:top;white-space:nowrap}
tr:last-child td{border-bottom:none}
th{background:var(--ink);color:#fff;font-weight:800;font-size:10px;text-transform:uppercase;letter-spacing:.07em}
td.num,th.num{text-align:right;font-variant-numeric:tabular-nums}
td.text,th.text{white-space:normal;min-width:22ch;max-width:44ch}
td.strong,.strong{font-weight:900;color:var(--ink)}
td.flag{background:var(--clay-tint);color:var(--clay-deep);font-weight:800}
td svg{display:block}
.delta{font-weight:800;font-size:12.5px}
.delta.neg,.delta-neg{color:var(--clay-deep);font-weight:800}.delta.pos,.delta-pos{color:var(--green);font-weight:800}.delta.flat,.delta-flat{color:var(--muted)}.delta-warn{color:var(--amber);font-weight:800}`;
}

/**
 * Verdict chips. Semantics are house-locked and identical in every skill:
 * green means fund it, clay means stop it, amber means watch, blue means hold.
 */
export function chipCss(): string {
  return `.chip{display:inline-block;padding:3px 9px;font-size:10px;font-weight:900;text-transform:uppercase;letter-spacing:.04em;border:${BORDER_CHIP};white-space:nowrap}
.chip-scale,.chip-good{background:var(--green-tint);color:var(--green)}
.chip-maintain{background:var(--blue-tint);color:var(--blue)}
.chip-replace{background:var(--clay-tint);color:var(--clay-deep)}
.chip-cut{background:var(--paper);color:var(--slate)}
.chip-warn{background:var(--amber-tint);color:var(--amber)}
.chip-bad{background:var(--red-tint);color:var(--red)}
.chip-ink{background:var(--ink);color:#fff}
.prov{font-size:10px;color:var(--muted);border:1px solid var(--muted);padding:0 4px;vertical-align:middle;margin-left:4px}
.prov.ok{color:var(--green);border-color:var(--green)}`;
}

/** Footer rule and the client's footer mark. */
export function footCss(): string {
  return `.foot{margin-top:48px;font-size:11px;color:var(--muted);border-top:${BORDER_CARD};padding-top:16px;display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap}
.foot .fb{display:flex;align-items:center;gap:8px}`;
}

/** Responsive collapse. Shadows shrink so they do not overflow a narrow page. */
export function responsiveCss(): string {
  return `@media(max-width:760px){.kpis,.matrix{grid-template-columns:repeat(2,1fr)}.hero h1{font-size:34px}.hero{box-shadow:8px 8px 0 var(--ink);padding:26px 20px 22px}.wrap{padding:0 14px 60px}h2{font-size:20px}}
@media print{.hero,.kpi,.card,.banner,.table-wrap{box-shadow:none;break-inside:avoid}h2{break-after:avoid;box-shadow:none}}`;
}

/** The Skin B (neo-brutalist) component sheet. */
export function brutalComponentCss(): string {
  return [
    baseCss(),
    brandbarCss(),
    heroCss(),
    tileCss(),
    h2Css(),
    bannerCss(),
    tableCss(),
    chipCss(),
    footCss(),
    responsiveCss(),
  ].join("\n\n");
}

// --------------------------------------------------------------------------- //
// Skin C: the field-brief anatomy
//
// Flat surfaces, hairline rules, small radii, no offset shadows. The signature
// move is the DARK COVER: the part of the document read once (who, what, the
// hook) sits on ink, and the part read repeatedly on set (the shot list) sits
// on white directly below it, at the largest type on the page.
// --------------------------------------------------------------------------- //

/** Hairline, not a hard border. */
export const FIELD_HAIRLINE = "1px solid var(--line)";
/** Small, consistent softening. Never a pill, never a hard square. */
export const FIELD_RADIUS = "6px";
/** The numbered step badge, sized to stay legible at arm's length. */
export const FIELD_BADGE = "26px";

/** Reset, page frame, base type. */
export function fieldBaseCss(): string {
  return `*{box-sizing:border-box}
body{margin:0;background:var(--surface-alt);color:var(--ink);line-height:1.55;-webkit-font-smoothing:antialiased;font-family:var(--font-body)}
.wrap{max-width:720px;margin:0 auto;background:var(--paper);min-height:100vh}
h1,h2,h3{font-family:var(--font-heading);letter-spacing:-.02em;margin:0}
p{margin:0}
b,strong{font-weight:700}
a{color:var(--clay-deep);text-decoration:none;font-weight:700}
a:hover{text-decoration:underline}
.muted{color:var(--muted)}
.eyebrow{font-size:10px;letter-spacing:.18em;text-transform:uppercase;font-weight:700;color:var(--clay-deep)}
.lead{font-size:13px;line-height:1.55;color:var(--muted);margin-top:6px}
.cite{display:flex;gap:8px;font-size:12px;line-height:1.5;color:var(--muted);margin-top:8px}
.cite::before{content:"\\2193";color:var(--line);flex:none}
.chip{display:inline-block;padding:2px 8px;font-size:9.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;border-radius:3px;border:${FIELD_HAIRLINE}}
.chip-good{background:var(--green-tint);color:var(--green);border-color:var(--green-tint)}
.chip-maintain{background:var(--blue-tint);color:var(--blue);border-color:var(--blue-tint)}`;
}

/** The dark cover. Read once, before the shoot: brand, hook, product. */
export function fieldCoverCss(): string {
  return `.cover{background:var(--ink);color:#fff;padding:26px 26px 30px}
.cover .brandbar{display:flex;align-items:center;justify-content:space-between;gap:12px}
.cover .logo{height:26px;width:auto;display:block}
.cover .logo.dark{filter:invert(1) brightness(2)}
.cover .brand-word{font-family:var(--font-heading);font-size:19px;font-weight:700;letter-spacing:-.02em;color:#fff}
.cover .stamp{font-size:9.5px;letter-spacing:.16em;text-transform:uppercase;font-weight:700;color:var(--muted)}
.cover .eyebrow{color:var(--clay);margin-top:30px;display:block}
.cover h1{font-size:34px;line-height:1.14;font-weight:700;margin-top:12px;color:#fff;text-wrap:pretty}
.cover .cite{color:var(--muted);margin-top:12px}
.cover .prod{display:flex;gap:14px;align-items:center;margin-top:24px;padding-top:20px;border-top:1px solid rgba(255,255,255,.14)}
.cover .photo{width:64px;height:64px;flex:none;border-radius:${FIELD_RADIUS};overflow:hidden;background:#fff}
.cover .photo img{width:100%;height:100%;object-fit:contain;display:block}
.cover .photo .none{font-size:9px;color:var(--muted);text-align:center;padding:18px 4px}
.cover .pname{font-weight:700;font-size:14px;line-height:1.3;color:#fff}
.cover .pmeta{font-size:12px;color:var(--muted);margin-top:3px;line-height:1.45}
.cover .pmeta b{color:#fff}`;
}

/** The product band under the cover: photo left, name, positioning and who it is for right. */
export function fieldProductCss(): string {
  return `.prodband{display:flex;gap:16px;align-items:flex-start;margin:20px 26px 0;padding:16px;border:${FIELD_HAIRLINE};border-radius:${FIELD_RADIUS};background:var(--card)}
.prodband .photo{width:84px;height:84px;flex:none;border-radius:${FIELD_RADIUS};overflow:hidden;background:var(--surface-alt);border:${FIELD_HAIRLINE}}
.prodband .photo img{width:100%;height:100%;object-fit:contain;display:block}
.prodband .photo .none{font-size:9px;color:var(--muted);text-align:center;padding:30px 4px;line-height:1.3}
.prodband .who{flex:1;min-width:0}
.prodband .pname{font-family:var(--font-heading);font-weight:700;font-size:15px;line-height:1.3;margin-top:4px}
.prodband .pmeta{font-size:12.5px;color:var(--slate);margin-top:6px;line-height:1.5}
.prodband .pmeta+.pmeta{margin-top:8px}
.cover .logo-chip{background:#fff;padding:6px 10px;border-radius:${FIELD_RADIUS};display:inline-flex}`;
}

/** Section heads. Type only: no bar, no shadow, no rule. */
export function fieldSectionCss(): string {
  return `.sec{padding:28px 26px 0}
.sec h2{font-size:15px;font-weight:700;display:flex;align-items:baseline;justify-content:space-between;gap:12px}
.sec h2 .count{font-size:10px;letter-spacing:.14em;text-transform:uppercase;font-weight:700;color:var(--muted)}
.sec h3{font-size:13px;font-weight:700;margin-top:22px}
.sec .lead a{font-weight:400}`;
}

/** The shot list: largest body type in the document, one card per shot. */
export function fieldShotCss(): string {
  return `.shots{display:flex;flex-direction:column;gap:8px;margin-top:14px}
.shot{display:flex;gap:14px;align-items:flex-start;padding:16px;border:${FIELD_HAIRLINE};border-radius:${FIELD_RADIUS};background:var(--card)}
.shot .badge{width:${FIELD_BADGE};height:${FIELD_BADGE};flex:none;border-radius:50%;background:var(--ink);color:#fff;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center}
.shot .txt{font-size:15px;line-height:1.5}`;
}

/** Label and value setup rows, as chips rather than a table. */
export function fieldSetupCss(): string {
  return `.setup{display:flex;flex-direction:column;gap:10px;margin-top:14px}
.srow{display:flex;gap:10px;align-items:baseline}
.slabel{font-size:9.5px;letter-spacing:.1em;text-transform:uppercase;font-weight:700;color:#fff;background:var(--muted);padding:3px 7px;border-radius:3px;flex:none;min-width:86px;text-align:center}
.sval{font-size:14px;line-height:1.5}
.sval .cite{margin-top:4px}`;
}

/** Selling points and objection handlers: claim, then quiet evidence. */
export function fieldPointCss(): string {
  return `.points{display:flex;flex-direction:column;gap:14px;margin-top:14px}
.point{display:flex;gap:12px;align-items:flex-start}
.point .n{font-family:var(--font-heading);font-size:20px;line-height:1.1;color:var(--clay);font-weight:700;min-width:22px}
.point .claim{font-size:14.5px;font-weight:700;line-height:1.4}
.point .claim .chip{margin-left:8px;vertical-align:middle}
.point .ev{font-size:12px;color:var(--muted);margin-top:4px;line-height:1.5}
.threewrap{margin-top:22px}
.three{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:10px}
.three .t{padding:14px;border:${FIELD_HAIRLINE};border-radius:${FIELD_RADIUS}}
.three .t b{display:block;font-size:12px;letter-spacing:.06em;text-transform:uppercase;margin-bottom:6px}
.three .t p{font-size:13px;line-height:1.5;color:var(--slate)}`;
}

/** Winner cards: rank, handle, attributed total, what it did, what it said, a link. */
export function fieldWinnerCss(): string {
  return `.wgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:14px}
.wc{display:block;min-width:0}
.wc>a{display:block}
.wthumb{display:block;position:relative;aspect-ratio:4/5;border-radius:${FIELD_RADIUS};overflow:hidden;background:var(--surface-alt)}
.wthumb img{width:100%;height:100%;object-fit:cover;display:block}
.wthumb .play{position:absolute;left:6px;bottom:6px;background:var(--ink);color:#fff;font-size:9px;font-weight:700;letter-spacing:.06em;padding:3px 6px;border-radius:3px;opacity:.9}
.wc .eyebrow{color:var(--muted)}
.wh{font-weight:700;font-size:12px;margin-top:6px;color:var(--ink);overflow-wrap:anywhere}
.wg{font-family:var(--font-heading);font-size:22px;font-weight:700;color:var(--clay);margin-top:4px;line-height:1.1}
.wv{font-size:10.5px;color:var(--muted);margin-top:2px}
.ww{font-size:12px;line-height:1.5;color:var(--slate);margin-top:8px}
.wc .cite{margin-top:8px}
.wc .watch{margin-top:auto;padding-top:10px;font-size:12px}`;
}

/** Bands: the compliance warning and the data-basis note. */
export function fieldBandCss(): string {
  return `.band{margin:28px 26px 0;padding:16px;border-radius:${FIELD_RADIUS};background:var(--surface-alt)}
.band .bh{font-size:10px;letter-spacing:.16em;text-transform:uppercase;font-weight:700;color:var(--ink)}
.band .rows{display:flex;flex-direction:column;gap:8px;margin-top:10px;font-size:13.5px;line-height:1.5}
.band ul{margin:10px 0 0;padding-left:18px;font-size:13.5px;line-height:1.5}
.band li{margin:6px 0}
.band.alert{background:var(--red-tint)}
.band.alert .bh{color:var(--red)}
.band.note{font-size:12px;line-height:1.55;color:var(--slate)}
.band.note p+p{margin-top:8px}`;
}

/** Footer. A hairline and a quiet line of provenance. */
export function fieldFootCss(): string {
  return `.foot{margin:30px 26px 0;padding:16px 0 40px;border-top:${FIELD_HAIRLINE};font-size:10.5px;color:var(--muted);line-height:1.5}
.foot p+p{margin-top:8px}
.foot .fb{display:flex;align-items:center;gap:8px;margin-bottom:8px}
.foot .fb img{height:18px;width:auto}`;
}

/** Phone and print rules for the brief. */
export function fieldResponsiveCss(): string {
  return `@media(max-width:560px){.wgrid,.three{grid-template-columns:1fr}.cover h1{font-size:28px}.sec,.band{padding-left:18px;padding-right:18px}.band{margin-left:18px;margin-right:18px}.foot{margin-left:18px;margin-right:18px}}
@media print{body{background:#fff}.wrap{max-width:none}.cover{-webkit-print-color-adjust:exact;print-color-adjust:exact}.shot,.wc,.band,.point,.three .t{break-inside:avoid}.sec h2{break-after:avoid}}`;
}

/** The Skin C component sheet. */
export function fieldComponentCss(): string {
  return [
    fieldBaseCss(),
    fieldCoverCss(),
    fieldProductCss(),
    fieldSectionCss(),
    fieldShotCss(),
    fieldSetupCss(),
    fieldPointCss(),
    fieldWinnerCss(),
    fieldBandCss(),
    fieldFootCss(),
    fieldResponsiveCss(),
  ].join("\n\n");
}

// --------------------------------------------------------------------------- //
// The creative brief: one fixed 1080x1920 portrait canvas on Skin B.
//
// The layout is the reference brief mockup's (header; hook beside the product;
// three selling points; the filming setup; study the winners with the light,
// frame, cut strip), dressed in the house neo-brutalist moves. Every size is in
// cqw, a percentage of the canvas width, so the same page scales exactly to a
// phone and prints at 1080x1920. 1cqw is 10.8px at full size.
// --------------------------------------------------------------------------- //

export function briefCanvasCss(): string {
  return `.wrap{max-width:none;padding:0;margin:0}
body{background:var(--ink);min-height:100vh;display:flex;align-items:center;justify-content:center}
.canvas{width:min(1080px,100vw,calc(100vh * 9 / 16));aspect-ratio:9/16;flex:none;margin:0 auto;container-type:inline-size;overflow:hidden;background:var(--paper)}
.sheet{height:100%;display:flex;flex-direction:column;justify-content:space-between;padding:3.9cqw 6.667cqw 3.9cqw;gap:2.2cqw;font-size:1.75cqw;line-height:1.45;overflow:hidden}
.canvas p{margin:0}
.canvas .eyebrow{font-family:var(--font-body);font-size:1.75cqw;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--clay-deep)}
.canvas .cite{display:block;font-family:var(--font-mono);font-style:italic;font-size:1.45cqw;line-height:1.45;color:var(--slate);margin-top:.5cqw}
.canvas .cite::before{content:"\\21B3  ";font-style:normal}
.bhead{display:flex;align-items:center;gap:2.6cqw}
.bhead .logo-chip{display:inline-flex;align-items:center;background:var(--card);border:.28cqw solid var(--ink);box-shadow:.5cqw .5cqw 0 var(--ink);padding:1cqw 1.6cqw;flex:none}
.bhead .logo-chip img{height:4cqw;width:auto;display:block}
.bhead .brand-word{font-family:var(--font-heading);font-weight:900;font-size:3cqw}
.bhead .eyebrow{font-size:1.75cqw;line-height:1.3}
.hookzone{display:grid;grid-template-columns:minmax(0,58fr) minmax(0,36fr);gap:5.2cqw;align-items:center}
.hookzone h1{font-family:var(--font-heading);font-weight:900;font-size:5.4cqw;line-height:1.04;letter-spacing:-.02em;margin:1.2cqw 0 1.2cqw;color:var(--ink);text-wrap:pretty}
.photo{background:var(--card);border:.28cqw solid var(--ink);box-shadow:.7cqw .7cqw 0 var(--ink);aspect-ratio:1;display:flex;align-items:center;justify-content:center;overflow:hidden;padding:1.4cqw}
.photo img{max-width:100%;max-height:100%;object-fit:contain;display:block}
.photo .none{font-size:1.3cqw;color:var(--muted);text-align:center}
.zone h2{all:unset;display:block;font-family:var(--font-body);font-size:1.75cqw;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--clay-deep);margin-bottom:1.3cqw}
.sp+.sp{margin-top:1.1cqw}
.sp .claim{font-family:var(--font-body);font-weight:700;font-size:2.4cqw;line-height:1.2;letter-spacing:-.01em;color:var(--ink)}
.sp .claim .n{color:var(--clay-deep);margin-right:.6cqw}
.sp .chip{font-size:1cqw;padding:.3cqw .8cqw;margin-left:1cqw;vertical-align:.3cqw}
.setup{display:grid;grid-template-columns:15cqw minmax(0,1fr);row-gap:.7cqw;column-gap:2cqw;font-size:1.8cqw;line-height:1.38}
.setup .lbl{color:var(--muted);font-weight:700}
.setup ol{margin:0;padding-left:0;list-style:none;counter-reset:s}
.setup li{counter-increment:s}
.setup li::before{content:"(" counter(s) ") ";color:var(--clay-deep);font-weight:700}
.wgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2.1cqw;margin-top:1cqw}
.wc{min-width:0}
.wc a{color:inherit;text-decoration:none}
.wc>a{display:block}
.wthumb{display:block;position:relative;aspect-ratio:3/2;overflow:hidden;background:var(--card);border:.28cqw solid var(--ink);box-shadow:.5cqw .5cqw 0 var(--ink)}
.wthumb img{width:100%;height:100%;object-fit:cover;object-position:center 30%;display:block}
.wthumb .nothumb{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-family:var(--font-heading);font-size:4cqw;color:var(--muted)}
.canvas .wcap{font-family:var(--font-mono);font-size:1.3cqw;margin-top:1.7cqw;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wcap b{color:var(--clay-deep)}
.tips{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));background:var(--surface-alt);border:.28cqw solid var(--ink);box-shadow:.5cqw .5cqw 0 var(--ink);margin-top:1.6cqw}
.tip{padding:1.5cqw 1.7cqw;border-right:.28cqw solid var(--ink)}
.tip:last-child{border-right:0}
.tip .tl{font-family:var(--font-mono);font-size:1.2cqw;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--clay-deep)}
.tip p{font-size:1.35cqw;line-height:1.45;margin-top:.5cqw;color:var(--ink)}
.avoid{background:var(--clay-tint);border:.28cqw solid var(--ink);box-shadow:.6cqw .6cqw 0 var(--clay);padding:1.3cqw 2cqw}
.avoid ul{margin:0;padding-left:2.2cqw;font-size:1.7cqw;line-height:1.45}
@page{size:1080px 1920px;margin:0}
@media print{body{background:var(--paper);display:block;min-height:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}.canvas{width:1080px}}`;
}

/**
 * The component sheet for a skin. A skin is a palette AND a shape, so the
 * anatomy is selected by name here rather than chosen by each renderer.
 * Skin A shares Skin B's anatomy; only the palette is calmer.
 */
export function componentCss(skin: "A" | "B" | "C" = "B"): string {
  return skin === "C" ? fieldComponentCss() : brutalComponentCss();
}
