/**
 * gap-tokens: GapData + rule prose → the flat { "TOKEN": "value" } map that
 * scripts/render-gap-analysis.ts substitutes into template.html. PURE.
 *
 * The token contract is the template itself: every {{TOKEN}} in template.html,
 * including the ones that only appear inside HTML comments (the renderer's
 * completeness gate scans the whole file). buildTokens() reads that set from the
 * template and throws on any token it did not produce, and on any token it
 * produced that the template does not have.
 *
 * Values are inserted verbatim by the renderer, so every API string is escaped
 * here (esc) and markup-carrying tokens (rows, SVG, ticks) are built from escaped
 * parts only.
 *
 * Chart geometry follows the comments in template.html:
 *   lever chart  axis max = the smallest of 140/240/340... with the largest lever at
 *                <=90% of the track (so its outside label fits), capped at
 *                calibration.axis_cap; *_BARW = pct / axisMax x 100 (clipped at 85);
 *                REFLINE_FRAC = 100 / axisMax; one tick <span> per 100% step.
 *   trend svg    viewBox 800×262, plot x 55..755, baseline y 225, top y 20; GMV bars
 *                (46 wide) + a videos line on a right-hand axis.
 */

import { join } from "node:path";
import { deriveGap, type GapData, type RawGapPulls } from "./gap-derive.ts";
import { clsOf, comparable, LEVER_META, lever, leverValue, prose, type LeverKey } from "./gap-rules.ts";
import { esc, int, money, niceCeil, pct, price, ratioPct } from "./format.ts";
import { label, weekLabel } from "./windows.ts";

export const TEMPLATE_PATH = join(import.meta.dir, "..", "..", "template.html");

/** Every {{TOKEN}} the template references, comments included. */
export function templateTokens(template: string): Set<string> {
  return new Set([...template.matchAll(/\{\{([A-Z_0-9]+)\}\}/g)].map((m) => m[1]!));
}

// --------------------------------------------------------------------------- //
// Charts
// --------------------------------------------------------------------------- //

export function leverAxis(pcts: (number | null)[], cap: number): { axisMax: number; ticks: string; refline: string; barw: (p: number | null) => string } {
  const max = Math.max(100, ...pcts.filter((p): p is number => p !== null && Number.isFinite(p)));
  let axisMax = 140;
  while (max > axisMax * 0.9 && axisMax + 100 <= cap) axisMax += 100;
  const ticks: string[] = [];
  for (let t = 100; t <= axisMax; t += 100) ticks.push(`<span style="left:${((t / axisMax) * 100).toFixed(2)}%">${t}%</span>`);
  return {
    axisMax,
    ticks: ticks.join(""),
    refline: (100 / axisMax).toFixed(4),
    // Past the axis the bar is clipped at 85% of the track; the label carries the true value.
    barw: (p) => (p === null ? "0" : Math.min((p / axisMax) * 100, 85).toFixed(1)),
  };
}

export function trendSvg(weeks: { label: string; gmv: number; videos: number }[]): string {
  const X0 = 55, X1 = 755, BASE = 225, TOP = 20, H = BASE - TOP;
  const n = weeks.length;
  const step = (X1 - X0) / n;
  const cx = (i: number) => X0 + step * (i + 0.5);
  const gMax = niceCeil(Math.max(...weeks.map((w) => w.gmv), 1));
  const vMax = niceCeil(Math.max(...weeks.map((w) => w.videos), 1));
  const yG = (v: number) => BASE - (v / gMax) * H;
  const yV = (v: number) => BASE - (v / vMax) * H;
  const f = (x: number) => x.toFixed(1);
  const parts: string[] = [];
  const text = "font-family:var(--font-mono);font-size:11px;fill:var(--ink-3)";
  for (let k = 0; k <= 4; k++) {
    const y = BASE - (k / 4) * H;
    parts.push(`<line x1="${X0}" y1="${f(y)}" x2="${X1}" y2="${f(y)}" style="stroke:rgba(24,19,16,0.12);stroke-width:1"/>`);
    parts.push(`<text x="47" y="${f(y + 4)}" text-anchor="end" style="${text}">${money((gMax * k) / 4)}</text>`);
    parts.push(`<text x="763" y="${f(y + 4)}" text-anchor="start" style="${text}">${int((vMax * k) / 4)}</text>`);
  }
  weeks.forEach((w, i) => {
    const y = yG(w.gmv);
    parts.push(`<rect x="${f(cx(i) - 23)}" y="${f(y)}" width="46" height="${f(BASE - y)}" style="fill:var(--clay)"/>`);
    parts.push(`<text x="${f(cx(i))}" y="245" text-anchor="middle" style="${text}">${esc(w.label)}</text>`);
  });
  const pts = weeks.map((w, i) => `${f(cx(i))},${f(yV(w.videos))}`);
  parts.push(`<polyline points="${pts.join(" ")}" style="fill:none;stroke:var(--red-line);stroke-width:3;stroke-linejoin:round;stroke-linecap:round"/>`);
  weeks.forEach((w, i) => parts.push(`<circle cx="${f(cx(i))}" cy="${f(yV(w.videos))}" r="5" style="fill:var(--red-line)"/>`));
  return parts.join("");
}

// --------------------------------------------------------------------------- //
// Tokens
// --------------------------------------------------------------------------- //

const td = (s: string, num = false) => `<td${num ? ' class="num"' : ""}>${s}</td>`;

export interface TokenOpts {
  activationFloor: number;
  catalogMaterialShare: number;
  activationBand: [number, number, number];
  axisCap: number;
}

export function buildTokens(d: GapData, template: string, o: TokenOpts): Record<string, string> {
  const p = prose(d, { activationFloor: o.activationFloor, catalogMaterialShare: o.catalogMaterialShare, activationBand: o.activationBand });
  const B = esc(d.brand);
  const T: Record<string, string> = {};
  const t = d.target;

  // ---- masthead ----------------------------------------------------------------
  T.BRAND = B;
  T.CATEGORY = esc(d.category);
  T.PREPARED_DATE = d.preparedAt;
  T.WINDOW_END = d.windows.end;
  T.WINDOW = `${label(d.windows.current)} (${d.windows.days} days)`;
  T.WINDOW_SHORT = `${d.windows.days}d`;
  T.N_PEERS = String(d.peers.length);
  T.N_RANK = String(d.peers.length + 1);

  // ---- hero ----------------------------------------------------------------------
  T.THESIS = p.thesis;
  T.HERO_LABEL = p.heroLabel;
  T.HERO_VALUE = p.heroValue;
  T.HERO_NORM = p.heroNorm;

  // ---- levers ----------------------------------------------------------------------
  const keys: LeverKey[] = ["recruitment", "retention", "conversion", "sales"];
  const axis = leverAxis(keys.map((k) => lever(d, k).pctOfMedian), o.axisCap);
  for (const k of keys) {
    const l = lever(d, k);
    const P = LEVER_META[k].prefix;
    const cls = clsOf(l.status);
    const status = l.status === "n/a" ? "no peer median" : l.status;
    T[`${P}_NUM`] = leverValue(k, l.value);
    T[`${P}_PCT`] = pct(l.pctOfMedian);
    T[`${P}_CLASS`] = cls;
    T[`${P}_STATUS`] = comparable(d, k) ? status : `${status} (basis differs)`;
    T[`${P}_CHIP`] = status.toUpperCase();
    T[`${P}_BARW`] = axis.barw(l.pctOfMedian);
    T[`${P}_STRAT_CHIP`] = p.stratChip[k];
    T[`${P}_GAP`] = p.gap[k];
    T[`${P}_TODO`] = p.todo[k];
  }
  T.AXIS_TICKS = axis.ticks;
  T.REFLINE_FRAC = axis.refline;
  const clipped = keys.filter((k) => (lever(d, k).pctOfMedian ?? 0) > axis.axisMax);
  T.LEVER_CHART_ALT = esc(
    `Four levers as a share of the similar-brand median: ` +
    keys.map((k) => `${LEVER_META[k].name.toLowerCase()} ${pct(lever(d, k).pctOfMedian)}`).join(", ") +
    (clipped.length ? `. Bars past ${axis.axisMax}% are clipped.` : "."),
  );
  T.BRAND_VIDEOS = int(t.video_count);

  // ---- competitor snapshot + benchmark ---------------------------------------------
  const m = d.median;
  T.PEER_NAME = `Peer median (${d.peers.length} brands)`;
  T.PEER_GMV = money(m.gmv);
  T.PEER_CREATORS = int(m.creators);
  T.PEER_POSTING = ratioPct(m.posting);
  T.PEER_CONVERSION = money(m.conversion);
  T.PEER_READ = p.peerRead;
  T.BENCHMARK_ROWS = [...d.peers]
    .sort((a, b) => b.gmv - a.gmv || a.brand_name.localeCompare(b.brand_name))
    .map((r) => `<tr>${td(esc(r.brand_name))}${td(money(r.gmv), true)}${td(int(r.creator_count), true)}${td(int(r.video_count), true)}${td(ratioPct(r.levers.retention), true)}${td(money(r.levers.conversion), true)}</tr>`)
    .join("");
  T.COHORT_DESCRIPTION = p.cohortDescription;
  T.COHORT_COMPOSITION_NOTE = p.cohortCompositionNote;
  T.CAVEATS = p.caveats.map((c) => `<p class="note caveat">${c}</p>`).join("\n    ");

  // ---- trajectory ---------------------------------------------------------------------
  const wk = d.trajectory.weeks;
  T.TRAJ_HEADLINE = p.trajHeadline;
  T.TRAJ_NOTE = p.trajNote;
  T.PEAK_LABEL = wk.length ? `week of ${weekLabel(wk[d.trajectory.peakIdx]!.range)}` : "n/a";
  T.TREND_SVG_BODY = wk.length ? trendSvg(wk.map((w) => ({ label: weekLabel(w.range), gmv: w.gmv, videos: w.videos }))) : "";
  T.TREND_CHART_ALT = esc(
    `Weekly affiliate GMV over ${wk.length} weeks: ${wk.map((w) => money(w.gmv)).join(", ")}. ` +
    `Videos posted: ${wk.map((w) => int(w.videos)).join(", ")}.`,
  );

  // ---- steps -------------------------------------------------------------------------
  p.steps.forEach((s, i) => {
    const n = i + 1;
    T[`STEP${n}_CLASS`] = s.cls;
    T[`STEP${n}_TAG`] = s.tag;
    T[`STEP${n}_TITLE`] = s.title;
    T[`STEP${n}_DESC`] = s.desc;
  });

  // ---- catalog -----------------------------------------------------------------------
  const c = d.catalog;
  T.CATALOG_HEADLINE = p.catalogHeadline;
  T.CATALOG_NOTE = p.catalogNote;
  T.CATALOG_ROWS = c && c.rows.length
    ? c.rows.map((r) => `<tr>${td(esc(r.name) + (r.live ? "" : ' <span class="dead">not live</span>'))}${td(money(r.sales), true)}${td(int(r.units), true)}${td(price(r.price), true)}</tr>`).join("")
    : `<tr><td colspan="4">No listings returned this run.</td></tr>`;

  // ---- recruitment math (sized only on a stated capacity AND a measured rate) --------
  const rate = d.funnel?.postRate ?? null;
  const band = o.activationBand.map((x) => (rate === null ? null : rate * x));
  T.RECRUITMENT_MATH_NOTE = p.recruitmentMathNote;
  // Videos per new creator: the shop's own videos per posting creator when the row is
  // shop-basis; a marketplace row's ratio divides by a cumulative roster, so use 1.
  const perCreator = d.selfRow && t.levers.retention !== null ? t.levers.retention : 1;
  const conv = t.levers.conversion;
  if (d.capacity !== null && rate !== null && conv !== null) {
    const cap = d.capacity;
    const names = ["Conservative", "Expected", "Optimistic"];
    const rows = band.map((r, i) => {
      const creators = cap * r!;
      const videos = creators * perCreator;
      return { name: names[i]!, r: r!, creators, videos, gmv: videos * conv };
    });
    T.RECRUITMENT_MATH_ATTR = "";
    T.SAMPLES_PER_MONTH = int(cap);
    T.RECRUITMENT_MATH_ROWS = rows
      .map((r, i) => `<tr${i === 1 ? ' class="you"' : ""}>${td(`${int(cap)} (${r.name.toLowerCase()})`)}${td(ratioPct(r.r), true)}${td(int(r.creators), true)}${td(int(r.videos), true)}${td(money(r.gmv), true)}</tr>`)
      .join("");
  } else {
    // Hidden state: the section ships with the hidden attribute, so nothing renders.
    T.RECRUITMENT_MATH_ATTR = " hidden";
    T.SAMPLES_PER_MONTH = "0";
    T.RECRUITMENT_MATH_ROWS = `<tr><td colspan="5">Not sized. No monthly sample capacity is on file for ${B}.</td></tr>`;
  }

  // ---- contract gate ---------------------------------------------------------------------
  const want = templateTokens(template);
  const missing = [...want].filter((k) => T[k] === undefined);
  if (missing.length) throw new Error(`gap-tokens: template needs ${missing.length} token(s) the engine did not produce: ${missing.join(", ")}`);
  const extra = Object.keys(T).filter((k) => !want.has(k));
  if (extra.length) throw new Error(`gap-tokens: produced token(s) the template does not use: ${extra.join(", ")}`);
  for (const [k, v] of Object.entries(T)) {
    if (typeof v !== "string") throw new Error(`gap-tokens: ${k} is not a string`);
    if (/undefined|NaN|Infinity|\[FILL|\{\{/.test(v)) throw new Error(`gap-tokens: ${k} carries a broken value: ${v.slice(0, 120)}`);
  }

  // Stable key order: template order first, so a diff of two runs reads top to bottom.
  const order = [...want];
  const out: Record<string, string> = {
    _comment: `Generated by skills/competitor-gap-analysis/engine for ${d.brand}, window ${d.windows.current.from} to ${d.windows.current.to}. Prose is rule-derived; review or hand-edit narrative tokens, then render with scripts/render-gap-analysis.ts.`,
  };
  for (const k of order) out[k] = T[k]!;
  return out;
}

/** Fixture → token map, with the fixture's own calibration. The CLI and the replay test share this. */
export function tokensFromRaw(raw: RawGapPulls, template: string): { data: GapData; tokens: Record<string, string> } {
  const data = deriveGap(raw);
  const cal = raw.settings.calibration;
  const tokens = buildTokens(data, template, {
    activationFloor: cal.activation_floor,
    catalogMaterialShare: cal.catalog_material_share,
    activationBand: cal.activation_band,
    axisCap: cal.axis_cap,
  });
  return { data, tokens };
}

/** The exact bytes written to --data-out. */
export function serializeTokens(tokens: Record<string, string>): string {
  return JSON.stringify(tokens, null, 2) + "\n";
}
