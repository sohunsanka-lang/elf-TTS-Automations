/**
 * deck/editorial: the third deck theme, an upscale beauty-editorial look.
 *
 * Layout language (v2, 2026-11-19, rebuilt from a brand design team's adjusted deck): a warm
 * stone ground, small tracked eyebrows set in the brand colour, a modest serif headline in
 * sentence case, the date range set right on the eyebrow line, hairline grey rules instead of
 * boxes, white cards with a thin brand-colour top bar, serif numerals, sans labels. The brand
 * colour fills blocks and bars and also sets the small tracked labels (eyebrows, card tags,
 * section labels), which are large-spaced caps, not body text.
 *
 * An optional photo cover (`.cover` holding `.cv-photo`): full-bleed image, a brand-colour
 * monogram disc, the title centred in white, "Confidential" in the footer.
 *
 * Like brandbook it is a LAYER over the deck anatomy: one class (`.ed` on the deck) plus the
 * overrides below. The brand colour arrives as `--ed-accent` (the raw brand accent, before the
 * house contrast guard darkens it for white text). Labels use the body face (`--font-body`), never
 * the mono stack. Nothing here names a client.
 */

import tokens from "../house-skin/tokens.json" with { type: "json" };

const ED = (tokens as unknown as { deckThemes: { editorial: Record<"ground" | "ink" | "soft" | "hair" | "up" | "down", string> } }).deckThemes.editorial;
const GROUND = ED.ground;
const INK = ED.ink;
const SOFT = ED.soft;
const HAIR = ED.hair;
const UP = ED.up;
const DOWN = ED.down;

/** Track (letter-spacing) of the small caps labels. */
const LBL = "font-family:var(--font-body);font-weight:700;text-transform:uppercase";

/** Pyramid bands, top (darkest) to bottom: the accent's hue at rising lightness. White type on the dark bands. */
function pyramidRamp(accent: string): string[] {
  const hue = hueOf(accent);
  const stops: Array<[number, number]> = [[51, 47], [59, 59], [68, 68], [82, 76], [89, 85]];
  return stops.map(([s, l]) => `hsl(${hue} ${s}% ${l}%)`);
}

function hueOf(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 8;
  const n = parseInt(m[1]!, 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return Math.round((h * 60 + 360) % 360);
}

export function editorialCss(accent: string): string {
  const S = ".deck.ed .slide";
  const ramp = pyramidRamp(accent);
  return `
/* theme: editorial */
.deck.ed{--ed-accent:${accent};--ed-tint:color-mix(in srgb, ${accent} 22%, #FFFFFF)}
${S}{border:0;background:${GROUND};color:${INK};padding:36px 48px 0;font-family:var(--font-body);--ink:${INK};--muted:${SOFT};--line:${HAIR};--green:${UP};--clay-deep:${DOWN}}
${S} .sl-head{align-items:flex-start;margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid ${HAIR}}
${S} .sl-eyebrow{display:block;${LBL};font-size:10.7px;letter-spacing:.3em;color:var(--ed-accent);border:0;padding:0;background:none}
${S} h2.sl-title{margin:14px 0 0;font-family:var(--font-heading);font-size:29px;line-height:1.15;font-weight:400;letter-spacing:-.005em;text-transform:none;color:${INK};max-width:820px}
${S} h2.sl-title.long{font-size:25px}
${S} .sl-sub{font-family:var(--font-body);font-size:12px;line-height:1.5;letter-spacing:.2em;text-transform:uppercase;color:${SOFT};max-width:420px;text-align:right;padding-top:1px}
${S} .sl-sub.long{font-size:9.5px;letter-spacing:.15em}
${S} .sl-body{gap:12px}
${S} .sl-foot{border-top:1px solid ${HAIR};height:44px;font-family:var(--font-body);font-size:8.7px;letter-spacing:.17em;text-transform:uppercase;color:${SOFT}}
${S} .sl-foot b{color:${SOFT};font-family:var(--font-body);font-weight:400;letter-spacing:.17em}
${S} .sl-foot .src{color:${SOFT}}
${S} .legend{font-size:10px;font-style:italic;color:${SOFT}}

/* KPI tiles: open, sans labels, serif numerals, green/red deltas */
${S} .kpis{gap:0 28px}
${S} .kpis + .kpis{border-top:1px solid ${HAIR};margin-top:8px;padding-top:8px}
${S} .kpi{background:transparent;border:0;border-radius:0;box-shadow:none;padding:12px 6px 16px}
${S} .kpi .lbl{${LBL};color:${SOFT};font-size:12px;letter-spacing:.15em}
${S} .kpi .val{font-family:var(--font-heading);font-weight:600;font-size:43px;letter-spacing:-.01em;color:${INK};margin-top:10px}
${S} .kpi .d{font-size:14.7px;font-weight:700}
${S} .kpi .d .delta-label,${S} .kpi .d span:not([class]){color:${SOFT};font-weight:400;font-size:13px}
${S} .kpi .note{font-size:10px;font-style:italic;color:${SOFT}}
${S} .delta.pos,${S} .delta-pos{color:${UP}}
${S} .delta.neg,${S} .delta-neg{color:${DOWN}}
${S} .panel,${S} .card{background:transparent;border:0;box-shadow:none;border-radius:0}
${S} .card.summary{font-family:var(--font-body);font-size:14px;line-height:1.5;font-weight:400;color:${INK};background:transparent;padding:0}

/* cards: white, hairline, thin brand-colour top bar */
${S} .sl-card,${S} .tc,${S} .sp-card{background:#FFFFFF;border:1px solid ${HAIR};border-top:3px solid var(--ed-accent);border-radius:0;box-shadow:none}
${S} .sl-card{padding:10px 14px;gap:4px}
${S} .sl-card .who{font-family:var(--font-heading);font-size:16px;font-weight:600;color:${INK};text-transform:none}
${S} .sl-card .figs{${LBL};font-size:10px;letter-spacing:.15em;color:${SOFT}}
${S} .sl-card .hook{font-family:var(--font-heading);font-size:16px;line-height:1.3;font-weight:600;color:${INK}}
${S} .sl-grid3{gap:18px}
${S} .sl-card a{${LBL};font-size:10.5px;letter-spacing:.15em;color:var(--ed-accent);border-bottom:1px solid var(--ed-accent)}
${S} .sl-h3{display:block;align-self:flex-start;background:none;${LBL};color:var(--ed-accent);padding:0;border-radius:0;font-size:10.7px;letter-spacing:.3em;margin:0 0 12px}
${S} .sl-list{gap:8px;font-size:13px;line-height:1.4;color:${INK}}
${S} .sl-list li{padding-left:18px}
${S} .sl-list li::before{width:6px;height:6px;border-radius:50%;background:var(--ed-accent);top:.55em}

/* tables: open, hairlines, sans first column, serif figures */
${S} .table-wrap{border:0;box-shadow:none;border-radius:0;background:transparent;outline:0}
${S} table{border:0;box-shadow:none;font-size:14.7px;background:transparent}
${S} thead th{background:transparent;color:${SOFT};border:0;border-bottom:1px solid ${HAIR};${LBL};font-size:9.3px;letter-spacing:.12em;padding:9px 4px}
${S} tbody td{background:transparent;border:0;border-bottom:1px solid ${HAIR};padding:8px 4px;color:${INK};font-weight:400;line-height:1.3;font-family:var(--font-heading)}
${S} tbody td:first-child{font-family:var(--font-body);font-size:13.3px;font-weight:700}
${S} tbody td.num{font-variant-numeric:lining-nums tabular-nums}
${S} .sl-body > .sl-list:only-child{gap:0;font-family:var(--font-heading);font-size:18px;line-height:1.3;max-width:1060px}
${S} .sl-body > .sl-list:only-child li{padding:11px 0 11px 26px;border-bottom:1px solid ${HAIR}}
${S} .sl-body > .sl-list:only-child li::before{width:8px;height:8px;top:1.05em}

/* bars: square brand-colour fills on no track */
${S} .cbars{display:flex;flex-direction:column;gap:16px}
${S} .cbar-row{grid-template-columns:200px 1fr auto;gap:18px;margin:0}
${S} .cbar-track{height:22px;border:0;border-radius:0;background:transparent}
${S} .cbar-fill{border-radius:0;background:var(--ed-accent) !important}
${S} .cbar-label{font-family:var(--font-heading);font-size:14.7px;color:${INK};font-weight:600;text-transform:none}
${S} .cbar-val{font-family:var(--font-body);font-size:13.3px;color:${SOFT}}
${S} .svgwrap,${S} .legend-row{--clay:var(--ed-accent);--red:${INK};--line:${HAIR}}
${S} .panel{background:transparent;padding:0}
${S} .legend-row{color:${SOFT};font-size:10px}
${S} .legend-row .sw{border:0;border-radius:50%}

/* video-led slides: flat dark frames, serif handles, sans figures */
${S} .vc-phone{border:0;border-radius:0;background:${INK}}
${S} .vc-phone.lg{border:0;border-radius:0}
${S} .vc-handle{font-family:var(--font-heading);font-weight:600;font-size:17px;color:${INK}}
${S} .vc-title{${LBL};font-size:9.3px;letter-spacing:.06em;color:${INK}}
${S} .vc-stat{font-family:var(--font-body);font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:${SOFT}}
${S} .vc-stat b{font-family:var(--font-body);color:${INK};font-weight:700}
${S} .vc-cap{font-size:11px;color:${SOFT}}
${S} .vc-an{border-top:1px solid ${HAIR}}
${S} .vc-hook{font-family:var(--font-heading);font-weight:600;font-size:15px;color:${INK}}
${S} .vc-ov{font-family:var(--font-body);font-size:11.5px;color:${SOFT}}
${S} .vc-pts li{font-family:var(--font-body);font-size:11.5px;color:${INK}}
${S} .vc-pts li::marker{color:var(--ed-accent)}
${S} .vc-tags span{font-family:var(--font-body);font-size:9px;letter-spacing:.1em;border:1px solid ${HAIR};color:${SOFT}}
${S} .sp-chip{background:#FFFFFF;border:1px solid ${HAIR};border-radius:0;align-items:center;text-align:center}
${S} .sp-chip.alt{background:var(--ed-accent);border-color:var(--ed-accent)}
${S} .sp-chip b{font-family:var(--font-heading);font-weight:600;font-size:29px;color:${INK}}
${S} .sp-chip span{font-family:var(--font-body);font-size:9.3px;letter-spacing:.15em;color:${SOFT}}
${S} .sp-chip.alt span{color:${INK}}
${S} .sp-tag{font-family:var(--font-body);font-weight:400;font-size:12px;letter-spacing:.15em;color:${SOFT}}
${S} .sp-title{font-family:var(--font-heading);font-style:italic;font-weight:400;font-size:27px;line-height:1.15;color:${INK}}
${S} .sp-ov{font-size:13.3px;line-height:1.5;color:${SOFT}}
${S} .sp-card{padding:10px 14px}
${S} .sp-card b{font-family:var(--font-heading);font-weight:400;font-size:14.7px;color:${INK}}
${S} .sp-card p{font-size:12.7px;line-height:1.45;color:${SOFT}}
${S} .sp-brief{background:#FFFFFF;border:1px solid ${HAIR};border-left:4px solid var(--ed-accent);font-family:var(--font-body);font-size:13px;color:${INK}}
${S} .sp-brief span{${LBL};font-size:10px;color:var(--ed-accent);letter-spacing:.2em}
${S} .sp-link{font-family:var(--font-body);font-weight:400;font-size:12px;letter-spacing:.15em;text-transform:uppercase;color:var(--ed-accent);border-bottom:1px solid var(--ed-accent)}

/* daily charts and the product board */
${S} .lc,${S} .pb,${S} .mt{--clay:var(--ed-accent);--ink:${INK};--line:${HAIR};--muted:${SOFT}}
${S} .lc-band{opacity:.28}
${S} .lc-ax,${S} .lc-bandlbl{font-family:var(--font-body)}
${S} .lc-s0,${S} .lc-s1{stroke-width:2.5}
${S} .pb{--pb-img:60px}
${S} .pb .pb-vid .vc-phone.sm{height:64px;border:0;border-radius:0}
${S} .pb-row{border-bottom-color:${HAIR}}
${S} .pb-head{${LBL};font-size:8.7px;letter-spacing:.08em;color:${SOFT};border-bottom:1px solid ${HAIR}}
${S} .pb-rank{font-family:var(--font-heading);font-weight:600;font-size:24px;color:var(--ed-accent)}
${S} .pb-img{background:#FFFFFF}
${S} .pb-name b{font-family:var(--font-heading);font-weight:600;font-size:14px;color:${INK}}
${S} .pb-name span{font-family:var(--font-body);font-size:9.5px;letter-spacing:.04em;text-transform:uppercase;color:${SOFT}}
${S} .pb-cell b{font-family:var(--font-heading);font-weight:600;font-size:17px;color:${INK}}
${S} .pb-cell .delta{font-size:10px}
${S} .pb-cell i{font-family:var(--font-body);font-size:9px;letter-spacing:.06em;text-transform:uppercase;color:${SOFT}}
${S} .pb .spark{background:var(--ed-tint);border:1px solid ${HAIR}}
${S} .mt-c{border-top-color:${HAIR}}
${S} .mt-l{${LBL};font-size:10.5px;letter-spacing:.15em;color:${SOFT}}
${S} .mt-v{font-family:var(--font-heading);font-weight:600;font-size:32px;color:${INK}}
${S} .mt-n{font-family:var(--font-body);font-size:9.5px;letter-spacing:.1em;text-transform:uppercase;color:${SOFT}}
${S} .wt-head{border-top:1px solid ${HAIR};padding-top:8px}
${S} .wt-head b{${LBL};font-size:10px;letter-spacing:.15em;color:${SOFT}}
${S} .wt-head span{font-family:var(--font-body);font-size:9.5px;letter-spacing:.06em;text-transform:uppercase;color:${SOFT}}

/* at a glance, tag cards */
${S} .tc{padding:12px 14px;gap:8px}
${S} .tc-tag{background:none;padding:0;border-radius:0;${LBL};font-size:10.7px;letter-spacing:.3em;color:var(--ed-accent)}
${S} .tc b{font-family:var(--font-heading);font-weight:400;font-size:15.5px;line-height:1.25;color:${INK}}
${S} .tc p{font-size:12px;line-height:1.45;color:${SOFT}}
${S} .gl{grid-template-columns:1fr 1fr;gap:56px}
${S} .gl-fig{font-family:var(--font-heading);font-weight:600;font-size:64px;letter-spacing:-.01em;color:${INK}}
${S} .gl-lbl{font-family:var(--font-body);color:${SOFT};font-size:12px;letter-spacing:.15em}
${S} .gl-lead{font-family:var(--font-heading);font-size:21px;line-height:1.35;color:var(--ed-accent);margin-top:14px;max-width:470px}
${S} .gl-read{font-family:var(--font-body);font-size:14px;line-height:1.5;color:${INK};margin-top:22px}
${S} .gl-right .sl-h3{margin-top:14px}

/* section divider: stone left, brand-colour block right */
${S}.divider{padding-bottom:0}
${S} .dv{margin:-36px -48px 0}
${S} .dv-left{padding:0 48px 0 48px;gap:20px}
${S} .dv-left h1{font-family:var(--font-heading);font-weight:400;font-size:48px;line-height:1.15;color:${INK}}
${S} .dv-src{font-family:var(--font-body);font-size:10px;color:${SOFT};letter-spacing:.15em}
${S} .dv-right{background:var(--ed-accent);align-items:center;padding:0 56px 0 48px}
${S} .dv-right p{font-family:var(--font-heading);font-size:25px;line-height:1.5;color:${INK}}

/* comparison table: the client's row on the brand colour */
${S} .st tr.own td{background:var(--ed-accent);font-weight:700}
${S} .st tr.muted td{color:${SOFT}}

/* pyramid, funnel, actions */
${S} .pyr{gap:6px}
${S} .pyr-band{border:0}
${S} .pyr-band b{font-family:var(--font-heading);font-weight:600;font-size:21px}
${S} .pyr-band span{font-family:var(--font-body);font-size:10px;letter-spacing:.1em;text-transform:uppercase}
${ramp.map((c, i) => `${S} .pyr-band.b${i}{background:${c};color:${i < 3 ? "#FFFFFF" : INK}}`).join("\n")}
${S} .pyr-band.b5,${S} .pyr-band.b6{background:${ramp[4]};color:${INK}}
${S} .sf-step{border-top-color:${HAIR}}
${S} .sf-step + .sf-step{padding-left:52px}
${S} .sf-step + .sf-step::before{font-family:var(--font-heading);font-size:30px;font-weight:600;color:var(--ed-accent);left:6px;top:38px}
${S} .sf-lbl{${LBL};font-size:12px;color:${SOFT};letter-spacing:.15em}
${S} .sf-step b{font-family:var(--font-heading);font-weight:600;font-size:48px;color:${INK}}
${S} .sf-step i{font-family:var(--font-body);font-size:9.5px;letter-spacing:.1em;text-transform:uppercase;color:${SOFT}}
${S} .ar-head{${LBL};font-size:12px;color:${SOFT};letter-spacing:.15em;border-bottom:1px solid ${HAIR}}
${S} .ar-row{border-bottom:1px solid ${HAIR}}
${S} .ar-what b{font-family:var(--font-heading);font-weight:600;font-size:16px;color:${INK}}
${S} .ar-what span{font-size:12.7px;color:${SOFT}}
${S} .ar-own{font-family:var(--font-body);font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:${SOFT}}
${S} .ar-due{${LBL};font-size:12px;letter-spacing:.1em;color:${INK}}

/* cover without a photo: stone ground, a full-height brand-colour block on the right carrying the verdict */
${S}.cover{background:linear-gradient(90deg, ${GROUND} 0 58%, var(--ed-accent) 58% 100%);color:${INK};padding:64px 72px 0}
${S}.cover::before{content:attr(data-mark);position:absolute;left:72px;top:58px;font-family:var(--font-body);font-weight:800;font-size:15px;letter-spacing:.42em;color:${INK}}
${S}.cover .sl-body{display:grid;grid-template-columns:58% 42%;grid-template-rows:auto auto 1fr;column-gap:0;margin:0 -72px 0 0;padding-top:120px}
${S}.cover .sl-eyebrow{grid-column:1;justify-self:start;color:${INK}}
${S}.cover h1{grid-column:1;font-family:var(--font-heading);font-size:84px;line-height:1.02;font-weight:400;letter-spacing:-.02em;text-transform:none;color:${INK};margin:26px 48px 22px 0}
${S}.cover .cv-period{grid-column:1;font-family:var(--font-body);font-size:12px;letter-spacing:.2em;text-transform:uppercase;color:${INK};opacity:1}
${S}.cover .cv-verdict{grid-column:2;grid-row:1 / span 3;align-self:end;margin:0 0 72px 48px;border:0;box-shadow:none;background:transparent;padding:0 64px 0 0;font-family:var(--font-heading);font-size:30px;line-height:1.3;font-weight:400;color:${INK};max-width:none}
${S}.cover .cv-logo{position:absolute;left:72px;top:52px;margin:0;padding:0;border:0;box-shadow:none;background:none}
${S}.cover .cv-logo img{height:22px;filter:brightness(0)}
${S}.cover .sl-foot{border-top:0;color:${INK}}
${S}.cover .sl-foot > span:last-child{visibility:hidden}

/* cover with a photo: full bleed, monogram disc, centred white title, "Confidential" footer */
${S}.cover:has(.cv-photo){background:${INK};padding:0 48px;color:#FFFFFF}
${S}.cover:has(.cv-photo)::before{content:none}
${S}.cover .cv-photo{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;z-index:0}
${S}.cover:has(.cv-photo) .sl-body{position:static;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;margin:0;padding:0 0 30px;gap:0}
${S}.cover:has(.cv-photo) .sl-body > :not(.cv-photo){position:relative;z-index:1}
${S}.cover .cv-mono{width:67px;height:67px;border-radius:50%;background:var(--ed-accent);color:#FFFFFF;display:flex;align-items:center;justify-content:center;font-family:var(--font-body);font-weight:700;font-size:32px;line-height:1;margin-bottom:22px}
${S}.cover:has(.cv-photo) h1{font-family:var(--font-heading);font-weight:400;font-size:53px;line-height:1.1;letter-spacing:0;color:#FFFFFF;margin:0 0 14px;text-shadow:0 1px 14px rgba(0,0,0,.18)}
${S}.cover:has(.cv-photo) .cv-period{font-family:var(--font-body);font-size:14.7px;letter-spacing:.3em;text-transform:uppercase;color:#FFFFFF;line-height:1.5;text-shadow:0 1px 10px rgba(0,0,0,.2)}
${S}.cover:has(.cv-photo) .cv-verdict,${S}.cover:has(.cv-photo) .sl-eyebrow,${S}.cover:has(.cv-photo) .cv-logo{display:none}
${S}.cover:has(.cv-photo) .sl-foot{position:relative;z-index:1;border-top:0;color:#FFFFFF;font-size:9.3px;letter-spacing:.2em}
${S}.cover:has(.cv-photo) .sl-foot > span:first-child{font-size:0}
${S}.cover:has(.cv-photo) .sl-foot > span:first-child::before{content:"Confidential";font-size:9.3px}
${S}.cover:has(.cv-photo) .sl-foot > span:last-child{visibility:visible;font-size:0}
${S}.cover:has(.cv-photo) .sl-foot > span:last-child::before{content:"1";font-size:9.3px}
`;
}
