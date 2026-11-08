/**
 * report-chassis/charts: the graph and card components, as functions.
 *
 * Sam's rule (2026-09-25): a model never draws a chart. It fills values into a
 * component we give it, and the component owns every pixel. Everything here
 * takes plain data and returns markup; every colour is a `var(--...)` from the
 * house skin, so one component looks identical in every report and recolours
 * with the client accent by itself.
 *
 * Charts are markup: CSS bars and inline SVG, never <canvas> (canvas races the
 * webfont load during PDF export and drops labels).
 */
import { esc } from "../house-skin/index.ts";

/** Status semantics. good = green, warn = amber, bad = red, accent = the brand accent, ink, muted. */
export type Tone = "good" | "warn" | "bad" | "hold" | "accent" | "ink" | "muted";

const TONE_VAR: Record<Tone, string> = {
  good: "var(--green)",
  warn: "var(--amber)",
  bad: "var(--red)",
  hold: "var(--blue)",
  accent: "var(--clay)",
  ink: "var(--ink)",
  muted: "var(--muted)",
};
const TINT_VAR: Record<Tone, string> = {
  good: "var(--green-tint)",
  warn: "var(--amber-tint)",
  bad: "var(--red-tint)",
  hold: "var(--blue-tint)",
  accent: "var(--clay-tint)",
  ink: "var(--surface-alt)",
  muted: "var(--card)",
};

export const toneColor = (t: Tone): string => TONE_VAR[t];
export const toneTint = (t: Tone): string => TINT_VAR[t];

/** Score → tone on the house 40/70 bands. */
export const toneOfScore = (score: number | null | undefined): Tone =>
  score == null ? "muted" : score < 40 ? "bad" : score < 70 ? "warn" : "good";

/** The small status square that leads a pillar or metric label. */
export const dot = (tone: Tone): string => `<span class="dot" style="background:${TONE_VAR[tone]}"></span>`;

/** Trend arrow from a monthly slope in percent. */
export function trendArrow(slopePct: number | null | undefined): string {
  if (slopePct == null) return `<span class="ptrend muted">·</span>`;
  const a = slopePct >= 25 ? "▲▲" : slopePct >= 5 ? "▲" : slopePct <= -25 ? "▼▼" : slopePct <= -5 ? "▼" : "→";
  const t: Tone = slopePct >= 5 ? "good" : slopePct <= -5 ? "bad" : "muted";
  return `<span class="ptrend" style="color:${TONE_VAR[t]}">${a}</span>`;
}

/** A grounded-claim citation line: ↳ source. One per claim. */
export const citation = (text: string): string => `<div class="cite">${esc(text)}</div>`;

// --------------------------------------------------------------------------- //
// Radar: N pillars as a polygon against the dashed healthy-80 line
// --------------------------------------------------------------------------- //

export interface RadarPillar {
  name: string;
  /** 0..100, or null when unscored (drawn at 0, labelled N/A). */
  score: number | null;
  tone?: Tone;
}

export function radar(pillars: RadarPillar[], opts: { healthyLine?: number } = {}): string {
  const P = pillars.map((p) => ({ name: p.name, score: p.score == null ? 0 : Math.round(p.score), tone: p.tone ?? toneOfScore(p.score), na: p.score == null }));
  const CX = 235, CY = 205, R = 140, N = Math.max(3, P.length);
  const healthy = opts.healthyLine ?? 80;
  const ang = (i: number) => ((-90 + (i * 360) / N) * Math.PI) / 180;
  const pt = (i: number, v: number): [number, number] => [+(CX + ((R * v) / 100) * Math.cos(ang(i))).toFixed(1), +(CY + ((R * v) / 100) * Math.sin(ang(i))).toFixed(1)];
  let s = "";
  for (const g of [20, 40, 60, 80, 100]) {
    s += `<polygon points="${P.map((_, i) => pt(i, g).join(",")).join(" ")}" fill="none" style="stroke:var(--line)" stroke-width="1.5"/>`;
    s += `<text x="${CX + 8}" y="${CY - (R * g) / 100 - 4}" font-size="11" style="fill:var(--muted)">${g}</text>`;
  }
  P.forEach((_, i) => {
    const [x, y] = pt(i, 100);
    s += `<line x1="${CX}" y1="${CY}" x2="${x}" y2="${y}" style="stroke:var(--line)" stroke-width="1.5"/>`;
  });
  s += `<polygon points="${P.map((_, i) => pt(i, healthy).join(",")).join(" ")}" fill="none" style="stroke:var(--muted)" stroke-width="2.5" stroke-dasharray="7 6"/>`;
  const data = P.map((p, i) => pt(i, p.score));
  s += `<polygon points="${data.map((p) => p.join(",")).join(" ")}" style="fill:var(--clay);stroke:var(--clay)" fill-opacity="0.2" stroke-width="3.5" stroke-linejoin="round"/>`;
  P.forEach((p, i) => {
    const [x, y] = data[i]!;
    s += `<circle cx="${x}" cy="${y}" r="8" style="fill:var(--card)"/><circle cx="${x}" cy="${y}" r="5.5" style="fill:${TONE_VAR[p.tone]}"/>`;
  });
  P.forEach((p, i) => {
    const [x, y] = pt(i, 124);
    s += `<text x="${x}" y="${y}" text-anchor="middle" font-size="14.5" font-weight="700" style="fill:var(--ink);font-family:var(--font-body)">${esc(p.name)}</text>`;
    s += `<text x="${x}" y="${y + 18}" text-anchor="middle" font-size="13" font-weight="700" style="fill:${TONE_VAR[p.tone]};font-family:var(--font-body)">${p.na ? "N/A" : p.score + "/100"}</text>`;
  });
  return `<div class="radar"><svg width="470" height="415" viewBox="0 0 470 410" style="overflow:visible;max-width:100%">${s}</svg>
<div class="rlegend"><span><i></i>This program</span><span class="ref"><i></i>Healthy line (${healthy})</span></div></div>`;
}

// --------------------------------------------------------------------------- //
// Score panel: the big number, band, trend and the window trail
// --------------------------------------------------------------------------- //

export interface ScorePanelOpts {
  score: number;
  outOf?: number;
  band: string;
  bandTone: Tone;
  trend?: { label: string; tone: Tone };
  /** Prior windows, oldest first. value null = no data. */
  trail?: Array<{ label: string; value: number | null }>;
  /** Markup for the left column, usually radar(). */
  left: string;
  /** Labelled blocks under the score: KEY LEAKS, KEY FIXES, ANALYSIS. Body may carry markup. */
  blocks?: Array<{ label: string; body: string }>;
}

export function scorePanel(o: ScorePanelOpts): string {
  const trail = o.trail?.length
    ? `<div class="traj">${o.trail.map((t) => `<div class="traj-cell${t.value == null ? " na" : ""}"><div class="traj-n">${t.value == null ? "·" : Math.round(t.value)}</div><div class="traj-l">${esc(t.label)}</div></div>`).join("")}</div>`
    : "";
  const blocks = (o.blocks ?? []).map((b) => `<div class="ov-k">${esc(b.label)}</div><div class="ov-b">${b.body}</div>`).join("");
  return `<div class="scorepanel"><div class="main">
<div>${o.left}</div>
<div>
  <div class="scorehero"><span class="n">${Math.round(o.score)}</span><span class="of">/${o.outOf ?? 100}</span>
    <span class="badge" style="background:${TONE_VAR[o.bandTone]}">${esc(o.band)}</span>
    ${o.trend ? `<span class="badge trend" style="color:${TONE_VAR[o.trend.tone]};border-color:${TONE_VAR[o.trend.tone]}">${esc(o.trend.label)}</span>` : ""}
  </div>
  ${trail}
  <div class="overview">${blocks}</div>
</div>
</div></div>`;
}

// --------------------------------------------------------------------------- //
// Pillar rows, stacked bars, ranked bars
// --------------------------------------------------------------------------- //

export interface PillarRow {
  name: string;
  score: number | null;
  tone?: Tone;
  /** Monthly slope in percent, for the arrow. */
  trend?: number | null;
  /** One line under the bar: the weakest input. */
  driver?: string;
}

/** Compact pillar rows: name, bar, score, weakest input. */
export function pillarRows(rows: PillarRow[]): string {
  return `<div class="p2">${rows
    .map((p) => {
      const tone = p.tone ?? toneOfScore(p.score);
      const pct = p.score == null ? 0 : Math.round(p.score);
      return `<div class="p2-row">
  <div class="p2-name">${dot(tone)}${esc(p.name)}</div>
  <div class="p2-bar"><div style="width:${pct}%;background:${TONE_VAR[tone]}"></div></div>
  <div class="p2-score">${p.score == null ? "N/A" : pct}<span class="muted">/100</span> ${trendArrow(p.trend)}</div>
  ${p.driver ? `<div class="p2-drv muted">${esc(p.driver)}</div>` : ""}
</div>`;
    })
    .join("")}</div>`;
}

export interface StackSegment {
  label: string;
  /** Percent of the whole, 0..100. */
  pct: number;
  tone: Tone | "gray";
}

/** Part-to-whole bar with a legend. */
export function stackBar(segments: StackSegment[]): string {
  const col = (t: Tone | "gray") => (t === "gray" ? "var(--gray)" : TONE_VAR[t]);
  const segs = segments
    .filter((s) => s.pct > 0)
    .map((s) => `<div class="stack-seg" style="width:${s.pct}%;background:${col(s.tone)}">${s.pct >= 10 ? `<span class="stack-label">${s.pct.toFixed(0)}%</span>` : ""}</div>`)
    .join("");
  const legend = segments.map((s) => `<span><i style="background:${col(s.tone)}"></i>${esc(s.label)} · ${s.pct.toFixed(1)}%</span>`).join("");
  return `<div class="stack-bar">${segs}</div><div class="stack-legend">${legend}</div>`;
}

export interface RankedBar {
  label: string;
  value: number;
  /** Right-hand text, e.g. "$4,120 · 6v". Defaults to the value. */
  display?: string;
  tag?: string;
  tone?: Tone;
}

/** Horizontal ranked bars, scaled to the largest value. */
export function rankedBars(rows: RankedBar[], opts: { max?: number } = {}): string {
  const max = opts.max ?? Math.max(1, ...rows.map((r) => r.value));
  return `<div class="cbars">${rows
    .map(
      (r) => `<div class="cbar-row">
  <div class="cbar-label">${esc(r.label)}${r.tag ? ` <span class="tag">${esc(r.tag)}</span>` : ""}</div>
  <div class="cbar-track"><div class="cbar-fill" style="width:${Math.max(2, (100 * r.value) / max).toFixed(1)}%;background:${TONE_VAR[r.tone ?? "accent"]}"></div></div>
  <div class="cbar-val">${esc(r.display ?? String(r.value))}</div>
</div>`,
    )
    .join("")}</div>`;
}

// --------------------------------------------------------------------------- //
// Lever bars: each lever as a share of the norm, with the 100% reference line
// --------------------------------------------------------------------------- //

export interface Lever {
  label: string;
  /** Percent of the norm, e.g. 128 = 128% of the cohort median. */
  pct: number;
  tone: Tone;
  /** Short status word after the label: "ahead", "far behind". */
  status?: string;
}

export function leverBars(levers: Lever[], opts: { legend?: Array<{ label: string; tone: Tone }>; normLabel?: string } = {}): string {
  const biggest = Math.max(100, ...levers.map((l) => l.pct));
  // the smallest 100-step axis that keeps the longest bar at or under 90% of the track
  let axisMax = 200;
  while (biggest / axisMax > 0.9 && axisMax < 100000) axisMax += 100;
  const w = (p: number) => Math.min(100, (p / axisMax) * 100).toFixed(2);
  const legend = opts.legend ?? [
    { label: "Ahead", tone: "good" },
    { label: "Behind", tone: "warn" },
    { label: "Far behind", tone: "bad" },
  ];
  const ticks: string[] = [];
  // a tick every 100% until the axis is long; then the smallest round step that keeps it to 8 ticks
  const tickStep = [100, 200, 500, 1000, 2000, 5000, 10000].find((st) => axisMax / st <= 8) ?? 20000;
  for (let t = tickStep; t <= axisMax; t += tickStep) ticks.push(`<span style="left:${((t / axisMax) * 100).toFixed(2)}%">${t}%</span>`);
  return `<div class="panel">
<div class="legend-row">${legend.map((l) => `<span><span class="sw" style="background:${TONE_VAR[l.tone]}"></span>${esc(l.label)}</span>`).join("")}<span class="legend-note">${esc(opts.normLabel ?? "Dashed line = norm (100%)")}</span></div>
<div class="levers" role="img">
  <div class="refline" style="left:calc(170px + 14px + (100% - 184px) * ${(100 / axisMax).toFixed(4)})"></div>
  ${levers
    .map(
      (l) => `<div class="lever"><div class="lname">${esc(l.label)}${l.status ? `: ${esc(l.status)}` : ""}</div>
  <div class="track"><div class="fill" style="width:${w(l.pct)}%;background:${TONE_VAR[l.tone]}"></div><div class="val" style="left:calc(${w(l.pct)}% + 10px)">${l.pct.toLocaleString()}%</div></div></div>`,
    )
    .join("")}
</div>
<div class="lever-axis"><div></div><div class="ticks"><span style="left:0%">0%</span>${ticks.join("")}</div></div>
</div>`;
}

// --------------------------------------------------------------------------- //
// Trajectory: weekly bars on the left axis, a line on the right axis
// --------------------------------------------------------------------------- //

export interface TrajectoryPoint {
  label: string;
  bar: number;
  line?: number | null;
}

export interface TrajectoryOpts {
  points: TrajectoryPoint[];
  barLabel: string;
  lineLabel?: string;
  /** Formatter for the left axis, e.g. money. */
  fmtBar?: (n: number) => string;
  fmtLine?: (n: number) => string;
  /** Right-hand legend note, e.g. "Proven peak: week of Sep 13". */
  note?: string;
}

export function trajectory(o: TrajectoryOpts): string {
  const W = 800, H = 262, L = 55, Rr = 755, TOP = 20, BASE = 225;
  const n = o.points.length;
  const fmtB = o.fmtBar ?? ((x: number) => x.toLocaleString());
  const fmtL = o.fmtLine ?? ((x: number) => x.toLocaleString());
  const maxB = Math.max(1, ...o.points.map((p) => p.bar));
  const lines = o.points.map((p) => p.line).filter((v): v is number => typeof v === "number");
  const hasLine = lines.length > 0 && !!o.lineLabel;
  const maxL = Math.max(1, ...lines);
  const nice = (m: number) => {
    const p = Math.pow(10, Math.floor(Math.log10(m)));
    const f = m / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  };
  const topB = nice(maxB), topL = nice(maxL);
  const slot = (Rr - L) / Math.max(1, n);
  const bw = Math.min(46, slot * 0.6);
  const yB = (v: number) => BASE - ((BASE - TOP) * v) / topB;
  const yL = (v: number) => BASE - ((BASE - TOP) * v) / topL;
  let s = "";
  for (let i = 0; i <= 4; i++) {
    const y = BASE - ((BASE - TOP) * i) / 4;
    s += `<line x1="${L}" x2="${Rr}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" style="stroke:var(--line)" stroke-width="1"/>`;
    s += `<text x="${L - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" style="fill:var(--muted);font-family:var(--font-mono)">${esc(fmtB((topB * i) / 4))}</text>`;
    if (hasLine) s += `<text x="${Rr + 8}" y="${(y + 4).toFixed(1)}" font-size="11" style="fill:var(--muted);font-family:var(--font-mono)">${esc(fmtL((topL * i) / 4))}</text>`;
  }
  o.points.forEach((p, i) => {
    const cx = L + slot * i + slot / 2;
    s += `<rect x="${(cx - bw / 2).toFixed(1)}" y="${yB(p.bar).toFixed(1)}" width="${bw.toFixed(1)}" height="${(BASE - yB(p.bar)).toFixed(1)}" style="fill:var(--clay)"/>`;
    s += `<text x="${cx.toFixed(1)}" y="${BASE + 20}" text-anchor="middle" font-size="11" style="fill:var(--slate);font-family:var(--font-mono)">${esc(p.label)}</text>`;
  });
  if (hasLine) {
    const pts = o.points.map((p, i) => (typeof p.line === "number" ? `${(L + slot * i + slot / 2).toFixed(1)},${yL(p.line).toFixed(1)}` : null)).filter(Boolean);
    s += `<polyline points="${pts.join(" ")}" fill="none" style="stroke:var(--red)" stroke-width="3" stroke-linejoin="round"/>`;
    o.points.forEach((p, i) => {
      if (typeof p.line !== "number") return;
      s += `<circle cx="${(L + slot * i + slot / 2).toFixed(1)}" cy="${yL(p.line).toFixed(1)}" r="5" style="fill:var(--red)"/>`;
    });
  }
  const legend = `<div class="legend-row"><span><span class="sw" style="background:var(--clay)"></span>${esc(o.barLabel)}</span>${hasLine ? `<span><span class="sw" style="background:var(--red)"></span>${esc(o.lineLabel!)}</span>` : ""}${o.note ? `<span class="legend-note">${esc(o.note)}</span>` : ""}</div>`;
  return `<div class="panel">${legend}<div class="svgwrap"><svg viewBox="0 0 ${W} ${H}" role="img">${s}</svg></div></div>`;
}

// --------------------------------------------------------------------------- //
// Cards
// --------------------------------------------------------------------------- //

export interface VerdictCount {
  count: number | string;
  label: string;
  desc: string;
  tone: Tone;
}

/** Four-up verdict matrix: one count per call. */
export function verdictMatrix(cells: VerdictCount[]): string {
  return `<div class="matrix">${cells
    .map((c) => `<div class="mq" style="background:${TINT_VAR[c.tone]}"><div class="qn">${esc(c.count)}</div><div class="ql" style="color:${TONE_VAR[c.tone]}">${esc(c.label)}</div><div class="qd">${esc(c.desc)}</div></div>`)
    .join("")}</div>`;
}

export interface ScoreTile {
  label: string;
  value: string;
  sub?: string;
  chip?: string;
  tone: Tone;
}

/** Scorecard tiles with a status chip: the gap-analysis four-up. */
export function scoreTiles(tiles: ScoreTile[]): string {
  return `<div class="stiles">${tiles
    .map((t) => `<div class="stile"><div class="lbl">${esc(t.label)}</div><div class="num" style="color:${TONE_VAR[t.tone]}">${esc(t.value)}</div>${t.sub ? `<div class="pct">${esc(t.sub)}</div>` : ""}${t.chip ? `<span class="chip" style="background:${TINT_VAR[t.tone]};color:${TONE_VAR[t.tone]}">${esc(t.chip)}</span>` : ""}</div>`)
    .join("")}</div>`;
}

export interface PeerCard {
  name: string;
  /** Inline stat row: value + unit, 3 or 4 of them. */
  stats: Array<{ value: string; unit: string }>;
  /** One paragraph on the peer's own performance. */
  read: string;
}

export function peerCards(peers: PeerCard[]): string {
  return `<div class="psnap-grid">${peers
    .map((p) => `<div class="psnap"><p class="pname">${esc(p.name)}</p><div class="pstats">${p.stats.map((s) => `<span><b>${esc(s.value)}</b> ${esc(s.unit)}</span>`).join("")}</div><p class="pread">${esc(p.read)}</p></div>`)
    .join("")}</div>`;
}

export interface StrategyCard {
  title: string;
  chip?: string;
  chipTone?: Tone;
  gap: string;
  todo: string;
}

/** Two-up "what to do about each lever" cards. */
export function strategyCards(cards: StrategyCard[]): string {
  return `<div class="strat">${cards
    .map((c) => `<div class="scard"><div class="head"><h3>${esc(c.title)}</h3>${c.chip ? `<span class="chip" style="background:${TINT_VAR[c.chipTone ?? "ink"]};color:${TONE_VAR[c.chipTone ?? "ink"]}">${esc(c.chip)}</span>` : ""}</div><p class="gap">${esc(c.gap)}</p><p class="todo-lbl">What to do</p><p class="todo">${esc(c.todo)}</p></div>`)
    .join("")}</div>`;
}

export interface Step {
  title: string;
  desc: string;
  tag?: string;
  tone?: Tone;
}

/** Numbered step cards: where to start, ranked. */
export function stepCards(steps: Step[]): string {
  return `<div class="steps">${steps
    .map((s, i) => `<div class="step"><div class="n" style="background:${TONE_VAR[s.tone ?? "accent"]}">${i + 1}</div><div><p class="t">${esc(s.title)}${s.tag ? ` <span class="tag">${esc(s.tag)}</span>` : ""}</p><p class="d">${esc(s.desc)}</p></div></div>`)
    .join("")}</div>`;
}

/** Numbered fix rows: the ⚡ immediate fixes list. */
export function fixList(fixes: Array<{ title: string; body: string }>): string {
  return `<div class="fixes">${fixes.map((f, i) => `<div class="fix2"><div class="num">${i + 1}</div><div><b>${esc(f.title)}.</b> ${esc(f.body)}</div></div>`).join("")}</div>`;
}

export interface Gain {
  gain: string;
  title: string;
  play: string;
  meta?: string;
}

/** Optimization key rows: +pts, title, play, where it lands. */
export function gainList(gains: Gain[]): string {
  return `<div class="gains">${gains.map((g) => `<div class="lever2"><div class="okey-gain">${esc(g.gain)}</div><div><b>${esc(g.title)}</b><div class="okey-play">${esc(g.play)}</div>${g.meta ? `<div class="muted">${esc(g.meta)}</div>` : ""}</div></div>`).join("")}</div>`;
}

export interface PriorityCard {
  eyebrow: string;
  title: string;
  ref?: string;
  found: string;
  /** The italic insight band. */
  insight?: string;
  todo: string[];
  impact?: 1 | 2 | 3;
  effort?: 1 | 2 | 3;
  tone: Tone;
}

/** The diagnostic leak card: found, insight, what to do, impact and effort dots. */
export function priorityCards(cards: PriorityCard[]): string {
  const dots = (n: number | undefined, tone: Tone) => (n == null ? "" : [1, 2, 3].map((i) => `<i class="pd${i <= n ? " on" : ""}" style="${i <= n ? `background:${TONE_VAR[tone]}` : ""}"></i>`).join(""));
  return `<div class="prios">${cards
    .map(
      (c) => `<div class="prio" style="border-left-color:${TONE_VAR[c.tone]}">
  <div class="eyebrow-sm">${esc(c.eyebrow)}</div>
  <h3>${esc(c.title)}${c.ref ? ` <span class="ref">(${esc(c.ref)})</span>` : ""}</h3>
  <p class="found"><b>What we found:</b> ${esc(c.found)}</p>
  ${c.insight ? `<div class="insight">${esc(c.insight)}</div>` : ""}
  <div class="todo-lbl">What to do</div>
  <ul>${c.todo.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
  ${c.impact != null || c.effort != null ? `<div class="ie">${c.impact != null ? `<span>Impact ${dots(c.impact, c.tone)}</span>` : ""}${c.effort != null ? `<span>Effort ${dots(c.effort, "warn")}</span>` : ""}</div>` : ""}
</div>`,
    )
    .join("")}</div>`;
}

export interface PatternCard {
  eyebrow: string;
  title: string;
  body: string;
  /** The italic "why this pattern matters" line. */
  why?: string;
  todo: string[];
}

/** Compound-finding cards: a pattern across several leaks. */
export function patternCards(cards: PatternCard[]): string {
  return `<div class="patterns">${cards
    .map(
      (c) => `<div class="pattern">
  <span class="chip chip-warn">${esc(c.eyebrow)}</span>
  <h3>${esc(c.title)}</h3>
  <p>${esc(c.body)}</p>
  ${c.why ? `<p class="why">${esc(c.why)}</p>` : ""}
  <div class="todo-lbl">What to do</div>
  <ul>${c.todo.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
</div>`,
    )
    .join("")}</div>`;
}

/** A bordered prose card: the thesis, a summary, a read. `html` may carry inline markup. */
export const proseCard = (html: string): string => `<div class="card summary">${html}</div>`;

/** A two-column card frame: left and right markup, e.g. pillars beside the optimization key. */
export const frame2 = (leftTitle: string, left: string, rightTitle: string, right: string, rightLead?: string): string =>
  `<div class="frame2"><div class="f2-grid"><div><h3 class="f2-h">${esc(leftTitle)}</h3>${left}</div><div><h3 class="f2-h">${esc(rightTitle)}</h3>${rightLead ? `<div class="muted f2-lead">${esc(rightLead)}</div>` : ""}${right}</div></div></div>`;

// --------------------------------------------------------------------------- //
// CSS for everything above. Skin B anatomy; tokens only.
// --------------------------------------------------------------------------- //

export function chartCss(): string {
  return `/* charts and cards */
.cite{font-family:var(--font-mono);font-style:italic;font-size:12px;line-height:1.45;color:var(--slate);margin-top:4px}
.cite::before{content:"\\21B3  ";font-style:normal}
.dot{display:inline-block;width:10px;height:10px;margin-right:6px;vertical-align:middle}
.ptrend{font-size:14px;margin-left:6px;font-weight:900}
.radar{text-align:center}
.rlegend{display:flex;gap:20px;font-size:13px;color:var(--muted);justify-content:center;margin-top:-2px}
.rlegend i{display:inline-block;width:22px;border-top:3.5px solid var(--clay);margin-right:6px;vertical-align:middle}
.rlegend .ref i{border-top:3.5px dashed var(--muted)}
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
.overview .ov-k{font-size:9.5px;font-weight:900;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);margin-top:9px}
.overview .ov-b{font-size:12px;line-height:1.5;margin-top:3px}
.overview ul{margin:3px 0 0;padding-left:16px}
.overview li{margin-bottom:3px}
.p2-row{display:grid;grid-template-columns:126px 1fr 76px;gap:8px;align-items:center;padding:6px 0 0;border-top:2px solid var(--ink)}
.p2-drv{grid-column:1/-1;font-size:10.5px;padding-bottom:5px}
.p2-name{font-weight:800;font-size:12.5px;white-space:nowrap}
.p2-bar{height:12px;background:var(--card);overflow:hidden;border:2px solid var(--ink)}
.p2-bar div{height:100%}
.p2-score{font-family:var(--font-heading);font-weight:900;font-size:14px;text-align:right;white-space:nowrap}
.stack-bar{display:flex;height:26px;overflow:hidden;gap:2px;background:var(--line);border:2px solid var(--ink)}
.stack-seg{display:flex;align-items:center;justify-content:center;min-width:0}
.stack-label{color:#fff;font-size:11px;font-weight:800}
.stack-legend{display:flex;gap:16px;flex-wrap:wrap;margin-top:9px;font-size:11.5px}
.stack-legend i{display:inline-block;width:10px;height:10px;margin-right:5px;vertical-align:middle}
.cbar-row{display:grid;grid-template-columns:130px 1fr auto;gap:8px;align-items:center;margin:7px 0}
.cbar-label{font-size:11.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cbar-track{height:16px;background:var(--surface-alt);overflow:hidden;border:2px solid var(--ink)}
.cbar-fill{height:100%;min-width:6px}
.cbar-val{font-size:11px;font-weight:800;white-space:nowrap;font-variant-numeric:tabular-nums}
.panel{background:var(--card);border:3px solid var(--ink);box-shadow:5px 5px 0 var(--ink);padding:20px 26px 22px;margin:12px 0}
.legend-row{display:flex;gap:18px;flex-wrap:wrap;font-family:var(--font-mono);font-size:11.5px;color:var(--slate);margin-bottom:14px;align-items:center}
.legend-row .sw{display:inline-block;width:12px;height:12px;margin-right:6px;vertical-align:-1px;border:1px solid var(--ink)}
.legend-row .legend-note{margin-left:auto;color:var(--muted)}
.levers{display:flex;flex-direction:column;gap:12px;position:relative}
.lever{display:grid;grid-template-columns:170px 1fr;align-items:center;gap:14px}
.lever .lname{font-size:13px;font-weight:600;text-align:right;line-height:1.25}
.lever .track{position:relative;height:28px;background:var(--paper);border:2px solid var(--ink)}
.lever .fill{position:absolute;left:0;top:0;bottom:0;border-right:2px solid var(--ink)}
.lever .val{position:absolute;top:50%;transform:translateY(-50%);font-family:var(--font-mono);font-size:12px;color:var(--ink);white-space:nowrap;font-weight:700}
.levers .refline{position:absolute;top:-4px;bottom:-4px;border-left:2px dashed var(--ink);opacity:.5;z-index:2;pointer-events:none}
.lever-axis{position:relative;height:18px;margin-top:8px;display:grid;grid-template-columns:170px 1fr;gap:14px}
.lever-axis .ticks{position:relative;font-family:var(--font-mono);font-size:10.5px;color:var(--muted)}
.lever-axis .ticks span{position:absolute;transform:translateX(-50%);top:0}
.svgwrap svg{width:100%;height:auto;display:block}
.stiles{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin:14px 0}
.stile{background:var(--card);border:3px solid var(--ink);box-shadow:5px 5px 0 var(--ink);padding:16px 15px}
.stile .lbl{font-size:12px;color:var(--slate);line-height:1.3;min-height:32px}
.stile .num{font-family:var(--font-mono);font-size:26px;font-weight:700;margin-top:6px;letter-spacing:-.01em}
.stile .pct{font-family:var(--font-mono);font-size:11px;color:var(--muted);margin:4px 0 10px}
.stile .chip{border:2px solid var(--ink)}
.psnap-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:14px 0}
.psnap{background:var(--card);border:3px solid var(--ink);box-shadow:5px 5px 0 var(--ink);padding:16px 18px}
.psnap .pname{font-family:var(--font-mono);font-weight:700;font-size:14px;margin:0 0 6px}
.psnap .pstats{display:flex;gap:14px;flex-wrap:wrap;font-family:var(--font-mono);font-size:11.5px;color:var(--muted);padding-bottom:8px;border-bottom:2px solid var(--ink);margin-bottom:8px}
.psnap .pstats b{color:var(--ink)}
.psnap .pread{font-size:12.5px;line-height:1.55;color:var(--slate);margin:0}
.strat{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:14px 0}
.scard{background:var(--card);border:3px solid var(--ink);box-shadow:5px 5px 0 var(--ink);padding:16px 18px}
.scard .head{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:8px}
.scard h3{margin:0;font-size:17px}
.scard .chip{border:2px solid var(--ink)}
.scard .gap{font-size:13px;line-height:1.55;color:var(--slate);margin:0 0 10px}
.todo-lbl{font-size:9.5px;font-weight:900;text-transform:uppercase;letter-spacing:.08em;color:var(--muted);margin:6px 0 4px}
.scard .todo{font-size:13px;line-height:1.55;margin:0}
.steps{display:flex;flex-direction:column;gap:10px;margin:14px 0}
.step{display:grid;grid-template-columns:40px 1fr;gap:14px;align-items:start;background:var(--card);border:3px solid var(--ink);box-shadow:5px 5px 0 var(--ink);padding:14px 16px}
.step .n{width:34px;height:34px;color:#fff;font-family:var(--font-heading);font-weight:900;font-size:17px;display:flex;align-items:center;justify-content:center;border:2px solid var(--ink)}
.step .t{font-weight:800;font-size:14px;margin:0 0 3px}
.step .d{font-size:12.5px;line-height:1.5;color:var(--slate);margin:0}
.fix2{display:grid;grid-template-columns:22px 1fr;gap:8px;font-size:11.5px;line-height:1.45;padding:6px 0;border-top:2px solid var(--ink)}
.fix2 .num{width:18px;height:18px;background:var(--ink);color:#fff;font-weight:900;font-size:10.5px;display:flex;align-items:center;justify-content:center;margin-top:1px}
.lever2{display:grid;grid-template-columns:52px 1fr;gap:10px;padding:6px 0;border-top:2px solid var(--ink);font-size:11.5px}
.okey-gain{font-family:var(--font-heading);font-size:20px;font-weight:900;color:var(--green);white-space:nowrap}
.okey-play{margin:2px 0}
.frame2{background:var(--surface-alt);border:3px solid var(--ink);box-shadow:5px 5px 0 var(--ink);padding:20px 24px 18px;margin:14px 0}
.f2-grid{display:grid;grid-template-columns:1fr 1.08fr;gap:26px}
.f2-h{font-family:var(--font-heading);font-size:17px;font-weight:900;margin:0 0 8px}
.f2-lead{margin-bottom:2px;line-height:1.45}
.summary{font-size:13.5px;line-height:1.6}
.prios{display:flex;flex-direction:column;gap:14px;margin:14px 0}
.prio{background:var(--card);border:3px solid var(--ink);border-left-width:8px;box-shadow:5px 5px 0 var(--ink);padding:16px 20px}
.eyebrow-sm{font-size:10px;font-weight:900;text-transform:uppercase;letter-spacing:.1em;color:var(--muted)}
.prio h3{font-size:19px;margin:6px 0 8px}
.prio h3 .ref{font-family:var(--font-mono);font-size:11px;font-weight:500;color:var(--muted)}
.prio .found{font-size:13px;margin:0 0 8px}
.prio .insight{background:var(--clay-tint);border:2px solid var(--ink);padding:10px 12px;font-size:12.5px;font-style:italic;line-height:1.5;margin:0 0 8px}
.prio ul{margin:0;padding-left:18px;font-size:12.5px;line-height:1.55}
.prio .ie{display:flex;gap:20px;margin-top:10px;padding-top:8px;border-top:2px solid var(--ink);font-size:10px;font-weight:900;text-transform:uppercase;letter-spacing:.08em;color:var(--muted)}
.pd{display:inline-block;width:8px;height:8px;border:1.5px solid var(--ink);margin-left:3px;vertical-align:middle;background:var(--card)}
.patterns{display:flex;flex-direction:column;gap:14px;margin:14px 0}
.pattern{background:var(--amber-tint);border:3px solid var(--ink);box-shadow:5px 5px 0 var(--ink);padding:16px 20px}
.pattern h3{font-family:var(--font-body);font-size:15px;font-weight:800;margin:8px 0 6px}
.pattern p{font-size:12.5px;line-height:1.55;margin:0 0 6px}
.pattern .why{font-style:italic;color:var(--slate)}
.pattern ul{margin:0;padding-left:18px;font-size:12.5px;line-height:1.55}
@media(max-width:860px){.main,.f2-grid,.strat,.psnap-grid{grid-template-columns:1fr}.stiles{grid-template-columns:repeat(2,1fr)}.lever,.lever-axis{grid-template-columns:110px 1fr}.levers .refline{left:calc(110px + 14px + (100% - 124px) * .5)}}
@media print{.scorepanel,.panel,.stile,.psnap,.scard,.step,.prio,.pattern,.frame2{box-shadow:none;break-inside:avoid}}`;
}
