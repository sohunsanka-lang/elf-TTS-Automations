/**
 * markdown — the committed twin and the Slack-ready summary. Pure.
 *
 * The .md is the durable artifact (a scheduled run commits it). The .slack.md is
 * what gets staged as a Slack DRAFT: at most 5 lines, no tables, no pipe
 * characters, no em-dashes.
 */

import { SOURCE_AVERAGED, type ReportModel } from "./derive.ts";
import { compact, count, fmtValue, money, pct, perK, signed, truncate } from "./format.ts";
const cnt = (v: number | undefined): string => (v === undefined ? "n/a" : count(v));
import { heroTitle, readSentences, type Move } from "./rules.ts";
import { label, shortDay } from "./windows.ts";

export interface MethodNotes {
  notes: string[];
  minWindowVideos: number;
}

export const AVERAGED_NOTE = "Returned by the source on its own averaging basis; it does not equal affiliate GMV divided by views or videos.";

const cell = (s: string) => s.replace(/\|/g, "/");

export function methodLines(m: ReportModel, o: MethodNotes): string[] {
  const W = m.windows;
  const out = [
    `Current window ${W.current.from} to ${W.current.to}; prior window ${W.prior.from} to ${W.prior.to}; run date ${W.runDate}.`,
    "Headline stats and their WoW deltas come from the shop analytics API's own comparison against the equal-length prior window. The last-week column is a second pull of the prior window.",
    m.funnel.source === "funnel"
      ? "Creator funnel: one pull per window from the sample funnel endpoint; WoW deltas and stage rates are computed here. Funnel counts are sample requests created in the window, which is a different basis from the samples-approved stat."
      : "Creator funnel: the sample funnel endpoint returned 404, so stages were counted from the sample request list (requests created in the window, staged by milestone dates). WoW deltas and stage rates are computed here.",
    m.videos.basis === "window"
      ? `Top videos: the video endpoint ignores the date window, so the top ${m.videos.pool} videos by GMV were filtered to those posted in the current window (${m.videos.inWindowCount} matched). GMV is to date, and the share line compares it with window affiliate GMV.`
      : `Top videos: the video endpoint ignores the date window, and only ${m.videos.inWindowCount} of the top ${m.videos.pool} were posted in the current window (fewer than ${o.minWindowVideos}), so the table shows all-time rank (LIFE basis). The concentration rule is skipped on this basis.`,
  ];
  out.push("GMV per 1K views in the read and the next moves is computed from totals (affiliate GMV ÷ video views × 1000) for both weeks. The source's own GMV per 1K views and GMV per video stats use a different averaging basis; they are shown as returned, footnoted, and never compared with computed figures.");
  if (m.totalBelowAffiliate) {
    out.push("Total GMV is below affiliate GMV on this shop. The report headlines affiliate GMV and shows total GMV as returned, uncorrected.");
  }
  out.push("Every number is pulled; a stat with no prior basis prints n/a. Read-only: nothing was changed on the shop.");
  for (const n of o.notes) out.push(`Note: ${n}`);
  return out;
}

export function renderMarkdown(m: ReportModel, moves: Move[], o: MethodNotes): string {
  const W = m.windows;
  const L: string[] = [];
  L.push(`# ${m.brand} weekly report: week of ${label(W.current)}`);
  L.push("");
  L.push(`vs prior week ${label(W.prior)} · run date ${W.runDate} · basis WEEKLY`);
  L.push("");
  L.push(`**${heroTitle(m)}**`);
  L.push("");
  L.push("## Scorecard");
  L.push("");
  L.push("| Metric | This week | WoW |");
  L.push("|---|---:|---:|");
  for (const k of m.kpis) L.push(`| ${k.label} | ${fmtValue(k.cur, k.fmt)} | ${signed(k.delta)} |`);
  L.push("");
  L.push("## The read");
  L.push("");
  L.push(readSentences(m).join(" "));
  L.push("");
  L.push("## Headline numbers");
  L.push("");
  L.push("| Stat | This week | Last week | WoW |");
  L.push("|---|---:|---:|---:|");
  for (const s of m.stats) {
    const foot = s.key === "total_gmv" && m.totalBelowAffiliate ? " (1)" : SOURCE_AVERAGED.has(s.key) ? " (2)" : "";
    L.push(`| ${s.label}${foot} | ${fmtValue(s.cur, s.fmt)} | ${fmtValue(s.prior, s.fmt)} | ${signed(s.delta)} |`);
  }
  if (m.totalBelowAffiliate) {
    L.push("");
    L.push("(1) Total GMV is below affiliate GMV on this shop; both are shown as returned.");
  }
  L.push("");
  L.push(`(2) ${AVERAGED_NOTE}`);
  L.push("");
  L.push("## Creator sample funnel");
  L.push("");
  L.push("| Stage | This week | Last week | WoW |");
  L.push("|---|---:|---:|---:|");
  for (const f of m.funnel.lines) L.push(`| ${f.label} | ${count(f.cur)} | ${f.prior === null ? "n/a" : count(f.prior)} | ${signed(f.delta)} |`);
  L.push("");
  const fl = (s: string) => m.funnel.lines.find((l) => l.stage === s);
  L.push(`Post rate (posted ÷ approved): ${pct(m.funnel.postRate.cur)} this week (${cnt(fl("posted")?.cur)} of ${cnt(fl("approved")?.cur)}), ${pct(m.funnel.postRate.prior)} last week.`);
  L.push(`Delivery rate (delivered ÷ shipped): ${pct(m.funnel.deliveryRate.cur)} this week, ${pct(m.funnel.deliveryRate.prior)} last week.`);
  if (m.funnel.contentPending !== null) L.push(`Open in Content Pending: ${count(m.funnel.contentPending)}.`);
  if (m.funnel.bottleneck) L.push(`Biggest drop-off stage: ${m.funnel.bottleneck}.`);
  L.push("");
  L.push(`## Top ${m.videos.top.length} videos${m.videos.basis === "life" ? " (LIFE basis)" : " posted this week"}`);
  L.push("");
  L.push("| # | Creator | Title | GMV | Units | Views | GMV / 1K views | Ad spend | Link |");
  L.push("|---:|---|---|---:|---:|---:|---:|---:|---|");
  m.videos.top.forEach((v, i) => {
    L.push(`| ${i + 1} | @${cell(v.handle)} | ${cell(truncate(v.title || "(untitled)"))} | ${money(v.gmv)} | ${count(v.units_sold)} | ${count(v.views)} | ${perK(v.gmvPer1k)} | ${money(v.ad_spend)} | ${v.url ? `[watch](${v.url})` : "n/a"} |`);
  });
  L.push("");
  if (m.videos.topShare !== null) {
    L.push(`Top-${m.videos.top.length} share of affiliate GMV: ${pct(m.videos.topShare)}.`);
  } else {
    L.push("Top-N share of affiliate GMV: n/a (all-time rows cannot be compared with one week of GMV).");
  }
  L.push("");
  L.push("## Next moves");
  L.push("");
  if (moves.length === 0) L.push("No rule fired this week.");
  moves.forEach((mv, i) => {
    L.push(`${i + 1}. **${mv.title}**`);
    L.push(`   - Trigger: ${mv.trigger}`);
    L.push(`   - Do: ${mv.action}`);
  });
  if (moves.length > 0 && moves.length < 3) {
    L.push("");
    L.push("No further flags this week.");
  }
  L.push("");
  L.push("## Method");
  L.push("");
  for (const l of methodLines(m, o)) L.push(`- ${l}`);
  L.push("");
  return L.join("\n");
}

/**
 * The Slack summary: brand and window, affiliate GMV with WoW, the single
 * biggest mover, the first next move, and a pointer to the report. Five lines.
 */
export function renderSlack(m: ReportModel, moves: Move[], reportPath: string): string {
  const W = m.windows;
  const aff = m.stats.find((s) => s.key === "affiliate_gmv")!;
  const units = m.stats.find((s) => s.key === "affiliate_units_sold");
  const views = m.stats.find((s) => s.key === "video_views");
  const lines = [
    `*${m.brand} weekly report* ${label(W.current)} vs ${shortDay(W.prior.from)} to ${shortDay(W.prior.to)}`,
    `Affiliate GMV ${money(aff.cur)} (${signed(aff.delta)} WoW)${units ? ` on ${count(units.cur)} units` : ""}${views ? ` and ${compact(views.cur)} views` : ""}`,
    m.biggestMover ? `Biggest mover: ${m.biggestMover.label} ${signed(m.biggestMover.delta)} WoW (${fmtValue(m.biggestMover.cur, m.biggestMover.fmt)})` : "Biggest mover: n/a (no stat carried a prior-week basis)",
    moves[0] ? `First move: ${moves[0].title}` : "First move: none, no rule fired this week",
    `Full report: ${reportPath}`,
  ];
  return lines.map((l) => l.replace(/\|/g, "/")).join("\n") + "\n";
}
