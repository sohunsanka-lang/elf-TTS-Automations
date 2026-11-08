/**
 * Page: affiliate program diagnostic. Skin B.
 *
 * The client-facing read of the L1-L6 leak audit: root-cause patterns first,
 * then the five biggest leaks with impact and effort, then every diagnostic by
 * layer and the watch list. Rebuilt on the chassis from the hand-rolled
 * diagnostic dashboard (2026-09-22); the operator tables (automations
 * inventory, approve lists, API notes) stay in the engine's markdown twin.
 */
import type { Page } from "../kit/page.ts";
import { chip, esc, hero, houseDocument, kpiRow, kpiTile, numberedH2, patternCards, priorityCards, tableWrap, type ChipTone, type Tone } from "../kit/index.ts";

export type Severity = "Critical" | "High priority" | "Watch" | "Healthy" | "No data";

export interface DiagnosticPattern {
  number: number;
  title: string;
  found: string;
  why: string;
  todo: string[];
}

export interface DiagnosticLeak {
  rank: number;
  severity: "Critical" | "High priority" | "Watch";
  tier: number;
  ref: string;
  title: string;
  found: string;
  why: string;
  todo: string[];
  impact: 1 | 2 | 3;
  effort: 1 | 2 | 3;
}

export interface DiagnosticRow {
  ref: string;
  name: string;
  value: string;
  benchmark: string;
  severity: Severity;
}

export interface DiagnosticLayer {
  title: string;
  rows: DiagnosticRow[];
}

export interface WatchItem {
  ref: string;
  finding: string;
  detail: string;
  impact: 1 | 2 | 3;
  effort: 1 | 2 | 3;
}

export interface ProgramDiagnosticData {
  brand: string;
  window: { start: string; end: string; days: number };
  generatedAt: string;
  counts: { critical: number; watch: number; patterns: number };
  patterns: DiagnosticPattern[];
  leaks: DiagnosticLeak[];
  layers: DiagnosticLayer[];
  watch: WatchItem[];
  footerBasis: string;
}

const SEV_TONE: Record<Severity, Tone> = { Critical: "bad", "High priority": "bad", Watch: "warn", Healthy: "good", "No data": "muted" };
const SEV_CHIP: Record<Severity, ChipTone> = { Critical: "bad", "High priority": "replace", Watch: "warn", Healthy: "good", "No data": "cut" };

const dotsText = (n: number): string => "●".repeat(n) + "○".repeat(3 - n);

const page: Page<ProgramDiagnosticData> = {
  name: "program-diagnostic",
  description: "Affiliate program diagnostic: root-cause patterns across leaks, the five biggest leaks with impact and effort, every diagnostic by layer, and the watch list.",
  skin: "B",
  shape: {
    brand: "string",
    window: { start: "string", end: "string", days: "number" },
    generatedAt: "string",
    counts: { critical: "number", watch: "number", patterns: "number" },
    patterns: [{ number: "number", title: "string", found: "string", why: "string", todo: ["string"] }],
    leaks: [{ rank: "number", severity: "string", tier: "number", ref: "string", title: "string", found: "string", why: "string", todo: ["string"], impact: "number", effort: "number" }],
    layers: [{ title: "string", rows: [{ ref: "string", name: "string", value: "string", benchmark: "string", severity: "string" }] }],
    watch: [{ ref: "string", finding: "string", detail: "string", impact: "number", effort: "number" }],
    footerBasis: "string",
  },
  example: {
    brand: "Example Brand",
    window: { start: "2026-07-24", end: "2026-09-22", days: 60 },
    generatedAt: "2026-09-23",
    counts: { critical: 5, watch: 4, patterns: 3 },
    patterns: [
      {
        number: 3,
        title: "Paid is propping up a weakening funnel",
        found: "Ad ROI is 2.00x and moving -0.49 vs the prior period, while GMV per affiliate video is -33%. Both the paid and the organic side of the same content are converting worse.",
        why: "When organic monetization falls and paid keeps spending, paid stops being amplification and starts being life support. The reported GMV holds up for a while, which is exactly what makes this expensive: you find out when you try to cut spend.",
        todo: [
          "Cut paid spend on the weakest-ROI campaigns first and watch what the organic baseline actually is underneath.",
          "Fix the content problem before re-scaling spend; amplifying a video that is not selling organically buys the same non-conversion at a higher price.",
          "Rotate spark codes to this window's best organic performers rather than extending the current creatives.",
          "Re-measure both diagnostics after 30 days; ROI recovery without a spend increase confirms it was a creative problem.",
        ],
      },
      {
        number: 7,
        title: "Operations rebuild, not roster rebuild",
        found: "One-and-done rate is 60% and 1,900 dormant creators have prior GMV. The roster exists; the operations that keep it engaged do not.",
        why: "The 'we need more affiliates' instinct is wrong here. You have affiliates, you have spent samples on them, and the relationships were burned through one-and-done treatment. Recruiting more creators into a broken machine compounds the problem.",
        todo: [
          "Pause new-creator recruitment for 30 days.",
          "Redesign compensation: add a 3-post bonus and a tier multiplier above 5 posts a week.",
          "Run a reactivation campaign against the dormant pool.",
          "Stand up an off-platform community for the active posters as a retention moat.",
        ],
      },
      {
        number: 8,
        title: "Tooling-first engagement",
        found: "Outreach reply rate (0.4%) and sample-to-post efficiency (17%) are both below industry baselines. Two leaks pointing at the same root cause.",
        why: "Recruitment and seeding are both leaking, but the upstream cause is operational: missing filter logic, no automated cadence, weak audience segmentation. 'Send more samples' or 'run another challenge' is the wrong fix.",
        todo: [
          "Install a fulfillment-rate filter on every sample-request automation: the gate that separates sample collectors from real posters.",
          "Audit every active outreach automation for follow-ups, personalization tokens and audience filter sanity.",
          "Re-run the funnel diagnostics 30 days after the tooling work lands.",
        ],
      },
    ],
    leaks: [
      {
        rank: 1, severity: "Critical", tier: 1, ref: "L1.3",
        title: "Most of your signed-up creators are dormant",
        found: "3% of your 8,000 CRM creators posted in the trailing window (254 actives). Industry baseline is 12 to 18%.",
        why: "A 'we have N affiliates' number that ignores activation is a vanity metric. If 90% of the roster is dormant, the active denominator is the only one that matters, and it changes every downstream metric.",
        todo: [
          "Audit the onboarding flow; most low-activation rosters trace to broken activation emails, unclear commission terms, or no first-week nudge.",
          "Spin up a 'first 14 days' automation that triggers on signup and walks the creator through their first post.",
          "Cull dormant creators after 90 days of inactivity from the active roster reporting; keep them in CRM for reactivation.",
        ],
        impact: 2, effort: 2,
      },
      {
        rank: 2, severity: "High priority", tier: 1, ref: "L2.1",
        title: "Your active creators are not posting enough",
        found: "Median active creator posts 0.1 videos a week. Only 12 creators are at 5 or more a week, where research shows 3.2x higher GMV per creator than 2-a-week posters.",
        why: "Volume is the single best predictor of GMV on TikTok Shop, better than follower count or production quality. A 500-creator program averaging 1.5 videos a week is a 200-creator program in disguise.",
        todo: [
          "Move the top 25% of active creators onto a content-volume incentive: a flat fee per video above a weekly threshold.",
          "Audit the brief; if your top posters all hit a wall around 2 a week, the brief is too restrictive.",
          "Pair every active creator with a 5-video starter pack (5 hooks, 5 angles) so production friction drops to near zero.",
        ],
        impact: 3, effort: 2,
      },
      {
        rank: 3, severity: "High priority", tier: 1, ref: "L3.1",
        title: "Your catalog is dangerously dependent on one product",
        found: "Top SKU drives 54% of catalog volume; the top 3 drive 73% combined.",
        why: "One stock-out, one policy strike or one competitor undercut on the hero SKU takes the program with it. Depth in the catalog is insurance the program does not currently carry.",
        todo: [
          "Seed samples for the #2 and #3 SKUs to the proven posters so a second product earns a track record.",
          "Build a bundle that pairs the hero SKU with a second product and brief it explicitly.",
        ],
        impact: 2, effort: 1,
      },
      {
        rank: 4, severity: "High priority", tier: 2, ref: "L6.2",
        title: "Outreach is going out without follow-ups",
        found: "9 of 12 running automations send a single message and stop. Reply rate on those is 0.2%; the three with a follow-up sit at 1.1%.",
        why: "A first DM is a cold open. Most replies on this platform come on the second or third touch, so a sequence with no follow-up is paying full sample and list cost for a fraction of the response.",
        todo: [
          "Add a reply-gated day-2 nudge to every running automation; two touches, then stop.",
          "Consolidate the nine single-message automations into three with proper cadence.",
        ],
        impact: 2, effort: 1,
      },
      {
        rank: 5, severity: "Watch", tier: 2, ref: "L4.2",
        title: "Sample cost per posting creator is rising",
        found: "Cost per posting creator went from $38 to $61 across the window as approvals rose faster than posts.",
        why: "Approving more samples looks like growth until the post rate lags. The spend is real now; the content is a hope.",
        todo: [
          "Hold approvals to creators with a prior post or a verified audience fit until the post rate recovers.",
          "Add a fulfillment-rate condition to the approval automation.",
        ],
        impact: 1, effort: 1,
      },
    ],
    layers: [
      {
        title: "Layer 1: Roster health and power-law risk",
        rows: [
          { ref: "L1.1", name: "Top-creator concentration", value: "Top 10 hold 35% of GMV", benchmark: "under 30%", severity: "Watch" },
          { ref: "L1.2", name: "Mid-tier bench depth", value: "Rank 11 to 50 GMV -12% vs prior", benchmark: "at or above 0%", severity: "High priority" },
          { ref: "L1.3", name: "Roster activation", value: "3% of CRM posted", benchmark: "12 to 18%", severity: "Critical" },
        ],
      },
      {
        title: "Layer 2: Content engine",
        rows: [
          { ref: "L2.1", name: "Posting velocity", value: "0.1 videos per creator per week", benchmark: "1.5 or more", severity: "High priority" },
          { ref: "L2.2", name: "GMV per video trend", value: "-33% vs prior window", benchmark: "flat or rising", severity: "Watch" },
          { ref: "L2.3", name: "Hook reuse", value: "Top hook in 41% of winners", benchmark: "under 50%", severity: "Healthy" },
        ],
      },
    ],
    watch: [
      { ref: "L1.1", finding: "Top-creator concentration", detail: "Top 10 creators hold 35% of GMV; the line is 30%.", impact: 2, effort: 3 },
      { ref: "L2.2", finding: "GMV per video falling", detail: "-33% vs the prior window while volume held.", impact: 2, effort: 2 },
      { ref: "L4.2", finding: "Sample cost per poster rising", detail: "$38 to $61 across the window.", impact: 1, effort: 1 },
      { ref: "L5.1", finding: "Paid share of GMV", detail: "Boosted posts carry 48% of affiliate GMV.", impact: 2, effort: 2 },
    ],
    footerBasis: "Example data · 21 read-only diagnostics across 6 layers · nothing auto-actioned",
  },
  render(d, doc) {
    const heroBlock = hero({
      eyebrow: "Affiliate program · Diagnostic",
      title: `${d.brand} program diagnostic`,
      dek: `Reviewed <b>${d.window.days} days</b> of program data (${esc(d.window.start)} to ${esc(d.window.end)}). Here is where we found leaks and what to do about them.`,
      extra: kpiRow([
        kpiTile({ label: "Critical issues", value: String(d.counts.critical), note: "need addressing first" }),
        kpiTile({ label: "Watch items", value: String(d.counts.watch), note: "trending in the wrong direction" }),
        kpiTile({ label: "Root-cause patterns", value: String(d.counts.patterns), note: d.counts.patterns === 1 ? "compound finding across leaks" : "compound findings across leaks" }),
      ]),
    });

    const s1 = d.patterns.length
      ? `${numberedH2(1, "Patterns we detected across multiple leaks")}
<p class="sub">When individual leaks combine into a known pattern, the right move usually addresses the pattern, not the individual leaks separately. The fix sequence below tells you where to start.</p>
${patternCards(d.patterns.map((p) => ({ eyebrow: `Compound finding · Pattern ${p.number}`, title: p.title, body: p.found, why: p.why, todo: p.todo })))}`
      : `${numberedH2(1, "Patterns we detected across multiple leaks")}<p class="sub">No compound pattern fired this window; the leaks below stand on their own.</p>`;

    const s2 = d.leaks.length
      ? `${numberedH2(2, `Your ${d.leaks.length} biggest leaks: fix these first`)}
<p class="sub">Ranked by severity and how foundational the diagnostic is to overall program health. Impact and effort dots tell you the cost of the fix against the payoff at a glance.</p>
${priorityCards(d.leaks.map((l) => ({ eyebrow: `Priority ${l.rank} · ${l.severity} · Tier ${l.tier}`, title: l.title, ref: l.ref, found: l.found, insight: l.why, todo: l.todo, impact: l.impact, effort: l.effort, tone: SEV_TONE[l.severity] })))}`
      : `${numberedH2(2, "No critical leaks detected")}<p class="sub">The program is healthy across measured layers. Keep the weekly cadence; the layer tables below show every diagnostic we ran.</p>`;

    const layerTables = d.layers
      .map(
        (layer) => `<h3>${esc(layer.title)}</h3>
${tableWrap(
          `<table><thead><tr><th>Ref</th><th class="text">Diagnostic</th><th class="text">This window</th><th class="text">Benchmark</th><th>Status</th></tr></thead><tbody>${layer.rows
            .map((r) => `<tr><td class="mono">${esc(r.ref)}</td><td class="text strong">${esc(r.name)}</td><td class="text">${esc(r.value)}</td><td class="text muted">${esc(r.benchmark)}</td><td>${chip(r.severity, SEV_CHIP[r.severity])}</td></tr>`)
            .join("")}</tbody></table>`,
          { fit: true },
        )}`,
      )
      .join("");
    const s3 = `${numberedH2(3, "Every diagnostic, by layer")}
<p class="sub">Each layer is read against its own benchmark. Critical and high-priority rows are the engagement priority; healthy rows are listed so nothing is hidden.</p>
${layerTables}`;

    const watchRows = d.watch
      .map((w) => `<tr><td class="mono">${esc(w.ref)}</td><td class="text"><b>${esc(w.finding)}</b><span class="cap">${esc(w.detail)}</span></td><td class="mono">${dotsText(w.impact)}</td><td class="mono">${dotsText(w.effort)}</td></tr>`)
      .join("");
    const s4 = `${numberedH2(4, "Watch items")}
<p class="sub">Not leaks yet: measures moving the wrong way that get re-read next window before anyone acts on them.</p>
${d.watch.length
      ? tableWrap(`<table><thead><tr><th>Ref</th><th class="text">Finding</th><th>Impact</th><th>Effort</th></tr></thead><tbody>${watchRows}</tbody></table>`, { fit: true })
      : `<p class="legend">Nothing on watch this window.</p>`}`;

    return houseDocument({
      title: `${d.brand}: program diagnostic ${d.window.end}`,
      body: `${heroBlock}${s1}${s2}${s3}${s4}`,
      skin: doc.skin,
      brand: doc.brand,
      footer: { label: "Program diagnostic · read-only", basis: `Generated ${d.generatedAt} · window ${d.window.start} to ${d.window.end} · ${d.footerBasis}` },
    });
  },
};

export default page;
