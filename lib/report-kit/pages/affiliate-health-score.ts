/**
 * Page: Affiliate health score. Skin B.
 *
 * Radar hero with the 0..100 index, band and trend; four KPI tiles; pillars
 * beside the optimization key; pillar detail; what's causing what; where the
 * GMV concentrates and who carries the program. Ported from the
 * Employee-Sandbox scorecard (2026-09-24).
 */
import type { Page } from "../kit/page.ts";
import {
  banner, dot, esc, fixList, frame2, gainList, hero, houseDocument, kpiRow, kpiTile, numberedH2,
  pillarRows, radar, rankedBars, scorePanel, stackBar, toneOfScore, trendArrow, type Tone,
} from "../kit/index.ts";
import { deltaPct, fmt, money } from "../kit/format.ts";

export interface HealthMetric {
  label: string;
  display: string;
  score: number | null;
  basis: string;
}

export interface HealthPillar {
  name: string;
  weight: number;
  score: number | null;
  trend: number | null;
  metrics: HealthMetric[];
}

export interface HealthCausal {
  name: string;
  score: number | null;
  trend: number | null;
  cause: string;
  why: string;
  fix: string;
}

export interface HealthCreator {
  handle: string;
  gmv: number;
  videos: number | null;
  fast: boolean;
}

export interface HealthScoreData {
  brand: string;
  window: { from: string; to: string; days: number };
  generatedAt: string;
  basis: string;
  sps?: number;
  index: number;
  grade: string;
  trend: number | null;
  fragile: boolean;
  floorRule: boolean;
  trajectory: Array<{ label: string; index: number | null }>;
  leaks: Array<{ label: string; display: string; score: number }>;
  fixes: Array<{ title: string; body: string }>;
  summary: string;
  caveats: string[];
  kpis: Array<{ label: string; value: string; delta: number | null; note?: string }>;
  pillars: HealthPillar[];
  levers: Array<{ title: string; play: string; pillar: string; metric: string; current: number; gain: number }>;
  diagnosis: HealthCausal[];
  concentration?: { top3Share: number; top10Share: number; midTierDepth: number };
  topCreators: HealthCreator[];
  upAndComers: HealthCreator[];
  footerBasis: string;
}

const EXTRA_CSS = `
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.pillar-head{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px}
.pillar-name{font-weight:800;font-size:14px}
.pillar-score{font-family:var(--font-heading);font-weight:900;font-size:18px}
.bar-track{height:16px;overflow:hidden;position:relative;border:2px solid var(--ink)}
.bar-fill{height:100%}
.metric-list{margin-top:10px;display:flex;flex-direction:column;gap:5px}
.metric-row{display:grid;grid-template-columns:minmax(140px,1.3fr) auto 1fr;gap:8px;align-items:baseline;font-size:12px;padding:4px 0;border-bottom:2px solid var(--surface-alt)}
.metric-row:last-child{border-bottom:none}
.metric-val{font-weight:800;white-space:nowrap;text-align:right;font-variant-numeric:tabular-nums}
.metric-basis{font-size:10.5px}
.mpts{font-size:10px;font-weight:800}
.diag{background:var(--card);border:3px solid var(--ink);box-shadow:5px 5px 0 var(--ink);padding:14px 16px;margin:0}
.diag-head{display:flex;align-items:baseline;gap:8px;font-size:14px;margin-bottom:8px}
.diag-row{display:grid;grid-template-columns:86px 1fr;gap:10px;font-size:12px;line-height:1.55;padding:6px 0;border-top:2px solid var(--surface-alt)}
.diag-k{font-size:9.5px;font-weight:900;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);padding-top:2px}
.kpi .delta{display:block}
@media(max-width:680px){.grid2{grid-template-columns:1fr}.metric-row{grid-template-columns:1fr auto}.metric-basis{grid-column:1/-1}}
@media print{.diag{box-shadow:none;break-inside:avoid}}`;

const page: Page<HealthScoreData> = {
  name: "affiliate-health-score",
  description: "Whole-program health grade: five pillars vs the shop's own trailing baseline, radar hero, immediate fixes, optimization key, pillar detail, causal breakout, concentration.",
  skin: "B",
  shape: {
    brand: "string",
    window: { from: "string", to: "string", days: "number" },
    generatedAt: "string",
    basis: "string",
    sps: "number?",
    index: "number",
    grade: "string",
    trend: "number?",
    fragile: "boolean",
    floorRule: "boolean",
    trajectory: [{ label: "string", index: "number?" }],
    leaks: [{ label: "string", display: "string", score: "number" }],
    fixes: [{ title: "string", body: "string" }],
    summary: "string",
    caveats: ["string"],
    kpis: [{ label: "string", value: "string", delta: "number?", note: "string?" }],
    pillars: [{ name: "string", weight: "number", score: "number?", trend: "number?", metrics: [{ label: "string", display: "string", score: "number?", basis: "string" }] }],
    levers: [{ title: "string", play: "string", pillar: "string", metric: "string", current: "number", gain: "number" }],
    diagnosis: [{ name: "string", score: "number?", trend: "number?", cause: "string", why: "string", fix: "string" }],
    concentration: { "?": "boolean?", top3Share: "number", top10Share: "number", midTierDepth: "number" },
    topCreators: [{ handle: "string", gmv: "number", videos: "number?", fast: "boolean" }],
    upAndComers: [{ handle: "string", gmv: "number", videos: "number?", fast: "boolean" }],
    footerBasis: "string",
  },
  example: {
    brand: "Example Brand",
    window: { from: "2026-08-24", to: "2026-09-22", days: 30 },
    generatedAt: "2026-09-23",
    basis: "graded vs the shop's own trailing 3 windows",
    sps: 4.3,
    index: 36,
    grade: "Critical",
    trend: -39,
    fragile: false,
    floorRule: true,
    trajectory: [
      { label: "06-24", index: null },
      { label: "07-24", index: 43 },
      { label: "08-23", index: 58 },
      { label: "09-22", index: 36 },
    ],
    leaks: [
      { label: "Active creators vs baseline", display: "475 · 43% of norm", score: 0 },
      { label: "First-time posters vs baseline", display: "180 · 33% of norm", score: 0 },
      { label: "Sample throughput vs baseline", display: "123 · 17% of norm", score: 0 },
    ],
    fixes: [
      { title: "Refill the top of the creator funnel", body: "475 active creators this window (vs about 1,100 norm) with 180 first-time posters. New-creator supply is the input every other pillar consumes: keep outreach volume ahead of the norm." },
      { title: "Keep the sample engine at pace", body: "Deliveries run at 17% of the trailing norm (123 vs about 714), on 1,102 requests. Clear the approval queue weekly; ignore the flattering GMV-per-sample ratio, it rises when deliveries fall." },
      { title: "Rebuild briefs from the top-converting videos", body: "GMV per video ran $105 to $13 across 4 windows and sale-rate is 15.6% vs a 23.7% norm. 1,051 videos posted this window: reverse-engineer the top GMV earners into the next brief." },
      { title: "Re-activate one-video creators", body: "912 creators stopped after one post (644 posted and earned $0). A second-video nudge with their proven product is the cheapest GMV available." },
    ],
    summary: "Graded against the shop's own trailing 3 windows, not industry numbers. Strongest: Retention 67, creator output (2.21 videos/creator vs its norm). Weakest: Acquisition 0, creator supply (475 actives, 180 first-timers). Structurally the program reads deep (Concentration 83: top-10 creators hold 35% of GMV, top SKU 31%). Trend falling fast.",
    caveats: [],
    kpis: [
      { label: "Affiliate GMV (30d)", value: "$257,589", delta: -63.5 },
      { label: "Samples delivered", value: "123", delta: -36.6 },
      { label: "First-time posters", value: "180", delta: -55.1 },
      { label: "Fast-growing creators", value: "898", delta: null, note: "3,123 active w/ GMV" },
    ],
    pillars: [
      { name: "Acquisition", weight: 20, score: 0, trend: -34, metrics: [
        { label: "Active creators vs baseline", display: "475 · 43% of norm", score: 0, basis: "3-window baseline 1,100" },
        { label: "First-time posters vs baseline", display: "180 · 33% of norm", score: 0, basis: "3-window baseline 543 · 37.9% of actives are new" },
      ] },
      { name: "Activation", weight: 25, score: 15, trend: -77, metrics: [
        { label: "Sample throughput vs baseline", display: "123 · 17% of norm", score: 0, basis: "3-window baseline 714" },
        { label: "Sample demand vs baseline", display: "1,102 requests · 73% of norm", score: 31, basis: "3-window baseline 1,508" },
        { label: "GMV per delivered sample", display: "$2,094", score: null, basis: "context only: derived ratio (GMV ÷ samples); rises mechanically when deliveries fall" },
      ] },
      { name: "Efficiency", weight: 20, score: 32, trend: -41, metrics: [
        { label: "GMV per video vs baseline", display: "$13 · 13% of norm", score: 0, basis: "3-window baseline $105" },
        { label: "Sale rate", display: "15.6%", score: 46, basis: "norm 23.7%" },
        { label: "Videos with sales", display: "1,051 · 88% of norm", score: 61, basis: "3-window baseline 1,190" },
      ] },
      { name: "Retention", weight: 20, score: 67, trend: -3, metrics: [
        { label: "Content velocity vs baseline", display: "2.21 videos/creator · 98% of norm", score: 67, basis: "3-window baseline 2.26" },
        { label: "Repeat posters", display: "38%", score: 66, basis: "creators with 2+ videos in window" },
      ] },
      { name: "Concentration", weight: 15, score: 83, trend: 0, metrics: [
        { label: "Top-SKU GMV share", display: "31.4%", score: 74, basis: "top product of 12 selling" },
        { label: "Top-10 creator GMV share", display: "35.0%", score: 87, basis: "of 3,123 creators with GMV" },
        { label: "Key-man (top 1) share", display: "9.2%", score: 89, basis: "single largest creator" },
      ] },
    ],
    levers: [
      { title: "Clear the sample queue", play: "Hold a 48-hour approval SLA and batch-ship weekly so deliveries never queue-stall.", pillar: "Activation", metric: "Sample throughput vs baseline", current: 0, gain: 12.5 },
      { title: "Scale creator outreach", play: "Raise weekly outreach and target-collab invites until actives clear the norm. Supply leads every other pillar by a window.", pillar: "Acquisition", metric: "Active creators vs baseline", current: 0, gain: 10.0 },
      { title: "Open the top of funnel", play: "Widen open-collab and auto-approve tiers for proven categories so new faces post in week one.", pillar: "Acquisition", metric: "First-time posters vs baseline", current: 0, gain: 10.0 },
      { title: "Stoke sample demand", play: "Refresh the sample offer on the hero SKU and re-pitch dormant applicants to keep requests above norm.", pillar: "Activation", metric: "Sample demand vs baseline", current: 31, gain: 8.7 },
      { title: "Rebuild the brief", play: "Reverse-engineer the top GMV earners this window into the next brief and retire diluted angles.", pillar: "Efficiency", metric: "GMV per video vs baseline", current: 0, gain: 6.7 },
      { title: "Get the second video", play: "Nudge every one-video creator for a second post with their proven product. Repeat posts cost no sample and no outreach.", pillar: "Retention", metric: "Content velocity vs baseline", current: 67, gain: 6.6 },
      { title: "Diversify the SKU mix", play: "Seed samples for the #2 and #3 SKUs to proven creators so one product never carries the program.", pillar: "Concentration", metric: "Top-SKU GMV share", current: 74, gain: 4.1 },
      { title: "Develop the mid-tier", play: "Push rank 11-30 creators toward whale output with better briefs and priority samples.", pillar: "Concentration", metric: "Top-10 creator GMV share", current: 87, gain: 2.8 },
      { title: "Lift the sale rate", play: "Brief the product-in-hand demo and the price callout; the two attributes the sold videos share.", pillar: "Efficiency", metric: "Sale rate", current: 46, gain: 2.5 },
    ],
    diagnosis: [
      { name: "Acquisition", score: 0, trend: -34, cause: "Active creators fell to 475 against a trailing norm of about 1,100.", why: "Every downstream pillar is fed by new creators; a supply gap this window is a GMV gap next window.", fix: "Raise weekly outreach volume and target-collab invites until actives clear the norm." },
      { name: "Activation", score: 15, trend: -77, cause: "Sample throughput at 17% of norm on 73% of the usual demand.", why: "Requests are arriving and stalling in approval; creators who wait do not post.", fix: "48-hour approval SLA and a weekly batch ship." },
      { name: "Efficiency", score: 32, trend: -41, cause: "GMV per video slid from $105 to $13 over four windows.", why: "Volume held while conversion collapsed: the brief is diluted, not the roster.", fix: "Rebuild the brief from the top GMV earners this window." },
      { name: "Retention", score: 67, trend: -3, cause: "Content velocity holding at 98% of norm.", why: "The creators who stay are still producing; the leak is upstream of them.", fix: "Protect this: a second-video nudge to one-post creators." },
      { name: "Concentration", score: 83, trend: 0, cause: "Top-10 creators hold 35% of GMV, top SKU 31%.", why: "Deep enough that no single exit breaks the program.", fix: "Seed the #2 and #3 SKUs to keep it that way." },
    ],
    concentration: { top3Share: 18.4, top10Share: 35.0, midTierDepth: 65.0 },
    topCreators: [
      { handle: "@creator_one", gmv: 23700, videos: 14, fast: false },
      { handle: "@creator_two", gmv: 13100, videos: 9, fast: false },
      { handle: "@creator_three", gmv: 10600, videos: 22, fast: true },
      { handle: "@creator_four", gmv: 8900, videos: 6, fast: false },
      { handle: "@creator_five", gmv: 7200, videos: 11, fast: false },
    ],
    upAndComers: [
      { handle: "@creator_three", gmv: 10600, videos: 22, fast: true },
      { handle: "@creator_nine", gmv: 4100, videos: 7, fast: true },
      { handle: "@creator_twelve", gmv: 2900, videos: 5, fast: true },
    ],
    footerBasis: "Example data · windowed totals from the shop stats API · concentration and per-creator distributions from the affiliate and video timeseries (lifetime structure)",
  },
  render(d, doc) {
    const heroBlock = hero({
      eyebrow: "Affiliate program · Health score",
      title: "Affiliate Health Score",
      dek: "Where the program leaks, what it costs, and which fix returns the most: graded against this shop's own trailing baseline, not published benchmarks.",
      metaline: `<b>${esc(d.brand)}</b> &nbsp;·&nbsp; ${esc(d.window.from)} to ${esc(d.window.to)} (${d.window.days}d)${d.sps == null ? "" : ` &nbsp;·&nbsp; SPS ${d.sps}/5`} &nbsp;·&nbsp; ${esc(d.basis)}`,
    });

    const gradeTone: Tone = toneOfScore(d.index);
    const trendTone: Tone = d.trend == null ? "ink" : d.trend < -5 ? "bad" : d.trend > 5 ? "good" : "ink";
    const trendLabel = d.trend == null ? "Trend: structural" : `Trend ${d.trend >= 25 ? "▲▲" : d.trend >= 5 ? "▲" : d.trend <= -25 ? "▼▼" : d.trend <= -5 ? "▼" : "→"} ${d.trend > 0 ? "+" : ""}${d.trend.toFixed(0)}%/mo`;
    const toneStyle = (t: Tone) => `color:var(--${t === "good" ? "green" : t === "warn" ? "amber" : t === "bad" ? "red" : "ink"});font-weight:700`;
    const leaks = d.leaks.length
      ? `<ul>${d.leaks.map((l) => `<li><b>${esc(l.label)}</b>: ${esc(l.display)} <span style="${toneStyle(toneOfScore(l.score))}">(${Math.round(l.score)} pts)</span></li>`).join("")}</ul>`
      : `<p>No scored metric below 70: every pillar is at or above its own norm this window.</p>`;
    const keyFixes = d.levers.length
      ? `<ul>${d.levers.slice(0, 3).map((l) => `<li><b>${esc(l.title)}</b> <span style="${toneStyle("good")}">+${l.gain.toFixed(1)} pts</span>: ${esc(l.play)}</li>`).join("")}</ul>`
      : `<p>No meaningful headroom; hold the pace and watch the trend arrows.</p>`;
    const analysis = `<p>${esc(d.summary)}</p>${d.fragile ? `<p style="${toneStyle("bad")}">Fragile: concentration risk.</p>` : ""}${d.floorRule ? `<p style="font-weight:700">Floor rule active: a red pillar caps the grade at At Risk.</p>` : ""}`;

    const panel = scorePanel({
      left: radar(d.pillars.map((p) => ({ name: p.name, score: p.score }))),
      score: d.index,
      band: d.grade,
      bandTone: gradeTone,
      trend: { label: trendLabel, tone: trendTone },
      trail: d.trajectory.map((t) => ({ label: t.label, value: t.index })),
      blocks: [
        { label: "Key leaks", body: leaks },
        { label: "Key fixes", body: keyFixes },
        { label: "Analysis", body: analysis },
      ],
    });

    const caveat = d.caveats.length
      ? banner(`<span class="bh">Data-completeness caveat: read the grade with this in mind</span><ul style="margin:0;padding-left:18px">${d.caveats.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>`, "warn")
      : "";

    const kpis = kpiRow(d.kpis.map((k) => kpiTile({ label: k.label, value: esc(k.value), delta: k.delta == null ? "" : deltaPct(k.delta, "up", "MoM"), note: k.delta == null ? k.note : "" })));

    const weakest = (p: HealthPillar) => {
      const scored = p.metrics.filter((m) => m.score != null).sort((a, b) => a.score! - b.score!)[0];
      return scored ? `weakest input · ${scored.label}: ${scored.display}` : "structural";
    };
    const left = pillarRows(d.pillars.map((p) => ({ name: p.name, score: p.score, trend: p.trend, driver: weakest(p) }))) +
      (d.fixes.length ? `<h3 class="f2-h" style="margin-top:16px">⚡ Immediate fixes</h3>${fixList(d.fixes)}` : "");
    const right = d.levers.length
      ? gainList(d.levers.slice(0, 6).map((l) => ({ gain: `+${l.gain.toFixed(1)}`, title: l.title, play: l.play, meta: `${l.pillar} · ${l.metric} · currently ${l.current}/100` }))) +
        (d.levers.length > 6 ? `<div class="muted" style="margin-top:6px">+ ${d.levers.length - 6} smaller levers worth +${d.levers.slice(6).reduce((s, l) => s + l.gain, 0).toFixed(1)} pts combined.</div>` : "")
      : gainList([{ gain: "·", title: "No meaningful headroom", play: "Every scored metric is at or within noise of its ceiling this window." }]);
    const f2 = frame2(`The ${d.pillars.length} pillars`, left, "Optimization key", right, `+pts = what the Health Index gains if that one metric returns to a perfect 100 through the same scoring model. Gap to 100: ${100 - d.index} pts. A score counterfactual, not a GMV forecast.`);

    const pillarBlock = (p: HealthPillar) => {
      const tone = toneOfScore(p.score);
      const pct = p.score == null ? 0 : Math.round(p.score);
      return `<div class="card">
  <div class="pillar-head"><div class="pillar-name">${dot(tone)}${esc(p.name)}<span class="muted"> · weight ${p.weight}</span></div>
  <div class="pillar-score">${p.score == null ? "N/A" : pct}<span class="muted">/100</span> ${trendArrow(p.trend)}<span class="muted" style="font-size:10px"> ${p.trend == null ? "structural" : (p.trend > 0 ? "+" : "") + p.trend.toFixed(0) + "%/mo"}</span></div></div>
  <div class="bar-track" style="background:var(--${tone === "good" ? "green" : tone === "warn" ? "amber" : tone === "bad" ? "red" : "surface-alt"}-tint)">${p.score == null ? "" : `<div class="bar-fill" style="width:${pct}%;background:var(--${tone === "good" ? "green" : tone === "warn" ? "amber" : "red"})"></div>`}</div>
  <div class="metric-list">${p.metrics.map((m) => {
    const t = toneOfScore(m.score);
    return `<div class="metric-row"><div class="metric-label">${dot(t)}${esc(m.label)}</div><div class="metric-val">${esc(m.display)}${m.score == null ? "" : ` <span class="mpts" style="${toneStyle(t)}">· ${Math.round(m.score)} pts</span>`}</div><div class="metric-basis muted">${esc(m.basis)}</div></div>`;
  }).join("")}</div>
</div>`;
    };
    const s1 = `${numberedH2(1, "Pillar detail: every scored input")}
<div class="muted" style="margin-bottom:8px">Fixed framework order (not sorted by score) · ${dot("bad")}under 40 &nbsp; ${dot("warn")}40 to 69 &nbsp; ${dot("good")}70+ · level = this window vs own norm · arrow = window slope</div>
${d.pillars.map(pillarBlock).join("")}`;

    const s2 = d.diagnosis.length
      ? `${numberedH2(2, "What's causing what")}
<div class="muted" style="margin-bottom:10px">Per pillar: the weakest scored input (the cause), the mechanism it drives (the why), and the play that moves it (the fix). Every number is a pulled stat.</div>
<div class="grid2">${d.diagnosis.map((x) => {
        const t = toneOfScore(x.score);
        return `<div class="diag" style="border-left:8px solid var(--${t === "good" ? "green" : t === "warn" ? "amber" : t === "bad" ? "red" : "muted"})">
  <div class="diag-head">${dot(t)}<b>${esc(x.name)} · ${x.score == null ? "N/A" : Math.round(x.score)}/100</b>${trendArrow(x.trend)}</div>
  <div class="diag-row"><span class="diag-k">Cause</span><span>${esc(x.cause)}</span></div>
  <div class="diag-row"><span class="diag-k">Why it matters</span><span>${esc(x.why)}</span></div>
  <div class="diag-row"><span class="diag-k">Fix</span><span>${esc(x.fix)}</span></div>
</div>`;
      }).join("")}</div>`
      : "";

    const c = d.concentration;
    const conc = c
      ? `<div class="card"><div class="pillar-head"><div class="pillar-name">GMV share by creator tier</div></div>${stackBar([
          { label: "Top 3 creators", pct: c.top3Share, tone: "ink" },
          { label: "Rank 4 to 10", pct: c.top10Share - c.top3Share, tone: "accent" },
          { label: "Rest of roster", pct: c.midTierDepth, tone: "gray" },
        ])}</div>`
      : "";
    const bars = (rows: HealthCreator[], tone: Tone) => rankedBars(rows.map((r) => ({ label: r.handle, value: r.gmv, display: `${money(r.gmv)} · ${r.videos ?? "-"}v`, tag: r.fast ? "FAST" : undefined, tone })));
    const s3 = `${numberedH2(3, "Where the GMV concentrates")}
${conc}
<div class="grid2">
  <div class="card"><b>Key-man / top creators <span class="muted">by GMV, this window's structure</span></b><div style="margin-top:10px">${bars(d.topCreators, "ink")}</div></div>
  <div class="card"><b>Up-and-comers <span class="muted">(fast-growing)</span></b><div style="margin-top:10px">${d.upAndComers.length ? bars(d.upAndComers, "accent") : `<div class="muted">No fast-growing creators flagged this window.</div>`}</div></div>
</div>
${banner(`<span class="bh">How to read this</span>Each metric is a <b>level</b>: this window vs the shop's own trailing baseline (100% of norm is about 70 pts), calibrated to this shop's history, not published industry numbers. The <b>trend arrow</b> is the least-squares slope across the windows. A single red pillar caps the headline at <b>At Risk</b> regardless of the index: a strong pillar never hides a dying one.`, "quiet")}`;

    return houseDocument({
      title: `${d.brand}: Affiliate Health Score ${d.window.to}`,
      body: `${heroBlock}${panel}${caveat}${kpis}${f2}${s1}${s2}${s3}`,
      skin: doc.skin,
      brand: doc.brand,
      extraCss: EXTRA_CSS,
      footer: { label: "Affiliate health score · read-only", basis: `Generated ${d.generatedAt} · ${fmt(d.window.days)}-day window · ${d.footerBasis}` },
    });
  },
};

export default page;
