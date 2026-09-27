/**
 * rules — the library's six next-move rules, in priority order. Pure.
 *
 * Only rules that FIRE are printed, at most `max_moves` (3). Each move is
 * number-led and cites the value that triggered it. Fewer than three firing is
 * a valid answer ("no further flags this week"); a third move is never invented.
 *
 *   1 follow_through  approvals up >= 20% WoW but posted up < 5% (funnel counts)
 *   2 outreach_copy   reply ratio < 10%
 *   3 boost           a top video with $0 ad spend and GMV/1K views >= the window GMV per 1K views computed from totals
 *   4 concentration   top-N share of affiliate GMV >= 40% (window-basis table only)
 *   5 efficiency      computed GMV per 1K views down >= 15% WoW while views are up
 *   6 momentum        affiliate GMV up >= 25% WoW
 */

import { asRatio, type Calibration, type ReportModel } from "./derive.ts";
import { compact, count, money, pct, perK, signed } from "./format.ts";

export interface Move {
  id: "follow_through" | "outreach_copy" | "boost" | "concentration" | "efficiency" | "momentum";
  /** Number-led, <= 15 words. */
  title: string;
  /** The metric and the value that fired the rule. */
  trigger: string;
  action: string;
}

export const TITLE_MAX_WORDS = 15;

export function nextMoves(m: ReportModel, cal: Calibration): Move[] {
  const out: Move[] = [];
  const stat = (k: string) => m.stats.find((s) => s.key === k) ?? null;
  const fl = (stage: string) => m.funnel.lines.find((l) => l.stage === stage) ?? null;

  // 1. content follow-through
  const appr = fl("approved"), posted = fl("posted");
  if (appr?.delta != null && posted?.delta != null && appr.delta >= cal.approvals_up_pct && posted.delta < cal.posts_up_pct) {
    const pending = m.funnel.contentPending;
    out.push({
      id: "follow_through",
      title: `${signed(appr.delta)} approved samples, ${signed(posted.delta)} posted: chase approved creators to post`,
      trigger: `Approved ${count(appr.prior!)} to ${count(appr.cur)} (${signed(appr.delta)}); posted ${count(posted.prior!)} to ${count(posted.cur)} (${signed(posted.delta)})`,
      action: `The gap sits between approval and post. Follow up with every creator holding a delivered sample${pending !== null ? `, starting with the ${count(pending)} in Content Pending` : ""}, and give each a posting date.`,
    });
  }

  // 2. outreach copy
  const rr = stat("reply_ratio");
  const rrv = rr ? asRatio(rr.cur) : null;
  if (rrv !== null && rrv < cal.reply_ratio_floor) {
    const dms = stat("dms_sent");
    out.push({
      id: "outreach_copy",
      title: `${pct(rrv)} reply ratio${dms ? ` on ${count(dms.cur)} DMs` : ""}: test new outreach openers this week`,
      trigger: `Reply ratio ${pct(rrv, 2)} against a ${pct(cal.reply_ratio_floor, 0)} floor`,
      action: "The DM is not converting. Draft two or three new opener variants and split the next outreach batch across them.",
    });
  }

  // 3. boost candidate
  // Like with like: a video's gmvPer1k is its GMV ÷ its views × 1000, so the bar is the
  // window figure computed the same way from totals (affiliate GMV ÷ video views × 1000).
  // The source's `gpm` stat is on its own averaging basis (58.6 vs a computed 3.70 on
  // 2026-09-24) and is never compared against a computed ratio.
  const gpm = m.computedGpm;
  if (gpm.cur !== null && gpm.cur > 0) {
    const bar = gpm.cur;
    const cand = m.videos.top.find((v) => v.ad_spend === 0 && v.gmvPer1k !== null && v.gmvPer1k >= bar);
    if (cand) {
      out.push({
        id: "boost",
        title: `${perK(cand.gmvPer1k)} GMV per 1K views on $0 ad spend: flag @${cand.handle} for GMV Max`,
        trigger: `@${cand.handle}: ${money(cand.gmv)} GMV on ${compact(cand.views)} views, $0 ad spend; shop GMV per 1K views ${perK(bar)} (computed: affiliate GMV ÷ views)`,
        action: "An organic winner with no paid support. Add it to the GMV Max review; /gmv-max-weekly-audit owns the budget decision.",
      });
    }
  }

  // 4. concentration (only when the table is window-scoped; lifetime rows vs window GMV is a unit mismatch)
  const share = m.videos.topShare;
  if (share !== null && share >= cal.concentration_share) {
    out.push({
      id: "concentration",
      title: `${pct(share)} of affiliate GMV from ${m.videos.top.length} videos: widen the creator base`,
      trigger: `Top-${m.videos.top.length} share of affiliate GMV ${pct(share)} (threshold ${pct(cal.concentration_share, 0)})`,
      action: "The week rode on a handful of posts. Brief the next tier of creators on the winning formats so one quiet creator cannot sink the week.",
    });
  }

  // 5. efficiency drift. Uses the computed window gpm for both weeks (same basis as rule 3),
  // never the source-averaged `gpm` stat's percent_change.
  const views = stat("video_views");
  if (gpm.delta !== null && views?.delta != null && gpm.delta <= cal.gpm_drift_pct && views.delta > 0) {
    out.push({
      id: "efficiency",
      title: `${signed(gpm.delta)} computed GMV per 1K views while views rose ${signed(views.delta)}: check where views landed`,
      trigger: `GMV per 1K views (computed: affiliate GMV ÷ views) ${perK(gpm.prior)} to ${perK(gpm.cur)}, ${signed(gpm.delta)} WoW; video views ${signed(views.delta)} WoW`,
      action: "Reach grew faster than sales. Check which products the new views landed on and steer creators back to the converting ones.",
    });
  }

  // 6. momentum
  const aff = stat("affiliate_gmv");
  if (aff?.delta != null && aff.delta >= cal.momentum_pct) {
    const drivers: string[] = [];
    const sr = stat("sample_requests");
    if (sr?.delta != null) drivers.push(`sample requests ${signed(sr.delta)}`);
    if (views?.delta != null) drivers.push(`views ${signed(views.delta)}`);
    const lead = m.videos.top[0];
    if (lead) drivers.push(`top video @${lead.handle} at ${money(lead.gmv)}`);
    out.push({
      id: "momentum",
      title: `${signed(aff.delta)} affiliate GMV to ${money(aff.cur)}: tell the client what drove it`,
      trigger: `Affiliate GMV ${money(aff.cur)} (${signed(aff.delta)} WoW)`,
      action: `Name the drivers in the client note: ${drivers.join("; ")}.`,
    });
  }

  return out.slice(0, cal.max_moves);
}

/** Copy rules for all rendered text: no em-dashes, no "X, not Y", no vendor names. */
export function copyLint(text: string): string[] {
  const out: string[] = [];
  if (/—/.test(text)) out.push("em-dash");
  if (/,\s+not\s+/i.test(text)) out.push("X, not Y");
  for (const v of ["Cruva", "cruva", "Claude", "Anthropic"]) {
    if (text.includes(v)) out.push(`vendor name "${v}"`);
  }
  return out;
}

/** A move title must lead with a number and stay under the word cap. */
export function titleLint(moves: Move[]): string[] {
  const out: string[] = [];
  for (const mv of moves) {
    const words = mv.title.trim().split(/\s+/).length;
    if (words > TITLE_MAX_WORDS) out.push(`${mv.id} title runs ${words} words (max ${TITLE_MAX_WORDS})`);
    if (!/^[+\-$]?\d/.test(mv.title.trim())) out.push(`${mv.id} title is not number-led`);
  }
  return out;
}

// --------------------------------------------------------------------------- //
// Headline copy, assembled from the numbers. Every adjective has a number.
// --------------------------------------------------------------------------- //

const dir = (d: number | null, up = "up", down = "down") => (d === null ? "with no prior-week basis" : `${d >= 0 ? up : down} ${signed(Math.abs(d)).replace("+", "")}`);

/** Number-led hero title: "$29,775 affiliate GMV, up 7.7% week over week". */
export function heroTitle(m: ReportModel): string {
  const aff = m.stats.find((s) => s.key === "affiliate_gmv")!;
  return `${money(aff.cur)} affiliate GMV, ${dir(aff.delta)} week over week`;
}

/** Three or four plain sentences for "The read". */
export function readSentences(m: ReportModel): string[] {
  const s = (k: string) => m.stats.find((x) => x.key === k) ?? null;
  const aff = s("affiliate_gmv")!, units = s("affiliate_units_sold"), views = s("video_views"), posted = s("videos_posted"), g = m.computedGpm;
  const out: string[] = [];
  out.push(`Affiliate GMV finished at ${money(aff.cur)}, ${dir(aff.delta)} on the prior week${units ? `, on ${count(units.cur)} units (${signed(units.delta)})` : ""}.`);
  if (views && posted) {
    out.push(`Creators posted ${count(posted.cur)} videos (${signed(posted.delta)}) that drew ${compact(views.cur)} views (${signed(views.delta)})${g.cur !== null ? `, which works out to ${perK(g.cur)} of affiliate GMV per 1K views (computed from those totals, ${signed(g.delta)})` : ""}.`);
  }
  const appr = m.funnel.lines.find((l) => l.stage === "approved"), pst = m.funnel.lines.find((l) => l.stage === "posted");
  if (appr && pst) {
    out.push(`The sample funnel approved ${count(appr.cur)} requests (${signed(appr.delta)}) and saw ${count(pst.cur)} posts (${signed(pst.delta)}), a post rate of ${pct(m.funnel.postRate.cur)}.`);
  }
  if (m.biggestMover) {
    out.push(`The biggest mover was ${m.biggestMover.label.toLowerCase()}, ${dir(m.biggestMover.delta)}.`);
  }
  return out;
}
