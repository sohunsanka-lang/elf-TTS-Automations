/**
 * scorecard.ts — offline-safe HTML scorecard (+ markdown twin), lead-magnet layout.
 *
 * Fully self-contained: inline CSS, a system font stack, NO external fonts, NO CDN,
 * NO remote images. Renders identically with the network off. Brand tokens come from
 * the client config; sensible neutral defaults ship here. Status tones (green/amber/
 * red) are reserved and independent of the brand's decorative hue.
 *
 * Layout (v4, ported from the AI-CMO reference implementation):
 *   1. HERO — five-pillar RADAR (N-gon vs the dashed healthy-80 line, static
 *      server-rendered SVG, no JS) + 0-100 index, band badge, trend badge, score
 *      trajectory strip, and an OVERVIEW box: key leaks / key fixes / analysis.
 *      Optional co-brand bar (assets inlined from the client config — offline-safe).
 *   2. KPI strip (windowed MoM deltas in Spec B; structural KPIs in fallback).
 *   3. Frame 2 — pillar mini-bars with weakest-input lines, ⚡ IMMEDIATE FIXES,
 *      and the OPTIMIZATION KEY (headroom-ranked levers; a score counterfactual,
 *      never a GMV forecast — labelled as such).
 *   4. Pillar detail (every scored input), concentration stack.
 *   5. "What's causing what" — per-pillar causal breakout (cause → why → fix).
 *   6. Who carries the program (top creators + up-and-comers).
 *
 * The renderer is generic over the pillar list, so it draws Spec B (5 pillars,
 * level + trend + fixes + causal) and Spec A (structural fallback: fewer pillars,
 * no trend, no fixes/causal — those sections render only when present) from the
 * same model shape.
 */

import { resolveSkin, type HouseSkin } from "./house-skin/index.ts";
import { chassisCss } from "./report-chassis/index.ts";
import type { Metric, Pillar, Tone } from "./scorer.ts";
import { toneOf, trendArrow, trendWord } from "./scorer.ts";

export interface BrandTokens {
  ink: string;
  surface: string; // page background
  hero: string; // hero + frame-2 background (a tint of surface)
  card: string;
  line: string; // hairlines / borders
  primary: string; // headline accents, top-creator bars
  accent: string; // radar polygon, up-and-comer bars, highlight
  accent2: string; // the brand's secondary — must survive the round-trip to skinFor()
  muted: string;
}

/**
 * PRESENTATION CANON. These are no longer literals: the
 * scorecard's palette is projected from lib/house-skin so a client kit recolors
 * the ACCENT ONLY and every neutral stays house. scripts/check-presentation.ts
 * fails the build if a hex creeps back in. See reference/design-system.md.
 */
export function tokensFromSkin(s: HouseSkin): BrandTokens {
  return {
    ink: s.ink,
    surface: s.paper,
    hero: s.surfaceAlt,
    card: s.card,
    line: s.line,
    primary: s.ink,
    accent: s.clay,
    accent2: s.clayDeep,
    muted: s.muted,
  };
}

export const DEFAULT_TOKENS: BrandTokens = tokensFromSkin(resolveSkin(null));

/** Rebuild a full house skin from the (possibly client-overridden) accent, so the
 *  emitted :root is always the canonical block rather than a hand-written one.
 *
 *  BOTH accents must be passed. Projecting to BrandTokens and re-resolving from
 *  `accent` alone silently dropped the client's `accent2`, so the brand's coral
 *  came back as a derived near-black and never appeared in the scorecard — while
 *  every other renderer showed it. */
function skinFor(t: BrandTokens): HouseSkin {
  return resolveSkin({ accent: t.accent, accent2: t.accent2 });
}

export interface CreatorRow {
  handle: string;
  gmv: number;
  videos: number | null;
  fast: boolean;
}

export interface HeadlineKpi {
  label: string;
  value: string;
  delta?: number | null; // percent MoM (Spec B); omit for structural KPIs
  note?: string;
}

/** One optimization-key lever: headroom-ranked, play copy from config. */
export interface Lever {
  title: string;
  play: string;
  pillar: string;
  metric: string;
  current: number;
  gain: number;
}

/** One overview-box leak: a scored metric under 70, weakest first. */
export interface Leak {
  label: string;
  display: string;
  score: number;
  pillar: string;
}

/** One ⚡ immediate fix — a ranked, data-grounded action (recommendation for a human). */
export interface Fix {
  title: string;
  body: string;
}

/** One causal-breakout row: the pillar's weakest input → mechanism → lever play. */
export interface CausalRow {
  name: string;
  tone: Tone;
  score: number | null;
  trend: number | null;
  cause: string;
  why: string;
  fix: string;
}

export interface ScoreModel {
  brand: string;
  mode: "spec-b" | "fallback";
  window: { from: string; to: string };
  windowDays: number;
  generatedAt: string;
  index: number;
  grade: string;
  tone: Tone;
  fragile: boolean;
  hasRedPillar: boolean;
  overallTrend: number | null;
  trajectory?: { label: string; index: number | null }[];
  pillars: Pillar[];
  kpis: HeadlineKpi[];
  /** Shop performance score (0–5), context only — never scored. */
  sps?: number | null;
  concentration?: { top3Share: number; top10Share: number; midTierDepth: number };
  topCreators: CreatorRow[];
  upAndComers: CreatorRow[];
  gmvMax?: { paidGmvShare: number; activeCampaigns: number; activeSkus: number; adSpend: number; top10Organic?: number | null };
  summary: string;
  fixes?: Fix[];
  diagnosis?: CausalRow[];
  levers?: Lever[];
  leaks?: Leak[];
  disclosures: string[];
  /** Client-config `data_caveats` — data-completeness notes (e.g. a source still
   *  backfilling) rendered as a banner under the hero. Scoring is unaffected. */
  dataCaveats?: string[];
  tokens: BrandTokens;
  /** Optional pre-built co-brand bar HTML (assets inlined upstream — offline-safe). */
  cobrandHtml?: string;
  /** Client wordmark for the header, already a base64 data URI (inlined upstream
   *  so the deliverable opens offline). Empty/absent = type-only header. */
  headerLogo?: string;
  headerLogoHeight?: number;
}

// --------------------------------------------------------------------------- //
// Formatting
// --------------------------------------------------------------------------- //

const esc = (s: unknown): string =>
  String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!));
const fmt$ = (n: number): string => "$" + Math.round(n).toLocaleString();
const fmtPct = (n: number, d = 1): string => n.toFixed(d) + "%";
const mom = (pc: number | null | undefined): string => (pc == null ? "" : (pc > 0 ? "+" : "") + pc.toFixed(1) + "%");

// Status tokens — reserved meaning, distinct from the brand's decorative hues.
// All clear ≥4.5:1 text contrast and ≥3:1 fill contrast on white.
// Status tones come from the canon and are house-locked — a Critical grade must
// never render in the client's own brand colour. See tokens.json _statusColours.
const HOUSE = resolveSkin(null);
const TONE_COLOR: Record<string, string> = { green: HOUSE.green, amber: HOUSE.amber, red: HOUSE.red };
const TONE_TRACK: Record<string, string> = { green: HOUSE.greenTint, amber: HOUSE.amberTint, red: HOUSE.redTint };

// --------------------------------------------------------------------------- //
// HTML
// --------------------------------------------------------------------------- //

export function renderHtml(m: ScoreModel): string {
  const t = m.tokens;
  const dot = (tone: string | null): string =>
    tone ? `<span class="dot" style="background:${TONE_COLOR[tone]}"></span>` : `<span class="dot dot-na"></span>`;

  // RADAR: the pillars as an N-gon vs the dashed healthy-80 reference line.
  // Static SVG generated server-side — no JS in the deliverable. Generic over
  // pillar count, so the fallback's 4 pillars draw a square, Spec B a pentagon.
  const radarSvg = (): string => {
    const P = m.pillars.map((p) => ({ name: p.name, score: p.score == null ? 0 : Math.round(p.score), tone: p.tone }));
    const CX = 235, CY = 205, R = 140, N = P.length;
    const ang = (i: number): number => ((-90 + (i * 360) / N) * Math.PI) / 180;
    const pt = (i: number, v: number): [number, number] => [CX + ((R * v) / 100) * Math.cos(ang(i)), CY + ((R * v) / 100) * Math.sin(ang(i))];
    let s = "";
    for (const g of [20, 40, 60, 80, 100]) {
      s += `<polygon points="${P.map((_, i) => pt(i, g).join(",")).join(" ")}" fill="none" stroke="${t.line}" stroke-width="1.5"/>`;
      s += `<text x="${CX + 8}" y="${CY - (R * g) / 100 - 4}" font-size="11" fill="${t.muted}">${g}</text>`;
    }
    P.forEach((_, i) => {
      const [x, y] = pt(i, 100);
      s += `<line x1="${CX}" y1="${CY}" x2="${x}" y2="${y}" stroke="${t.line}" stroke-width="1.5"/>`;
    });
    s += `<polygon points="${P.map((_, i) => pt(i, 80).join(",")).join(" ")}" fill="none" stroke="${t.muted}" stroke-width="2.5" stroke-dasharray="7 6"/>`;
    const dataPts = P.map((p, i) => pt(i, p.score));
    s += `<polygon points="${dataPts.map((p) => p.join(",")).join(" ")}" fill="${t.accent}" fill-opacity="0.2" stroke="${t.accent}" stroke-width="3.5" stroke-linejoin="round"/>`;
    P.forEach((p, i) => {
      const [x, y] = dataPts[i]!;
      s += `<circle cx="${x}" cy="${y}" r="8" fill="${t.surface}"/><circle cx="${x}" cy="${y}" r="5.5" fill="${TONE_COLOR[p.tone]}"/>`;
    });
    P.forEach((p, i) => {
      const [x, y] = pt(i, 124);
      s += `<text x="${x}" y="${y}" text-anchor="middle" font-size="14.5" font-weight="700" fill="${t.ink}">${esc(p.name)}</text>`;
      s += `<text x="${x}" y="${y + 18}" text-anchor="middle" font-size="13" font-weight="700" fill="${TONE_COLOR[p.tone]}">${p.score}/100</text>`;
    });
    return `<svg width="470" height="415" viewBox="0 0 470 410" style="overflow:visible;max-width:100%">${s}</svg>`;
  };

  const pillarBlock = (p: Pillar): string => {
    const pct = p.score == null ? 0 : Math.round(p.score);
    return `
    <div class="card">
      <div class="pillar-head">
        <div class="pillar-name">${dot(p.tone)}${esc(p.name)}<span class="muted"> · weight ${p.weight}</span></div>
        <div class="pillar-score">${p.score == null ? "N/A" : pct}<span class="muted">/100</span> <span class="ptrend">${trendArrow(p.trend)}<span class="muted" style="font-size:10px"> ${p.trend == null ? "structural" : (p.trend > 0 ? "+" : "") + p.trend.toFixed(0) + "%/mo"}</span></span></div>
      </div>
      <div class="bar-track" style="background:${p.score == null ? "#eee" : TONE_TRACK[p.tone]}">
        ${p.score == null ? "" : `<div class="bar-fill" style="width:${pct}%;background:${TONE_COLOR[p.tone]}"></div>`}
      </div>
      <div class="metric-list">
        ${p.metrics.map((x: Metric) => {
          const tone = toneOf(x.score);
          return `<div class="metric-row">
          <div class="metric-label">${dot(tone)}${esc(x.label)}</div>
          <div class="metric-val">${esc(x.display)}${x.score == null ? "" : ` <span class="mpts" style="color:${TONE_COLOR[tone!]}">· ${Math.round(x.score)} pts</span>`}</div>
          <div class="metric-basis muted">${esc(x.basis)}</div>
        </div>`;
        }).join("")}
      </div>
    </div>`;
  };

  // Concentration part-to-whole stacked bar (ordinal ramp — darkest = riskiest tier).
  const concentrationBlock = (() => {
    if (!m.concentration) return "";
    const { top3Share, top10Share, midTierDepth } = m.concentration;
    const seg4to10 = top10Share - top3Share;
    const seg = (w: number, color: string, val: string, dark = true): string =>
      w <= 0 ? "" : `<div class="stack-seg" style="width:${w}%;background:${color}">${w >= 10 ? `<span class="stack-label"${dark ? "" : ' style="color:${HOUSE.ink};text-shadow:none"'}>${val}</span>` : ""}</div>`;
    return `
    <div class="card">
      <div class="pillar-head"><div class="pillar-name">Where the GMV concentrates</div></div>
      <div class="stack-bar">
        ${seg(top3Share, t.primary, fmtPct(top3Share, 0))}
        ${seg(seg4to10, t.accent, fmtPct(seg4to10, 0))}
        ${seg(midTierDepth, HOUSE.gray, fmtPct(midTierDepth, 0), false)}
      </div>
      <div class="stack-legend">
        <span><i style="background:${t.primary}"></i>Top 3 creators — ${fmtPct(top3Share, 1)}</span>
        <span><i style="background:${t.accent}"></i>Rank 4–10 — ${fmtPct(seg4to10, 1)}</span>
        <span><i style="background:${HOUSE.gray}"></i>Rest of roster — ${fmtPct(midTierDepth, 1)}</span>
      </div>
    </div>`;
  })();

  const maxGmv = Math.max(m.topCreators[0]?.gmv ?? 1, m.upAndComers[0]?.gmv ?? 1, 1);
  const creatorBar = (a: CreatorRow, color: string): string => `
    <div class="cbar-row">
      <div class="cbar-label">${esc(a.handle)}${a.fast ? ` <span class="tag">FAST</span>` : ""}</div>
      <div class="cbar-track"><div class="cbar-fill" style="width:${Math.max(2, (100 * a.gmv) / maxGmv)}%;background:${color}"></div></div>
      <div class="cbar-val">${fmt$(a.gmv)}<span class="muted"> · ${a.videos ?? "-"}v</span></div>
    </div>`;

  const kpiCard = (k: HeadlineKpi): string => `
    <div class="kpi">
      <div class="note">${esc(k.label)}</div>
      <div class="val">${esc(k.value)}</div>
      ${k.delta != null ? `<div class="delta ${k.delta >= 0 ? "up" : "down"}">${k.delta >= 0 ? "▲" : "▼"} ${mom(k.delta)} MoM</div>` : k.note ? `<div class="note">${esc(k.note)}</div>` : ""}
    </div>`;

  const caveatBanner = m.dataCaveats?.length
    ? `<div class="caveat-note"><b>Data-completeness caveat — read the grade with this in mind.</b><ul>${m.dataCaveats.map((c) => `<li>${esc(c)}</li>`).join("")}</ul></div>`
    : "";

  const fallbackBanner = m.mode === "fallback"
    ? `<div class="fallback-note"><b>Structural fallback — /shop/stats unavailable for this shop.</b> This shop returns an empty windowed stat set, so the grade is computed from roster structure only (concentration, activation, growth, efficiency). No level-vs-history and no trend; Acquisition &amp; Retention are not scored and are excluded from the composite. Re-run once /shop/stats backfills for a full level+trend grade.</div>`
    : "";

  const gradedBasis = m.mode === "fallback"
    ? "graded on roster structure (no window history)"
    : "graded vs the shop's own trailing " + (m.trajectory ? m.trajectory.length - 1 : 3) + " windows";

  const leakLine = (x: Leak): string =>
    `<li><b>${esc(x.label)}</b> — ${esc(x.display)} <span style="color:${TONE_COLOR[toneOf(x.score)!]};font-weight:700">(${Math.round(x.score)} pts)</span></li>`;
  const fixLine = (l: Lever): string =>
    `<li><b>${esc(l.title)}</b> <span style="color:${TONE_COLOR.green};font-weight:700">+${l.gain.toFixed(1)} pts</span> — ${esc(l.play)}</li>`;

  // Frame 2 — pillar mini-bars + immediate fixes + optimization key (Spec B only;
  // the fallback has no fixes and its levers show in the overview box instead).
  const frame2 = m.fixes?.length || m.levers?.length
    ? `
<div class="frame2">
  <div class="f2-grid">
    <div>
      <h3 class="f2-h">The ${m.pillars.length} pillars</h3>
      ${m.pillars.map((p) => {
        const scoredM = p.metrics.filter((x) => x.score != null).sort((a, b) => a.score! - b.score!);
        const drv = scoredM[0];
        return `<div class="p2-row">
        <div class="p2-name">${dot(p.tone)}${esc(p.name)}</div>
        <div class="p2-bar"><div style="width:${p.score == null ? 0 : Math.round(p.score)}%;background:${TONE_COLOR[p.tone]}"></div></div>
        <div class="p2-score">${p.score == null ? "N/A" : Math.round(p.score)}<span class="muted">/100</span> ${trendArrow(p.trend)}</div>
        <div class="p2-drv muted">${drv ? esc(`weakest input · ${drv.label}: ${drv.display}`) : "structural"}</div>
      </div>`;
      }).join("")}
      ${m.fixes?.length ? `<h3 class="f2-h" style="margin-top:16px">⚡ Immediate fixes</h3>
      ${m.fixes.map((f, i) => `<div class="fix2"><div class="num">${i + 1}</div><div><b>${esc(f.title)}.</b> ${esc(f.body)}</div></div>`).join("")}` : ""}
    </div>
    <div>
      <h3 class="f2-h">Optimization key</h3>
      <div class="muted" style="margin-bottom:2px;line-height:1.45">+pts = what the Health Index gains if that one metric returns to a perfect 100 through the same scoring model. Gap to 100: ${100 - m.index} pts. A score counterfactual, not a GMV forecast.</div>
      ${m.levers?.length ? m.levers.slice(0, 6).map((l) => `<div class="lever2">
        <div class="okey-gain">+${l.gain.toFixed(1)}</div>
        <div><b>${esc(l.title)}</b><div class="okey-play">${esc(l.play)}</div><div class="muted">${esc(l.pillar)} · ${esc(l.metric)} · currently ${l.current}/100</div></div>
      </div>`).join("\n") : `<div class="lever2"><div class="okey-gain">—</div><div><b>No meaningful headroom</b><div class="okey-play">Every scored metric is at or within noise of its ceiling this window.</div></div></div>`}
      ${m.levers && m.levers.length > 6 ? `<div class="muted" style="margin-top:6px">+ ${m.levers.length - 6} smaller levers worth +${m.levers.slice(6).reduce((s, l) => s + l.gain, 0).toFixed(1)} pts combined — every anchor in the config.</div>` : ""}
    </div>
  </div>
</div>` : "";

  // Causal breakout (Spec B only — needs windowed mechanisms).
  const causalGrid = m.diagnosis?.length
    ? `
<h2><span class="n">2</span>What's causing what</h2>
<div class="muted" style="margin-bottom:10px">Per pillar: the weakest scored input (the cause), the mechanism it drives (the why), and the play that moves it (the fix). Every number is a pulled stat.</div>
<div class="grid2">
${m.diagnosis.map((d) => `  <div class="diag" style="border-left:5px solid ${TONE_COLOR[d.tone]}">
    <div class="diag-head">${dot(d.tone)}<b>${esc(d.name)} · ${d.score == null ? "N/A" : Math.round(d.score)}/100</b><span class="ptrend">${trendArrow(d.trend)}</span></div>
    <div class="diag-row"><span class="diag-k">Cause</span><span>${esc(d.cause)}</span></div>
    <div class="diag-row"><span class="diag-k">Why it matters</span><span>${esc(d.why)}</span></div>
    <div class="diag-row"><span class="diag-k">Fix</span><span>${esc(d.fix)}</span></div>
  </div>`).join("\n")}
</div>` : "";

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(m.brand)} — Affiliate Health Score</title>
<style>
${chassisCss(skinFor(t))}

/* ---- affiliate-health-score only. Shared anatomy (hero, h2, card, kpi, table,
   chip, banner, foot) comes from the chassis above and is NEVER redefined here. */
.scorepanel{background:var(--card);border:3px solid var(--ink);box-shadow:5px 5px 0 var(--ink);padding:22px 26px 20px;margin:0 0 22px}
.main{display:grid;grid-template-columns:470px 1fr;gap:26px;align-items:start}
.scorehero{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap}
.scorehero .n{font-family:var(--font-heading);font-size:64px;font-weight:900;line-height:1;letter-spacing:-.02em}
.scorehero .of{font-size:22px;color:var(--muted);font-weight:500}
.badge{font-size:13px;font-weight:900;letter-spacing:.07em;text-transform:uppercase;color:#fff;padding:5px 12px;border:2px solid var(--ink)}
.badge.trend{background:var(--paper)}
.traj{display:flex;gap:6px;margin:12px 0 14px;flex-wrap:wrap}
.traj-cell{background:var(--paper);border:2px solid var(--ink);padding:5px 10px 3px;text-align:center;min-width:44px}
.traj-cell.na{opacity:.45}
.traj-n{font-family:var(--font-heading);font-size:17px;font-weight:900}
.traj-l{font-size:9px;color:var(--muted);letter-spacing:.04em}
.rlegend{display:flex;gap:20px;font-size:13px;color:var(--muted);justify-content:center;margin-top:-2px}
.rlegend i{display:inline-block;width:22px;border-top:3.5px solid var(--clay);margin-right:6px;vertical-align:middle}
.rlegend .ref i{border-top:3.5px dashed var(--muted)}
.overview{margin-top:2px}
.overview .ov-k{font-size:9.5px;font-weight:900;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);margin-top:9px}
.overview ul{margin:3px 0 0;padding-left:16px;font-size:12px;line-height:1.45}
.overview li{margin-bottom:3px}
.overview p{font-size:12px;line-height:1.5;margin:3px 0 0}
.ptrend{font-size:14px;margin-left:6px}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.pillar-head{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px}
.pillar-name{font-weight:800;font-size:14px}
.pillar-score{font-family:var(--font-heading);font-weight:900;font-size:18px}
.bar-track{height:16px;overflow:hidden;position:relative;border:2px solid var(--ink)}
.bar-fill{height:100%}
.dot{display:inline-block;width:10px;height:10px;margin-right:6px;vertical-align:middle}
.dot-na{background:var(--gray);opacity:.7}
.metric-list{margin-top:10px;display:flex;flex-direction:column;gap:5px}
.metric-row{display:grid;grid-template-columns:minmax(140px,1.3fr) auto 1fr;gap:8px;align-items:baseline;font-size:12px;padding:4px 0;border-bottom:2px solid var(--surface-alt)}
.metric-row:last-child{border-bottom:none}
.metric-val{font-weight:800;white-space:nowrap;text-align:right;font-variant-numeric:tabular-nums}
.metric-basis{font-size:10.5px}
.stack-bar{display:flex;height:26px;overflow:hidden;gap:2px;background:var(--line);border:2px solid var(--ink)}
.stack-seg{display:flex;align-items:center;justify-content:center;min-width:0}
.stack-label{color:#fff;font-size:11px;font-weight:800}
.stack-legend{display:flex;gap:16px;flex-wrap:wrap;margin-top:9px;font-size:11.5px}
.stack-legend i{display:inline-block;width:10px;height:10px;margin-right:5px;vertical-align:middle}
.cbar-row{display:grid;grid-template-columns:110px 1fr auto;gap:8px;align-items:center;margin:7px 0}
.cbar-label{font-size:11.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cbar-track{height:16px;background:var(--surface-alt);overflow:hidden;border:2px solid var(--ink)}
.cbar-fill{height:100%;min-width:6px}
.cbar-val{font-size:11px;font-weight:800;white-space:nowrap;font-variant-numeric:tabular-nums}
.mpts{font-size:10px;font-weight:800}
.summary{padding:15px 18px;background:var(--card);border:3px solid var(--ink);box-shadow:5px 5px 0 var(--ink);font-size:13.5px;line-height:1.6;margin:14px 0 6px}
.diag{background:var(--card);border:3px solid var(--ink);box-shadow:5px 5px 0 var(--ink);padding:14px 16px;margin:0}
.diag-head{display:flex;align-items:baseline;gap:8px;font-size:14px;margin-bottom:8px}
.diag-row{display:grid;grid-template-columns:86px 1fr;gap:10px;font-size:12px;line-height:1.55;padding:6px 0;border-top:2px solid var(--surface-alt)}
.diag-k{font-size:9.5px;font-weight:900;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);padding-top:2px}
.frame2{background:var(--surface-alt);border:3px solid var(--ink);box-shadow:5px 5px 0 var(--ink);padding:20px 24px 18px;margin:14px 0}
.f2-grid{display:grid;grid-template-columns:1fr 1.08fr;gap:26px}
.f2-h{font-family:var(--font-heading);font-size:17px;font-weight:900;margin:0 0 8px}
.p2-row{display:grid;grid-template-columns:126px 1fr 76px;gap:8px;align-items:center;padding:6px 0 0;border-top:2px solid var(--ink)}
.p2-drv{grid-column:1/-1;font-size:10.5px;padding-bottom:5px}
.p2-name{font-weight:800;font-size:12.5px;white-space:nowrap}
.p2-bar{height:12px;background:var(--card);overflow:hidden;border:2px solid var(--ink)}
.p2-bar div{height:100%}
.p2-score{font-family:var(--font-heading);font-weight:900;font-size:14px;text-align:right;white-space:nowrap}
.fix2{display:grid;grid-template-columns:22px 1fr;gap:8px;font-size:11.5px;line-height:1.45;padding:6px 0;border-top:2px solid var(--ink)}
.fix2 .num{width:18px;height:18px;background:var(--ink);color:#fff;font-weight:900;font-size:10.5px;display:flex;align-items:center;justify-content:center;margin-top:1px}
.lever2{display:grid;grid-template-columns:52px 1fr;gap:10px;padding:6px 0;border-top:2px solid var(--ink);font-size:11.5px}
.okey-gain{font-family:var(--font-heading);font-size:20px;font-weight:900;color:var(--green);white-space:nowrap}
.okey-play{font-size:11.5px;line-height:1.45;margin:1px 0 2px}
.caveat-note{background:var(--amber-tint);border:3px solid var(--ink);box-shadow:5px 5px 0 var(--ink);padding:13px 15px;font-size:12.5px;margin:0 0 18px}
.caveat-note ul{margin:6px 0 0;padding-left:18px}
.caveat-note li{margin-bottom:4px;line-height:1.45}
.fallback-note{background:var(--amber-tint);border:3px solid var(--ink);box-shadow:5px 5px 0 var(--ink);padding:13px 15px;font-size:12.5px;margin:0 0 18px}
@media(max-width:820px){.main{grid-template-columns:1fr}.f2-grid{grid-template-columns:1fr}}
@media(max-width:680px){.grid2{grid-template-columns:1fr}.metric-row{grid-template-columns:1fr auto}.metric-basis{grid-column:1/-1}}
</style></head><body><div class="wrap">

<div class="brandbar"><span class="brand">${m.headerLogo
  ? `<img class="mark logo" src="${m.headerLogo}" alt="${esc(m.brand)}" style="height:${m.headerLogoHeight ?? 46}px">`
  : `<span class="brand-word">${esc(m.brand)}</span>`}</span></div>

<div class="hero">
  <div class="eyebrow">Affiliate Program · Health Score</div>
  <h1>Affiliate Health Score</h1>
  <div class="dek">Where the program leaks, what it costs, and which fix returns the most — graded against this shop's own trailing baseline, not published benchmarks.</div>
  <div class="metaline"><b>${esc(m.brand)}</b> &nbsp;·&nbsp; ${esc(m.window.from)} → ${esc(m.window.to)} (${m.windowDays}d)${m.sps == null ? "" : ` &nbsp;·&nbsp; SPS ${m.sps}/5`} &nbsp;·&nbsp; ${gradedBasis}</div>
</div>

<div class="scorepanel">
  <div class="main">
    <div>
      ${radarSvg()}
      <div class="rlegend"><span><i></i>This program</span><span class="ref"><i></i>Healthy line (80)</span></div>
    </div>
    <div>
      <div class="scorehero">
        <span class="n">${m.index}</span><span class="of">/100</span>
        <span class="badge" style="background:${TONE_COLOR[m.tone]}">${esc(m.grade)}</span>
        ${m.mode === "fallback"
          ? `<span class="badge trend" style="color:var(--ink);border-color:currentColor">Structural fallback</span>`
          : `<span class="badge trend" style="color:${(m.overallTrend ?? 0) < -5 ? TONE_COLOR.red : (m.overallTrend ?? 0) > 5 ? TONE_COLOR.green : "var(--ink)"};border-color:currentColor">Trend ${trendArrow(m.overallTrend)} ${m.overallTrend == null ? "" : (m.overallTrend > 0 ? "+" : "") + m.overallTrend.toFixed(0) + "%/mo"}</span>`}
      </div>
      ${m.trajectory ? `<div class="traj">
        ${m.trajectory.map((x) => `<div class="traj-cell${x.index == null ? " na" : ""}"><div class="traj-n">${x.index ?? "·"}</div><div class="traj-l">${esc(x.label)}</div></div>`).join("")}
      </div>` : ""}
      <div class="overview">
        <div class="ov-k">Key leaks</div>
        ${m.leaks?.length ? `<ul>${m.leaks.map(leakLine).join("")}</ul>` : `<p>No scored metric below 70 — every pillar is at or above its own norm this window.</p>`}
        <div class="ov-k">Key fixes</div>
        ${m.levers?.length ? `<ul>${m.levers.slice(0, 3).map(fixLine).join("")}</ul>` : `<p>No meaningful headroom; hold the pace and watch the trend arrows.</p>`}
        <div class="ov-k">Analysis</div>
        <p>${esc(m.summary)}</p>
        ${m.fragile ? `<p style="color:${TONE_COLOR.red};font-weight:700">⚠ Fragile — concentration risk.</p>` : ""}
        ${m.hasRedPillar ? `<p style="font-weight:700">Floor rule active — a red pillar caps the grade at At Risk.</p>` : ""}
      </div>
    </div>
  </div>
</div>

${caveatBanner}
${fallbackBanner}

<div class="kpis">${m.kpis.map(kpiCard).join("")}</div>
${frame2}

<h2><span class="n">1</span>Pillar detail — every scored input</h2>
<div class="muted" style="margin-bottom:8px">Fixed framework order (not sorted by score) · ${dot("red")}&lt;40 &nbsp; ${dot("amber")}40–69 &nbsp; ${dot("green")}70+${m.mode === "fallback" ? " · structural scores, no trend" : " · level = this window vs own norm · arrow = window slope"}</div>
${m.pillars.map(pillarBlock).join("")}
${concentrationBlock}
${causalGrid}

<h2><span class="n">3</span>Who carries the program</h2>
<div class="grid2">
  <div class="card"><b>Key-man / top creators <span class="muted">by GMV, this window's structure</span></b><div style="margin-top:10px">${m.topCreators.map((a) => creatorBar(a, "var(--ink)")).join("")}</div></div>
  <div class="card"><b>Up-and-comers <span class="muted">(is_fast_growing)</span></b><div style="margin-top:10px">${m.upAndComers.length ? m.upAndComers.map((a) => creatorBar(a, "var(--clay)")).join("") : `<div class="muted">No fast-growing creators flagged this window.</div>`}</div></div>
</div>

${m.mode === "fallback" ? "" : `<div class="banner"><b>How to read this.</b> Each metric is a <b>level</b>: this window vs the shop's own trailing baseline (100% of norm ≈ 70 pts) — calibrated to this shop's history, not published industry numbers. The <b>trend arrow</b> is the least-squares slope across the windows. A single red pillar caps the headline at <b>At Risk</b> regardless of the index — a strong pillar never hides a dying one.</div>`}

<div class="foot">
Generated ${esc(m.generatedAt)} from the connected shop API (read-only). ${m.mode === "fallback"
  ? `<b>Structural fallback:</b> /shop/stats returned an empty stat set, so the grade is computed from /timeseries/affiliates roster structure only — no windowed totals, no level-vs-history, no trend. Acquisition &amp; Retention are excluded (need windowed history) and renormalized out.`
  : `<b>Windowed totals</b> from <code>/v1/shop/stats</code> (authoritative; honors historical windows). <b>Concentration, up-and-comers &amp; per-creator distributions</b> from <code>/v1/timeseries/affiliates</code> &amp; <code>/v1/timeseries/videos</code> — lifetime-scoped structure (date window ignored server-side), used for shape, never for windowed $ totals.${m.gmvMax ? ` <b>GMV Max guardrail:</b> ${fmtPct(m.gmvMax.paidGmvShare, 0)} of video GMV sits on boosted posts (${m.gmvMax.activeCampaigns} active campaigns, ${fmt$(m.gmvMax.adSpend)} spend) — boosted GMV blends paid+organic attribution, so per-creator GMV on those posts reads inflated${m.gmvMax.top10Organic != null ? "; concentration is cross-checked organic-only" : ""}.` : ""} Trajectory cells score each past window against its own preceding baseline (earliest window has none).`}
${m.disclosures.length ? ` <b>Not scored (excluded, weight renormalized):</b> ${m.disclosures.map(esc).join("; ")}.` : ""} Every anchor, weight &amp; lever play lives in the engine's <code>config.example.json</code> (per-client overrides in the client config's <code>calibration</code> block).
</div>
</div></body></html>`;
}

// --------------------------------------------------------------------------- //
// Markdown twin
// --------------------------------------------------------------------------- //

export function renderMd(m: ScoreModel): string {
  const L: string[] = [];
  L.push(`# ${m.brand} — Affiliate Health Score`);
  L.push(`\n**${m.grade}** · Health Index **${m.index}/100**${m.mode === "fallback" ? " · structural fallback (no trend)" : ` · Trend ${trendArrow(m.overallTrend)} ${m.overallTrend == null ? "" : (m.overallTrend > 0 ? "+" : "") + m.overallTrend.toFixed(0) + "%/mo"}`} · window ${m.window.from} → ${m.window.to} (${m.windowDays}d)${m.sps == null ? "" : ` · SPS ${m.sps}/5`}${m.fragile ? " · ⚠ Fragile" : ""}\n`);
  if (m.mode === "fallback") {
    L.push(`> **Structural fallback — /shop/stats unavailable for this shop.** Graded on roster structure only; Acquisition & Retention not scored.\n`);
  }
  if (m.dataCaveats?.length) {
    L.push(`> **Data-completeness caveat — read the grade with this in mind.**`);
    for (const c of m.dataCaveats) L.push(`> - ${c}`);
    L.push("");
  }
  if (m.trajectory) {
    L.push(`Score trajectory: ${m.trajectory.map((x) => `${x.label}: ${x.index ?? "—"}`).join(" → ")}\n`);
  }
  L.push(`| Pillar | Level | Trend | Weight | Tone |`);
  L.push(`|---|---|---|---|---|`);
  for (const p of m.pillars) {
    L.push(`| ${p.name} | ${p.score == null ? "N/A" : Math.round(p.score)} | ${trendArrow(p.trend)} ${p.trend == null ? "" : p.trend.toFixed(0) + "%/mo"} | ${p.weight} | ${p.tone} |`);
  }
  L.push(`\n**Key leaks:** ${m.leaks?.length ? m.leaks.map((x) => `${x.label} (${Math.round(x.score)} pts)`).join(" · ") : "none below 70"}`);
  L.push(`\n**Why it scored ${m.index}:** ${m.summary}`);
  for (const p of m.pillars) {
    L.push(`\n### ${p.name} — ${p.score == null ? "N/A" : Math.round(p.score) + "/100"}`);
    for (const x of p.metrics) {
      L.push(`- ${toneOf(x.score) ?? "n/a"}${x.score == null ? "" : ` (${Math.round(x.score)} pts)`} · **${x.label}**: ${x.display} — ${x.basis}`);
    }
  }
  if (m.diagnosis?.length) {
    L.push(`\n## What's causing what`);
    for (const d of m.diagnosis) {
      L.push(`\n### ${d.name} — ${d.score == null ? "N/A" : Math.round(d.score) + "/100"} ${trendArrow(d.trend)}`);
      L.push(`- **Cause:** ${d.cause}`);
      L.push(`- **Why it matters:** ${d.why}`);
      L.push(`- **Fix:** ${d.fix}`);
    }
  }
  if (m.fixes?.length) {
    L.push(`\n## ⚡ Immediate fixes`);
    m.fixes.forEach((f, i) => L.push(`${i + 1}. **${f.title}** — ${f.body}`));
  }
  if (m.levers) {
    L.push(`\n## Optimization key`);
    L.push(`_Each lever's +pts = what the Health Index gains if that metric returns to 100 through the same model. Total gap to 100: ${100 - m.index} pts (levers under 0.5 pts omitted). Score counterfactual, not a GMV forecast._`);
    if (m.levers.length) m.levers.forEach((l, i) => L.push(`${i + 1}. **+${l.gain.toFixed(1)} pts · ${l.title}** (${l.pillar} · ${l.metric}, currently ${l.current}/100) — ${l.play}`));
    else L.push(`- No meaningful headroom: every scored metric is at or within noise of its ceiling this window.`);
  }
  if (m.concentration) {
    L.push(`\n## Where the GMV concentrates`);
    L.push(`- Top 3: ${m.concentration.top3Share.toFixed(1)}% · Top 10: ${m.concentration.top10Share.toFixed(1)}% · Rest of roster: ${m.concentration.midTierDepth.toFixed(1)}%`);
  }
  L.push(`\n## Key-man / top creators`);
  for (const a of m.topCreators) L.push(`- ${a.handle}${a.fast ? " (FAST)" : ""} — $${Math.round(a.gmv).toLocaleString()} · ${a.videos ?? "-"}v`);
  L.push(`\n_${m.mode === "fallback"
    ? "Structural fallback: scored from /timeseries/affiliates roster structure only (no windowed /shop/stats). No trend; Acquisition & Retention excluded."
    : "Levels calibrated to the shop's own trailing windows (100% of norm ≈ 70 pts); trends = window least-squares slope. /shop/stats authoritative for windowed totals; timeseries endpoints structure-only."}${m.disclosures.length ? ` Not scored: ${m.disclosures.join("; ")}.` : ""}_`);
  return L.join("\n");
}
