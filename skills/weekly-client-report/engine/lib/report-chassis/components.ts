/* GENERATED FILE — DO NOT EDIT.
 * Source of truth: lib/report-chassis/components.ts (repo root).
 * Edit there, then run: bun run sync-house-skin
 * `bun run check-presentation` fails if this copy drifts.
 */
/**
 * report-chassis/components — the Skin B component anatomy, as data.
 *
 * `lib/house-skin/` owns COLOUR and TYPE. This file owns SHAPE: borders, shadows,
 * headings, tables, chips, tiles. Both halves are needed for one visual system,
 * and only the first half used to be enforced — which is how the repo ended up
 * with three mutually incompatible h2 treatments across four renderers while
 * `bun run check` stayed green.
 *
 * Every rule below is skin-INDEPENDENT: it references `var(--…)` custom properties
 * emitted by houseRootCss(), never a literal. That is what lets one renderer's
 * stylesheet be byte-identical to another's while their palettes differ.
 *
 * The signature moves are constants, not repeated literals, so "3px" exists once.
 * Source: reference/design-system.md §"Skin B — neo-brutalist" (signature moves)
 * and §"Component anatomy". Lifted from the gmv-max-weekly-audit engine, which
 * was the reference implementation.
 */

// --------------------------------------------------------------------------- //
// Signature moves — reference/design-system.md calls these "all load-bearing,
// skipping any one breaks the look". One definition each.
// --------------------------------------------------------------------------- //

/** Cards, tiles, tables. */
export const BORDER_CARD = "3px solid var(--ink)";
/** Hero and CTA only. */
export const BORDER_HERO = "4px solid var(--ink)";
/** Chips and basis tags. */
export const BORDER_CHIP = "2px solid var(--ink)";
/** Table row rules. */
export const RULE_ROW = "2px solid var(--ink)";
/** Inline link underline — the one rule that tracks the accent, not ink. */
export const RULE_LINK = "2px solid var(--clay-deep)";

/** Offset hard shadows — no blur, ever. */
export const SHADOW_TILE = "5px 5px 0 var(--ink)";
export const SHADOW_H2 = "6px 6px 0 var(--clay)";
export const SHADOW_HERO = "12px 12px 0 var(--ink)";
export const SHADOW_CTA = "12px 12px 0 var(--clay)";

// --------------------------------------------------------------------------- //
// Component groups
// --------------------------------------------------------------------------- //

/** Reset, page frame, base type. */
export function baseCss(): string {
  return `*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);line-height:1.55;-webkit-font-smoothing:antialiased}
.wrap{max-width:1040px;margin:0 auto;padding:0 20px 80px}
h1,h2,h3,.serif,.kpi .val,.eff .val,.mq .qn{font-family:var(--font-heading);font-weight:900}
b,strong{color:var(--ink);font-weight:800}
.muted{color:var(--muted);font-size:11px;font-weight:500}
.sub{font-size:13.5px;color:var(--slate);margin:18px 0 14px;max-width:80ch}
.legend{font-size:11.5px;color:var(--muted);margin-top:10px;line-height:1.5}
a.vlink{color:var(--clay-deep);text-decoration:none;border-bottom:${RULE_LINK};font-weight:800;white-space:nowrap}
a.vlink:hover{background:var(--clay-deep);color:#fff}`;
}

/** The client identity bar. Client logo or the brand name as display type. */
export function brandbarCss(): string {
  return `.brandbar{display:flex;align-items:center;justify-content:center;gap:18px;padding:26px 0 18px}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;letter-spacing:-.01em}
.mark{display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;flex:none}
.mark svg,.mark img{display:block;width:100%;height:100%}
.mark.logo,.mark.logo img{width:auto;height:auto}
.brand-word{font-size:26px;font-weight:900;letter-spacing:-.03em;color:var(--ink);font-family:var(--font-heading)}`;
}

/** Accent hero box: 4px ink border, 12px ink shadow, white type on the accent. */
export function heroCss(): string {
  // Every rule is scoped UNDER .hero on purpose. These names (.eyebrow, .dek,
  // .metaline) are generic enough that a renderer may also use them outside the
  // hero — unscoped, the white-on-accent colours leak onto cream and the text
  // disappears. That shipped once in the gap analysis masthead.
  return `.hero{background:var(--clay);border:${BORDER_HERO};box-shadow:${SHADOW_HERO};padding:38px 34px 32px;margin:4px 0 40px}
.hero .eyebrow{font-size:12px;text-transform:uppercase;letter-spacing:.18em;font-weight:800;color:#fff;opacity:.82}
.hero h1{font-size:52px;line-height:1.02;margin:12px 0 14px;color:#fff;letter-spacing:-.02em}
.hero .dek{font-size:16px;color:#fff;opacity:.93;max-width:62ch;margin:0}
.hero .dek b{color:#fff;font-weight:900}
.hero .metaline{font-size:13px;color:#fff;opacity:.82;margin-top:16px}
.hero .metaline b{color:#fff;font-weight:800}`;
}

/** KPI scorecard tiles + the efficiency-tile variant. */
export function tileCss(): string {
  return `.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin:28px 0 0}
.kpi{background:var(--card);padding:16px 15px;border:${BORDER_CARD};box-shadow:${SHADOW_TILE};text-align:left}
.kpi .lbl{font-size:10.5px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted);font-weight:800}
.kpi .val{font-size:32px;margin-top:4px;color:var(--ink);letter-spacing:-.02em;line-height:1.08}
.kpi .d{font-size:12px;margin-top:3px;font-weight:800}
.kpi .note{font-size:10.5px;color:var(--muted);margin-top:2px}
.effgrid{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin:14px 0}
.eff{background:var(--card);padding:15px;border:${BORDER_CARD};box-shadow:${SHADOW_TILE}}
.eff .lbl{font-size:10.5px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);font-weight:800;display:flex;align-items:center;gap:6px}
.eff .val{font-size:28px;margin-top:5px;color:var(--ink);line-height:1.1}
.eff .d{font-size:11.5px;margin-top:5px;font-weight:700}
.eff .note{font-size:10.5px;color:var(--muted);margin-top:3px}
.card{background:var(--card);border:${BORDER_CARD};box-shadow:${SHADOW_TILE};padding:16px 18px;margin:12px 0}`;
}

/** h2 = white display type on an ink box with a clay shadow and a numbered square. */
export function h2Css(): string {
  return `h2{font-size:24px;margin:54px 0 0;display:inline-flex;align-items:center;gap:12px;background:var(--ink);color:#fff;padding:8px 16px;box-shadow:${SHADOW_H2}}
h2 .n{font-size:13px;font-weight:900;color:var(--ink);background:#fff;width:26px;height:26px;display:inline-flex;align-items:center;justify-content:center;flex:none}
/* the h2 shadow hangs 6px below the box, so whatever follows must clear it or the
   two collide — a bug that only shows once a renderer puts tight copy under a heading */
h2 + *{margin-top:18px}`;
}

/** Caveat / read banner. */
export function bannerCss(): string {
  return `.banner{padding:18px 20px;background:var(--clay-tint);border:${BORDER_CARD};box-shadow:${SHADOW_H2};font-size:14px;color:var(--slate);margin:24px 0 8px}
.banner .bh{font-weight:900;color:var(--ink);font-size:13px;display:block;margin-bottom:6px;text-transform:uppercase;letter-spacing:.06em}
.banner.warn{background:var(--amber-tint)}
.banner.alert{background:var(--red-tint)}`;
}

/** Ink-filled table header, 2px ink row rules, hard border + offset shadow. */
export function tableCss(): string {
  return `table{border-collapse:collapse;width:100%;font-size:13px;background:var(--card);border:${BORDER_CARD};box-shadow:${SHADOW_TILE};margin:14px 0 8px}
th,td{padding:10px 12px;text-align:left;border-bottom:${RULE_ROW};vertical-align:top}
tr:last-child td{border-bottom:none}
th{background:var(--ink);color:#fff;font-weight:800;font-size:10px;text-transform:uppercase;letter-spacing:.07em}
td.num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
td.strong,.strong{font-weight:900;color:var(--ink)}
td.flag{background:var(--clay-tint);color:var(--clay-deep);font-weight:800}
.delta-neg{color:var(--clay-deep);font-weight:800}.delta-pos{color:var(--green);font-weight:800}.delta-flat{color:var(--muted)}.delta-warn{color:var(--amber);font-weight:800}`;
}

/**
 * Verdict chips + basis tags. Semantics are house-locked and identical in every
 * skill: green means fund it, clay means stop it (design-system.md §Component
 * anatomy). Status tones never follow the brand accent.
 */
export function chipCss(): string {
  return `.chip{display:inline-block;padding:3px 9px;font-size:10px;font-weight:900;text-transform:uppercase;letter-spacing:.04em;border:${BORDER_CHIP}}
.chip-scale{background:var(--green-tint);color:var(--green)}.chip-maintain{background:var(--blue-tint);color:var(--blue)}.chip-replace{background:var(--clay-tint);color:var(--clay-deep)}.chip-cut{background:var(--paper);color:var(--slate)}
.chip-good{background:var(--green-tint);color:var(--green)}.chip-warn{background:var(--amber-tint);color:var(--amber)}.chip-bad{background:var(--red-tint);color:var(--red)}
.chip-lever-budget{background:var(--green-tint);color:var(--green)}.chip-lever-target{background:var(--ink);color:#fff}.chip-lever-scale{background:var(--green-tint);color:var(--green)}.chip-lever-replace{background:var(--clay-tint);color:var(--clay-deep)}.chip-lever-fix{background:var(--paper);color:var(--slate)}
.tag{font-size:8px;font-weight:900;text-transform:uppercase;letter-spacing:.04em;padding:2px 6px;border:${BORDER_CHIP};background:var(--card);color:var(--ink)}
.dot.ok{color:var(--green)}.dot.bad{color:var(--clay-deep)}`;
}

/** Quadrant / matrix cards. */
export function matrixCss(): string {
  return `.matrix{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin:14px 0}
.mq{border:${BORDER_CARD};box-shadow:${SHADOW_TILE};padding:14px}
.mq .qn{font-size:32px;line-height:1.05}
.mq .ql{font-size:11px;font-weight:900;text-transform:uppercase;letter-spacing:.04em;margin-top:3px}
.mq .qd{font-size:10.5px;color:var(--muted);margin-top:5px}
.mq.scale{background:var(--green-tint)}.mq.maintain{background:var(--blue-tint)}.mq.replace{background:var(--clay-tint)}.mq.cut{background:var(--card)}`;
}

/** Footer rule + the client's footer mark. */
export function footCss(): string {
  return `.foot{margin-top:48px;font-size:11px;color:var(--muted);border-top:${BORDER_CARD};padding-top:16px;display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap}
.foot .fb{display:flex;align-items:center;gap:8px}`;
}

/** Responsive collapse. Shadows shrink so they do not overflow a narrow page. */
export function responsiveCss(): string {
  return `@media(max-width:760px){.kpis,.effgrid,.matrix{grid-template-columns:repeat(2,1fr)}.hero h1{font-size:38px}.hero{box-shadow:8px 8px 0 var(--ink);padding:26px 20px 22px}}`;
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
    matrixCss(),
    footCss(),
    responsiveCss(),
  ].join("\n\n");
}

/**
 * The component sheet for a skin. A SKIN IS A PALETTE AND A SHAPE — pairing
 * Skin C's white cool palette with Skin B's hard borders (or the reverse) is
 * exactly the kind of half-migrated render this module exists to prevent, so
 * the anatomy is selected BY NAME here rather than chosen by each renderer.
 *
 * Renderers should not call this directly — `chassisCss(skin)` in ./index.ts
 * resolves it from the skin they already hold.
 */
export function componentCss(skin: "A" | "B" | "C" | "D" = "B"): string {
  return skin === "C" ? fieldComponentCss() : skin === "D" ? panelComponentCss() : brutalComponentCss();
}

// --------------------------------------------------------------------------- //
// Skin C — "field brief" anatomy
//
// Flat surfaces, hairline rules, small radii, NO offset shadows. This exists
// because Skin B's anatomy — 3px ink borders and hard offset shadows on every
// element — reads as a ledger at phone width. A creator holding a phone in a
// kitchen needs contrast and scale, not chrome.
//
// The signature move here is the DARK COVER: the part of the document read once
// (who, what, the hook) sits on ink, and the part read repeatedly on set (the
// shot list) sits on white directly below it, at the largest type on the page.
// --------------------------------------------------------------------------- //

/** Hairline, not a hard border. */
export const FIELD_HAIRLINE = "1px solid var(--line)";
/** Small, consistent softening — never a pill, never a hard square. */
export const FIELD_RADIUS = "6px";
/** The numbered step badge, sized to stay legible at arm's length. */
export const FIELD_BADGE = "26px";

/** Reset, page frame, base type. */
export function fieldBaseCss(): string {
  return `*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);line-height:1.55;-webkit-font-smoothing:antialiased;font-family:var(--font-body)}
.wrap{max-width:720px;margin:0 auto;background:var(--paper)}
h1,h2,h3{font-family:var(--font-heading);letter-spacing:-.02em;margin:0}
b,strong{font-weight:700}
a{color:var(--clay-deep);text-decoration:none;font-weight:700}
a:hover{text-decoration:underline}
.muted{color:var(--muted)}
.eyebrow{font-size:10px;letter-spacing:.18em;text-transform:uppercase;font-weight:700;color:var(--clay-deep)}
.lead{font-size:13px;line-height:1.55;color:var(--muted);margin-top:6px}
.cite{display:flex;gap:8px;font-size:12px;line-height:1.5;color:var(--muted);margin-top:10px}
.cite .arw{color:var(--line);flex:none}`;
}

/**
 * The dark cover. Read once, before the shoot — brand, hook, product.
 * White type on ink, so it is unmistakably a different register from the
 * working half of the document below it.
 */
export function fieldCoverCss(): string {
  return `.cover{background:var(--ink);color:#fff;padding:26px 26px 30px}
.cover .brandbar{display:flex;align-items:center;justify-content:space-between;gap:12px}
.cover .logo{height:26px;width:auto;display:block;filter:invert(1) brightness(2)}
.cover .brand-word{font-family:var(--font-heading);font-size:19px;font-weight:700;letter-spacing:-.02em;color:#fff}
.cover .stamp{font-size:9.5px;letter-spacing:.16em;text-transform:uppercase;font-weight:700;color:var(--muted)}
.cover .eyebrow{color:var(--clay-deep);margin-top:30px;display:block}
.cover h1{font-size:34px;line-height:1.14;font-weight:700;margin-top:12px;color:#fff;text-wrap:pretty}
.cover .dek{font-size:12.5px;line-height:1.5;color:var(--muted);margin-top:14px}
.cover .prod{display:flex;gap:14px;align-items:center;margin-top:24px;padding-top:20px;border-top:1px solid rgba(255,255,255,.14)}
.cover .photo{width:60px;height:60px;flex:none;border-radius:${FIELD_RADIUS};overflow:hidden;background:rgba(255,255,255,.1)}
.cover .photo img{width:100%;height:100%;object-fit:cover;display:block}
.cover .pname{font-weight:700;font-size:14px;line-height:1.3}
.cover .pmeta{font-size:12px;color:var(--muted);margin-top:3px}`;
}

/** Section heads. Type only — no bar, no shadow, no rule. */
export function fieldSectionCss(): string {
  return `.sec{padding:28px 26px 0}
.sec h2{font-size:15px;font-weight:700;display:flex;align-items:baseline;justify-content:space-between;gap:12px}
.sec h2 .count{font-size:10px;letter-spacing:.14em;text-transform:uppercase;font-weight:700;color:var(--muted)}`;
}

/**
 * The shot list — the reason this skin exists. Largest body type in the
 * document, one card per shot, a filled circular badge for the step number.
 */
export function fieldShotCss(): string {
  return `.shots{display:flex;flex-direction:column;gap:8px;margin-top:16px}
.shot{display:flex;gap:14px;align-items:flex-start;padding:16px;border:${FIELD_HAIRLINE};border-radius:${FIELD_RADIUS}}
.shot .badge{width:${FIELD_BADGE};height:${FIELD_BADGE};flex:none;border-radius:50%;background:var(--ink);color:#fff;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center}
.shot .txt{font-size:15px;line-height:1.5}`;
}

/** Label/value setup rows, as chips rather than a table. */
export function fieldSetupCss(): string {
  return `.setup{display:flex;flex-direction:column;gap:10px;margin-top:14px}
.srow{display:flex;gap:10px;align-items:baseline}
.slabel{font-size:9.5px;letter-spacing:.1em;text-transform:uppercase;font-weight:700;color:#fff;background:var(--muted);padding:3px 7px;border-radius:3px;flex:none}
.sval{font-size:14px;line-height:1.5}`;
}

/** Selling points and objection handlers — claim, then quiet evidence. */
export function fieldPointCss(): string {
  return `.points{display:flex;flex-direction:column;gap:14px;margin-top:14px}
.point .claim{font-size:14.5px;font-weight:700;line-height:1.4}
.point .ev{font-size:12px;color:var(--muted);margin-top:4px;line-height:1.5}`;
}

/** Winner cards — the cover frame carries the card; metrics sit under it. */
export function fieldWinnerCss(): string {
  return `.wgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:14px}
.wc{display:block}
.wthumb{display:block;position:relative;aspect-ratio:4/5;border-radius:${FIELD_RADIUS};overflow:hidden;background:var(--surface-alt)}
.wthumb img{width:100%;height:100%;object-fit:cover;display:block}
.wthumb .play{position:absolute;left:6px;bottom:6px;background:rgba(20,22,26,.86);color:#fff;font-size:9px;font-weight:700;letter-spacing:.06em;padding:3px 6px;border-radius:3px}
.wh{font-weight:700;font-size:11px;margin-top:6px;color:var(--ink)}
.wg{font-size:13px;font-weight:700;color:var(--clay);margin-top:1px}
.wv{font-size:10.5px;color:var(--muted);margin-top:1px}
.ww{font-size:12px;line-height:1.5;color:var(--slate);margin-top:5px}`;
}

/** Bands: the compliance warning and the data-basis note. */
export function fieldBandCss(): string {
  return `.band{margin:28px 26px 0;padding:16px;border-radius:${FIELD_RADIUS};background:var(--surface-alt)}
.band .bh{font-size:10px;letter-spacing:.16em;text-transform:uppercase;font-weight:700;color:var(--ink)}
.band .rows{display:flex;flex-direction:column;gap:8px;margin-top:10px;font-size:13.5px;line-height:1.5}
.band.alert{background:var(--red-tint)}
.band.alert .bh{color:var(--red)}
.band.note{background:var(--surface-alt);font-size:12px;line-height:1.55;color:var(--slate)}`;
}

/** Footer. A hairline and a quiet line of provenance. */
export function fieldFootCss(): string {
  return `.foot{margin:30px 26px 0;padding:16px 0 40px;border-top:${FIELD_HAIRLINE};font-size:10.5px;color:var(--muted);line-height:1.5;display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}`;
}

/** The Skin C component sheet. */
export function fieldComponentCss(): string {
  return [
    fieldBaseCss(),
    fieldCoverCss(),
    fieldSectionCss(),
    fieldShotCss(),
    fieldSetupCss(),
    fieldPointCss(),
    fieldWinnerCss(),
    fieldBandCss(),
    fieldFootCss(),
  ].join("\n\n");
}

// --------------------------------------------------------------------------- //
// Deck anatomy — fixed 1280×720 slides for a PDF, on Skin B tokens and moves.
//
// The reports above are one continuous page. A deck is a fixed page per message:
// one action title, one exhibit, a source line, printed by Chromium at exactly
// the CSS page size. This block is ADDITIVE and lives in its own function so the
// byte-compared `componentCss("B")` sheet the templates paste does not change.
// Every rule references var(--…) and the constants above; px units only, because
// print layout must not depend on a viewport.
// --------------------------------------------------------------------------- //

/** Slide canvas, in CSS px. 16:9. Chromium prints one page per .slide. */
export const DECK_W = 1280;
export const DECK_H = 720;

/**
 * The deck sheet for a skin. Like componentCss(), the anatomy is selected BY
 * NAME from the skin the renderer already holds: D is the panel deck, anything
 * else gets the Skin B slide sheet.
 */
export function deckCss(skin: { name: string }): string {
  return skin.name === "D" ? panelDeckCss() : brutalDeckCss();
}

/** The Skin B deck sheet. Emit AFTER brutalComponentCss(); it only adds selectors. */
export function brutalDeckCss(): string {
  return `@page{size:${DECK_W}px ${DECK_H}px;margin:0}
html,body{margin:0;padding:0;background:var(--paper)}
*{print-color-adjust:exact;-webkit-print-color-adjust:exact}
.deck{display:block}
.slide{position:relative;width:${DECK_W}px;height:${DECK_H}px;overflow:hidden;background:var(--paper);color:var(--ink);padding:52px 64px 84px;display:flex;flex-direction:column;font-family:var(--font-body)}
.slide + .slide{break-before:page;page-break-before:always}
.slide-head{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;margin:0 0 24px}
.slide-head .kicker{font-size:11px;text-transform:uppercase;letter-spacing:.16em;font-weight:800;color:var(--muted);margin-bottom:8px}
.slide h1.action{font-family:var(--font-heading);font-weight:900;font-size:36px;line-height:1.12;letter-spacing:-.02em;margin:0;max-width:26ch;text-wrap:balance}
.slide-head .tags{display:flex;gap:6px;flex:none;padding-top:30px}
.exhibit{flex:1;min-height:0;position:relative;z-index:1}
.slide-foot{position:absolute;left:64px;right:64px;bottom:26px;display:flex;justify-content:space-between;align-items:center;gap:16px;font-size:11px;color:var(--muted);border-top:${BORDER_CARD};padding-top:10px;z-index:2}
.slide-foot b{color:var(--ink)}
.slide-foot .pg{font-variant-numeric:tabular-nums;font-weight:800;color:var(--ink)}
.num,.tnum{font-variant-numeric:tabular-nums}
.cover{background:var(--clay);color:#fff;justify-content:flex-end;padding:64px}
.cover .brand-word{color:#fff;font-size:30px}
.cover .eyebrow{font-size:13px;text-transform:uppercase;letter-spacing:.2em;font-weight:800;opacity:.85;margin-top:auto}
.cover h1{font-family:var(--font-heading);font-weight:900;font-size:72px;line-height:1;letter-spacing:-.03em;margin:14px 0 22px;max-width:14ch}
.cover .window{font-size:20px;line-height:1.4;max-width:60ch}
.cover .window b{color:#fff;font-weight:900}
.cover .stamp{position:absolute;right:64px;bottom:64px;font-size:12px;text-transform:uppercase;letter-spacing:.14em;font-weight:800;opacity:.85;text-align:right}
.cover .plate{position:absolute;left:64px;top:64px;border:${BORDER_HERO};border-color:#fff;padding:10px 16px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;font-weight:900}
.scr{display:grid;grid-template-columns:1.35fr 1fr;gap:28px;height:100%}
.scr .col{display:flex;flex-direction:column;gap:14px}
.scr .pt{border:${BORDER_CARD};background:var(--card);box-shadow:${SHADOW_TILE};padding:16px 18px}
.scr .pt .lb{font-size:10px;text-transform:uppercase;letter-spacing:.12em;font-weight:900;color:var(--muted)}
.scr .pt .tx{font-size:16px;line-height:1.45;margin-top:6px}
.scr .pt .tx b{font-weight:900}
.scr .ask{background:var(--ink);color:#fff;border:${BORDER_CARD};box-shadow:${SHADOW_H2};padding:18px 20px;flex:1}
.scr .ask .lb{font-size:10px;text-transform:uppercase;letter-spacing:.12em;font-weight:900;color:#fff;opacity:.8}
.scr .ask .tx{font-family:var(--font-heading);font-weight:900;font-size:24px;line-height:1.2;margin-top:10px;color:#fff}
.scr .ask .why{font-size:13px;margin-top:12px;opacity:.9;line-height:1.45}
.grid6{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
.grid6 .kpi .val{font-size:34px}
.grid6 .kpi .lbl{font-size:11px}
.strip{display:flex;gap:16px;margin-top:18px}
.strip .s{flex:1;border:${BORDER_CHIP};background:var(--card);padding:10px 14px;font-size:13px;display:flex;justify-content:space-between;align-items:baseline;gap:10px}
.strip .s b{font-family:var(--font-heading);font-weight:900;font-size:18px}
.trend{display:grid;grid-template-columns:1fr 1fr;gap:28px;height:100%}
.trend .panel{border:${BORDER_CARD};background:var(--card);box-shadow:${SHADOW_TILE};padding:18px 20px 14px;display:flex;flex-direction:column}
.trend .ttl{font-size:11px;text-transform:uppercase;letter-spacing:.12em;font-weight:900;color:var(--muted)}
.trend .big{font-family:var(--font-heading);font-weight:900;font-size:30px;margin-top:4px;line-height:1.1}
.bars{display:grid;grid-template-columns:repeat(4,1fr);gap:18px;align-items:end;flex:1;margin-top:14px;min-height:0}
.barcol{display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;gap:6px}
.barcol .v{font-size:13px;font-weight:900;font-variant-numeric:tabular-nums}
.barcol .bar{width:100%;background:var(--clay);border:${BORDER_CARD};box-shadow:${SHADOW_TILE};min-height:4px}
.barcol .bar.prior{background:var(--clay-tint)}
.barcol .lb{font-size:11px;color:var(--muted);font-weight:700;text-align:center;line-height:1.25}
.funnel{display:grid;grid-template-columns:repeat(4,1fr);gap:18px;align-items:stretch}
.stage{border:${BORDER_CARD};background:var(--card);box-shadow:${SHADOW_TILE};padding:16px 18px;position:relative}
.stage .nm{font-size:10.5px;text-transform:uppercase;letter-spacing:.1em;font-weight:900;color:var(--muted)}
.stage .ct{font-family:var(--font-heading);font-weight:900;font-size:40px;line-height:1.05;margin-top:6px}
.stage .pv{font-size:12px;color:var(--muted);margin-top:4px}
.stage .cv{font-size:13px;font-weight:800;margin-top:10px;border-top:${BORDER_CHIP};padding-top:8px}
.stage.leak{background:var(--clay-tint)}
.timing{display:flex;gap:14px;margin-top:22px}
.timing .t{flex:1;border:${BORDER_CHIP};background:var(--card);padding:10px 14px;font-size:12.5px;display:flex;justify-content:space-between}
.timing .t b{font-family:var(--font-heading);font-weight:900;font-size:16px}
.split{display:grid;grid-template-columns:1fr 1.5fr;gap:28px;align-items:start}
.share{border:${BORDER_CARD};background:var(--card);box-shadow:${SHADOW_TILE};padding:18px 20px}
.share .ttl{font-size:11px;text-transform:uppercase;letter-spacing:.12em;font-weight:900;color:var(--muted)}
.sharebar{display:flex;height:34px;border:${BORDER_CARD};margin-top:12px;overflow:hidden}
.sharebar span{display:block;height:100%}
.sharebar .a{background:var(--clay)}.sharebar .b{background:var(--clay-tint)}.sharebar .c{background:var(--card)}
.share .leg{display:flex;flex-direction:column;gap:8px;margin-top:14px;font-size:13px}
.share .leg .r{display:flex;justify-content:space-between;align-items:baseline;border-bottom:${BORDER_CHIP};padding-bottom:6px}
.share .leg b{font-family:var(--font-heading);font-weight:900;font-size:20px}
.share .sw{display:inline-block;width:12px;height:12px;border:${BORDER_CHIP};margin-right:8px;vertical-align:-1px}
.deck-table{margin:0}
.deck-table th,.deck-table td{padding:8px 12px;font-size:13px}
.deck-table td.h{font-weight:800;white-space:nowrap;max-width:200px;overflow:hidden;text-overflow:ellipsis}
.deck-table td.t{max-width:380px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--slate)}
.obs{margin:0}
.obs td,.obs th{padding:7px 12px}
.obs td.cause{color:var(--slate)}
.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:20px}
.cards.two{grid-template-columns:repeat(2,1fr)}
.card-move{border:${BORDER_CARD};background:var(--card);box-shadow:${SHADOW_TILE};padding:18px 20px;display:flex;flex-direction:column;gap:10px;min-height:0}
.card-move .n{font-family:var(--font-heading);font-weight:900;font-size:13px;background:var(--ink);color:#fff;width:28px;height:28px;display:inline-flex;align-items:center;justify-content:center}
.card-move .ttl{font-family:var(--font-heading);font-weight:900;font-size:20px;line-height:1.2}
.card-move .trg{font-size:12px;color:var(--clay-deep);font-weight:800}
.card-move .tx{font-size:14px;line-height:1.45;color:var(--slate)}
.card-move .own{margin-top:auto;font-size:11px;text-transform:uppercase;letter-spacing:.1em;font-weight:900;color:var(--muted);border-top:${BORDER_CHIP};padding-top:8px}
.card-move.flag{background:var(--clay-tint)}
.quiet{border:${BORDER_CARD};background:var(--card);box-shadow:${SHADOW_TILE};padding:28px 32px;max-width:760px}
.quiet .ttl{font-family:var(--font-heading);font-weight:900;font-size:26px;line-height:1.2}
.quiet .tx{font-size:15px;line-height:1.5;color:var(--slate);margin-top:12px}
.quiet ul{margin:14px 0 0;padding-left:20px;font-size:14px;line-height:1.6}
.paid{display:grid;grid-template-columns:1fr 1fr;gap:28px;height:100%}
.paid .kpis{grid-template-columns:repeat(3,1fr);margin:0}
.method{display:grid;grid-template-columns:1fr 1fr;gap:28px}
.method .box{border:${BORDER_CARD};background:var(--card);box-shadow:${SHADOW_TILE};padding:16px 18px}
.method .ttl{font-size:10.5px;text-transform:uppercase;letter-spacing:.12em;font-weight:900;color:var(--muted);margin-bottom:8px}
.method dl{margin:0;display:grid;grid-template-columns:auto 1fr;gap:5px 14px;font-size:12.5px;line-height:1.4}
.method dt{font-weight:900;white-space:nowrap}
.method dd{margin:0;color:var(--slate)}
.method ul{margin:0;padding-left:18px;font-size:12.5px;line-height:1.5;color:var(--slate)}`;
}

// --------------------------------------------------------------------------- //
// Skin D — "panel deck" anatomy
//
// A light gray canvas carrying near-black rounded panels. No borders, no
// shadows, no rules on the canvas: hairlines live INSIDE panels. One grotesk,
// light weight for display numbers, regular for body. Light-on-dark type
// inside a panel, dark-on-light on the canvas. The accent appears on exactly
// one page of a deck and is house-locked (see house-skin/index.ts).
//
// Tokens are inverted on purpose for this skin: --card is the dark panel and
// --paper is the light canvas, so "text on a card" is --paper here.
// --------------------------------------------------------------------------- //

/** Panel corner radius. The one softening in the skin; never a pill on a panel. */
export const PANEL_RADIUS = "20px";
/** Hairline INSIDE a panel. Never drawn on the canvas. */
export const PANEL_HAIRLINE = "1px solid var(--line)";

/** Reset, canvas, base type. */
export function panelBaseCss(): string {
  return `*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);line-height:1.45;font-family:var(--font-body);font-weight:400;-webkit-font-smoothing:antialiased}
h1,h2,h3{font-family:var(--font-heading);font-weight:400;letter-spacing:-.02em;margin:0}
b,strong{font-weight:500}
.num,.tnum{font-variant-numeric:tabular-nums}
.muted{color:var(--muted)}
.display{font-weight:300;letter-spacing:-.04em;line-height:.95}
.display-xl{font-size:160px}.display-l{font-size:120px}.display-m{font-size:72px}.display-s{font-size:44px}
.label{font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
.body-l{font-size:20px;line-height:1.35}.body{font-size:15px;line-height:1.45}.small{font-size:12px;line-height:1.4}`;
}

/** The three surfaces: dark panel, light panel, accent panel. */
export function panelSurfaceCss(): string {
  return `.panel{background:var(--card);color:var(--paper);border-radius:${PANEL_RADIUS};padding:36px 40px;border:0;box-shadow:none}
.panel-light{background:var(--surface-alt);color:var(--ink);border-radius:${PANEL_RADIUS};padding:36px 40px}
.panel-accent{background:var(--clay);color:#FFFFFF;border-radius:${PANEL_RADIUS};padding:36px 40px}
.panel .muted,.panel .label{color:var(--slate)}
.panel-accent .muted,.panel-accent .label{color:var(--clay-tint)}`;
}

/** The breadcrumb pill: "Biweekly | Performance". */
export function panelCrumbCss(): string {
  return `.crumb{display:inline-flex;align-items:center;gap:10px;border:1px solid var(--ink);border-radius:999px;padding:6px 14px;font-size:12px;letter-spacing:.02em;color:var(--ink);white-space:nowrap}
.crumb .sep{opacity:.45}
.panel .crumb,.panel-accent .crumb{border-color:var(--slate);color:var(--paper)}`;
}

/** Hairline rows: dividers, highlights, guidance, peer tables. */
export function panelRowsCss(): string {
  return `.rows{display:flex;flex-direction:column}
.row{display:grid;grid-template-columns:28px 1fr auto;gap:16px;align-items:baseline;padding:14px 0;border-top:${PANEL_HAIRLINE}}
.row:first-child{border-top:0}
.row .arw{font-size:18px;line-height:1;color:var(--slate)}
.row .val{font-variant-numeric:tabular-nums;font-size:20px;white-space:nowrap}`;
}

/** Status pills + the basis tag. Status tones are house-locked. */
export function panelPillCss(): string {
  return `.pill{display:inline-block;border-radius:999px;padding:3px 10px;font-size:11px;letter-spacing:.06em;text-transform:uppercase;font-weight:500;white-space:nowrap}
.pill-good{background:var(--green-tint);color:var(--green)}.pill-warn{background:var(--amber-tint);color:var(--amber)}.pill-bad{background:var(--red-tint);color:var(--red)}
.pill-info{background:var(--blue-tint);color:var(--blue)}.pill-flat{background:var(--gray);color:var(--paper)}
.basis{font-size:9px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);border:1px solid var(--line);border-radius:4px;padding:1px 5px;white-space:nowrap}
.panel .basis{color:var(--slate)}`;
}

/** Dot matrices: placeholders and ratios. */
export function panelDotsCss(): string {
  return `.dots{display:grid;grid-template-columns:repeat(var(--cols,12),10px);gap:6px}
.dots i{width:10px;height:10px;border-radius:50%;background:var(--gray);display:block}
.dots i.on{background:var(--paper)}
.panel-accent .dots i.on{background:#FFFFFF}`;
}

/** The Skin D component sheet. */
export function panelComponentCss(): string {
  return [panelBaseCss(), panelSurfaceCss(), panelCrumbCss(), panelRowsCss(), panelPillCss(), panelDotsCss()].join("\n\n");
}

/** The Skin D deck sheet: fixed 1280×720 pages in the panel idiom. px only. */
export function panelDeckCss(): string {
  return `@page{size:${DECK_W}px ${DECK_H}px;margin:0}
html,body{margin:0;padding:0;background:var(--paper)}
*{print-color-adjust:exact;-webkit-print-color-adjust:exact}
.deck{display:block}
.slide{position:relative;width:${DECK_W}px;height:${DECK_H}px;overflow:hidden;background:var(--paper);color:var(--ink);padding:40px 48px 44px;display:grid;grid-template-rows:auto auto 1fr;gap:18px;font-family:var(--font-body)}
.slide + .slide{break-before:page;page-break-before:always}
.slide-top{display:flex;justify-content:space-between;align-items:center;gap:16px}
.slide-top .tags{display:flex;gap:6px}
.slide h1.action{font-size:30px;font-weight:400;line-height:1.2;max-width:36ch;text-wrap:balance;letter-spacing:-.02em}
.exhibit{min-height:0;display:grid;gap:16px;grid-template-rows:minmax(0,1fr)}
.exhibit.cols-2{grid-template-columns:1fr 1fr}.exhibit.cols-3{grid-template-columns:repeat(3,1fr)}.exhibit.cols-1-2{grid-template-columns:1fr 2fr}.exhibit.cols-2-1{grid-template-columns:2fr 1fr}
.exhibit>.panel,.exhibit>.panel-light,.exhibit>.panel-accent{min-height:0;overflow:hidden}
.slide-foot{position:absolute;left:48px;right:48px;bottom:16px;display:flex;justify-content:space-between;gap:16px;font-size:10px;color:var(--muted)}
.slide-foot .pg{font-variant-numeric:tabular-nums}
.slide.full{padding:0;display:block}
.slide.full>.panel,.slide.full>.panel-accent{border-radius:0;width:${DECK_W}px;height:${DECK_H}px;padding:48px;position:relative}
.slide.full .slide-foot{color:var(--slate)}
.cover .brand{font-size:112px;font-weight:300;letter-spacing:-.04em;line-height:.95;margin-top:120px;max-width:11ch;text-wrap:balance;color:#fff}
.cover .sub{font-size:40px;font-weight:300;color:var(--paper);margin-top:8px}
.cover .win{font-size:18px;color:var(--slate);margin-top:28px;line-height:1.5}
.cover .win b{color:var(--paper);font-weight:500}
.cover .logo-chip{position:absolute;right:48px;top:48px;border-radius:12px;padding:12px 16px}
.cover .logo-chip.ink-dark{background:var(--surface-alt)}
.cover .logo-chip.ink-light{padding:12px 0}
.cover .logo-chip img{height:36px;width:auto;display:block}
.cover .drows{position:absolute;left:48px;right:48px;bottom:40px}
.divider .no{font-size:120px;font-weight:300;letter-spacing:-.04em;line-height:.9;color:var(--paper)}
.divider .sec{font-size:120px;font-weight:300;letter-spacing:-.04em;line-height:.9;color:#fff;margin-top:12px;max-width:10ch}
.divider .drows{position:absolute;left:48px;right:48px;bottom:48px}
.drows .row{grid-template-columns:1fr auto;padding:16px 0;font-size:13px;color:var(--paper);align-items:center}
.drows .row:first-child{border-top:${PANEL_HAIRLINE}}
.drows .logo{height:22px;width:auto;display:block;border-radius:8px;box-sizing:content-box}
.drows .logo.ink-dark{background:var(--surface-alt);padding:6px 10px}
.drows .logo.ink-light{padding:6px 0}
.drows .year{font-family:var(--font-mono);font-size:22px;color:#fff;letter-spacing:.04em}
.prog{display:flex;gap:8px;align-items:center}
.prog i{width:10px;height:10px;border-radius:50%;border:1px solid var(--slate);display:block}
.prog i.on{background:var(--paper);border-color:var(--paper)}
.kgrid{display:grid;grid-template-columns:1.6fr 1fr 1fr 1fr;grid-template-rows:1fr 1fr;gap:14px;min-height:0}
.ktile{background:var(--card);color:var(--paper);border-radius:${PANEL_RADIUS};padding:24px 28px;display:flex;flex-direction:column;justify-content:space-between;min-height:0;overflow:hidden}
.ktile.hero{grid-row:1/3}
.ktile .lbl{font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:var(--slate)}
.ktile .n{font-size:56px;font-weight:300;letter-spacing:-.04em;line-height:1;margin-top:10px;font-variant-numeric:tabular-nums}
.ktile.hero .n{font-size:104px;letter-spacing:-.05em}
.ktile .d{display:flex;gap:10px;align-items:center;font-size:13px;color:var(--slate);margin-top:8px;flex-wrap:wrap}
.ktile .note{font-size:11px;color:var(--muted);margin-top:4px}
.chart{display:flex;flex-direction:column;min-height:0}
.chart .ttl{font-size:22px;font-weight:400}
.chart .sum{font-size:14px;color:var(--slate);margin-top:4px}
.bars{display:grid;grid-template-columns:repeat(4,1fr);gap:22px;align-items:end;flex:1;min-height:0;position:relative;margin-top:16px;padding-top:26px}
.barcol{display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:8px;height:100%;min-height:0}
.bar{width:100%;border-radius:8px 8px 0 0;min-height:6px;background:var(--paper)}
.bar.prior{background:transparent;border:1.5px solid var(--gray);border-bottom:0}
.barcol .v{font-size:20px;font-weight:300;font-variant-numeric:tabular-nums}
.barcol .lb{font-size:11px;color:var(--slate);text-align:center;line-height:1.3;border-top:${PANEL_HAIRLINE};width:100%;padding-top:8px}
.bars svg.conn{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;color:var(--blue);overflow:visible}
.conn .l{stroke:currentColor;stroke-width:1.5;stroke-dasharray:3 5;fill:none}
.conn text{fill:currentColor;font-family:var(--font-body);font-size:14px}
.hl .row{grid-template-columns:32px 1fr auto;padding:15px 0;align-items:center}
.hl .arw{font-size:24px}
.hl .tx{font-size:20px;line-height:1.3}
.hl .val{font-size:26px;font-weight:300}
.vcards{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;min-height:0}
.vcard{background:var(--card);color:var(--paper);border-radius:${PANEL_RADIUS};padding:0;overflow:hidden;display:grid;grid-template-rows:minmax(0,1fr) auto;min-height:0}
.vcard .frame{background:var(--gray);overflow:hidden;min-height:0;position:relative}
.vcard .frame img{width:100%;height:100%;object-fit:cover;display:block;position:absolute;inset:0}
.vcard .frame .dots{position:absolute;left:24px;top:24px}
.vcard .rank{position:absolute;left:14px;top:14px;background:var(--card);color:var(--paper);border-radius:999px;width:32px;height:32px;display:flex;align-items:center;justify-content:center;font-size:13px}
.vcard .meta{padding:16px 20px;display:flex;flex-direction:column;gap:3px}
.vcard .h{font-size:14px;font-weight:500}
a.vcard{text-decoration:none;color:var(--paper)}
.pv .lk{display:block;min-width:0;color:inherit;text-decoration:none}
.vcard .t{font-size:12px;color:var(--slate);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vcard .g{font-size:34px;font-weight:300;margin-top:4px;font-variant-numeric:tabular-nums}
.vcard .s{font-size:12px;color:var(--slate)}
.hero-accent .bracket{font-size:50px;font-weight:300;letter-spacing:-.03em;line-height:1.05;max-width:18ch}
.hero-accent .bracket:before{content:"[ ";color:var(--clay-tint)}
.hero-accent .bracket:after{content:" ]";color:var(--clay-tint)}
.hero-accent .lede{font-size:17px;color:var(--clay-tint);margin-top:12px;max-width:64ch}
.hero-accent .guide{margin-top:22px}
.hero-accent .row{grid-template-columns:32px 1fr;border-top-color:var(--clay-deep);padding:13px 0;align-items:start}
.hero-accent .row .arw{color:var(--clay-tint)}
.hero-accent .row .mt{font-size:21px;line-height:1.2}
.hero-accent .row .tx{font-size:13.5px;line-height:1.4;color:var(--clay-tint);margin-top:4px;max-width:110ch}
.hero-accent .row .own{font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:var(--clay-tint);margin-top:6px}
.peers .row{grid-template-columns:1.5fr 100px 80px 90px 90px;font-size:13px;padding:6px 0;align-items:center}
.peers .row.head{font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:var(--slate);border-top:0;padding-bottom:6px}
.peers .row.me{color:var(--paper);font-weight:500;background:var(--blue-tint);border-radius:8px;padding-left:10px;padding-right:10px;margin:0 -10px}
.peers .row.lead{color:var(--slate)}
.peers .row .nm{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.peers .row .num{text-align:right;font-variant-numeric:tabular-nums}
.peers .grp{font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:var(--slate);padding:10px 0 2px;border-top:${PANEL_HAIRLINE}}
.pv .row{grid-template-columns:28px 1fr auto;padding:11px 0;align-items:start}
.pv .h{font-size:13px;font-weight:500}
.pv .t{font-size:11px;color:var(--slate);line-height:1.3;margin-top:2px;max-height:2.6em;overflow:hidden}
.pv .val{font-size:20px;font-weight:300}
.pv .sv{font-size:11px;color:var(--slate);text-align:right}
.pace{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;min-height:0}
.lever{background:var(--card);color:var(--paper);border-radius:${PANEL_RADIUS};padding:24px 26px;display:flex;flex-direction:column;gap:8px;min-height:0;overflow:hidden}
.lever .lbl{font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:var(--slate)}
.lever .n{font-size:56px;font-weight:300;letter-spacing:-.04em;line-height:1;font-variant-numeric:tabular-nums;margin-top:6px}
.lever .pct{font-size:20px;margin-top:4px}
.lever .rank{font-size:12px;color:var(--slate)}
.lever .gap{font-size:15px;line-height:1.35;margin-top:14px;padding:12px 14px;background:var(--blue-tint);border-radius:10px}
.lever .med{font-size:12px;color:var(--slate);border-top:${PANEL_HAIRLINE};padding-top:8px;margin-top:auto;line-height:1.4}
.guide{display:grid;grid-template-columns:1fr 1.4fr;gap:16px;min-height:0}
.guide .row{grid-template-columns:32px 1fr;padding:20px 0;align-items:start}
.guide .big{font-size:30px;font-weight:300;line-height:1.15}
.guide .tx{font-size:16px;line-height:1.45;color:var(--slate)}
.guide .fill{display:inline-block;font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--amber);border:1px solid var(--amber);border-radius:999px;padding:2px 8px;margin-top:8px}
.guide .src{font-size:12px;color:var(--slate);margin-top:auto;padding-top:12px;border-top:${PANEL_HAIRLINE}}
.method{display:grid;grid-template-columns:repeat(3,1fr);gap:24px}
.method .ttl{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin-bottom:10px}
.method dl{margin:0;font-size:11.5px;line-height:1.45}
.method dt{font-weight:500}
.method dd{margin:0 0 8px;color:var(--muted)}
.method ul{margin:0;padding-left:16px;font-size:11.5px;line-height:1.5;color:var(--muted)}
.quiet{display:flex;flex-direction:column;justify-content:center;gap:10px}
.quiet .ttl{font-size:30px;font-weight:300;line-height:1.15}
.quiet .tx{font-size:15px;line-height:1.5;color:var(--slate);max-width:60ch}`;
}
