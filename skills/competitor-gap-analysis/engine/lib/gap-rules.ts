/**
 * gap-rules: bounded, rule-derived prose for every narrative token. PURE, deterministic,
 * no LLM. Every sentence is a template filled with numbers from GapData, so the same
 * fixture always yields the same words.
 *
 * Copy rules (enforced by tests on the token map):
 *   - step titles and section headlines lead with a number (first char is a digit)
 *   - no em-dashes anywhere
 *   - no "X, not Y" constructions
 *   - no vendor name in client-facing prose
 *
 * Output strings are HTML-ready: every API-sourced name passes through esc().
 */

import type { LeverPace } from "./competitors.ts";
import type { GapData } from "./gap-derive.ts";
import { dayLabel, esc, int, money, one, pct, ratioPct, signed } from "./format.ts";
import { weekLabel } from "./windows.ts";

export type LeverKey = "recruitment" | "retention" | "conversion" | "sales";
export type Cls = "g" | "a" | "r";

export const LEVER_META: Record<LeverKey, { prefix: string; name: string; unit: string }> = {
  recruitment: { prefix: "REC", name: "Recruitment", unit: "creators" },
  retention: { prefix: "RET", name: "Retention", unit: "posting rate" },
  conversion: { prefix: "CONV", name: "Conversion", unit: "sales per video" },
  sales: { prefix: "SALES", name: "Monthly sales", unit: "total sales" },
};

export function clsOf(status: LeverPace["status"]): Cls {
  return status === "ahead" ? "g" : status === "far behind" ? "r" : "a";
}

/** A lever compares on the same basis unless the target row came from shop stats (creators differ). */
export function comparable(d: GapData, key: LeverKey): boolean {
  return !d.selfRow || key === "conversion" || key === "sales";
}

export function lever(d: GapData, key: LeverKey): LeverPace {
  const l = d.pacing.levers.find((x) => x.key === key);
  if (!l) throw new Error(`gap-rules: no ${key} lever in pacing`);
  return l;
}

/** Display value of a lever for the target (or any lever value). */
export function leverValue(key: LeverKey, v: number | null): string {
  if (key === "recruitment") return int(v);
  if (key === "retention") return ratioPct(v);
  return money(v);
}

/** The hero lever: the lowest % of median among levers that compare on the same basis. */
export function heroLever(d: GapData): LeverPace {
  const pool = d.pacing.levers.filter((l) => comparable(d, l.key as LeverKey) && l.pctOfMedian !== null);
  const all = pool.length ? pool : d.pacing.levers.filter((l) => l.pctOfMedian !== null);
  if (!all.length) throw new Error("gap-rules: no lever has a peer median; cannot pick a headline");
  return [...all].sort((a, b) => a.pctOfMedian! - b.pctOfMedian!)[0]!;
}

const HERO_LABEL: Record<LeverKey, string> = {
  recruitment: "Creators",
  retention: "Posting rate",
  conversion: "Sales per video",
  sales: "Sales in the window",
};

export interface Step { cls: Cls; tag: string; title: string; desc: string }

interface Candidate { cls: Cls; kind: "action" | "hold"; impact: number | null; title: string; desc: string }

export interface Prose {
  thesis: string;
  heroLabel: string;
  heroValue: string;
  heroNorm: string;
  gap: Record<LeverKey, string>;
  todo: Record<LeverKey, string>;
  stratChip: Record<LeverKey, string>;
  steps: Step[];
  peerRead: string;
  trajHeadline: string;
  trajNote: string;
  catalogHeadline: string;
  catalogNote: string;
  cohortDescription: string;
  cohortCompositionNote: string;
  /** Caveat paragraphs, HTML-ready: first sentence bold. */
  caveats: string[];
  recruitmentMathNote: string;
}

const SEVERITY: Record<Cls, number> = { r: 0, a: 1, g: 2 };

/** Delivered samples that never became a video, and what lifting the post rate to `floor` is worth. */
export function activationGap(d: GapData, floor: number): { rate: number; missing: number; extraVideos: number; impact: number | null } | null {
  const f = d.funnel;
  if (!f || f.postRate === null || f.delivered === null || f.posted === null) return null;
  const missing = f.delivered - f.posted;
  const extraVideos = Math.max(0, Math.round(f.delivered * (floor - f.postRate)));
  const conv = d.target.levers.conversion;
  return { rate: f.postRate, missing, extraVideos, impact: conv !== null ? extraVideos * conv : null };
}

/** "243% of the median" below 300%, "283x the median" above. */
export function timesMedian(p: number | null): string {
  if (p === null) return "with no peer median";
  return p >= 300 ? `${int(p / 100)}x the median` : `${pct(p)} of the median`;
}

export function prose(d: GapData, opts: { activationFloor: number; catalogMaterialShare: number; activationBand: [number, number, number] }): Prose {
  const B = esc(d.brand);
  const cat = esc(d.category);
  const n = d.peers.length;
  const L = (k: LeverKey) => lever(d, k);
  const t = d.target;
  const med = d.median;
  const hero = heroLever(d);
  const heroKey = hero.key as LeverKey;
  const end = dayLabel(d.windows.current.to);
  const D = d.windows.days;

  // ---- activation (from the shop's own sample funnel) -------------------------
  const act = activationGap(d, opts.activationFloor);
  const activationWeak = !!act && act.rate < opts.activationFloor && act.missing > 0;

  // ---- thesis + hero ----------------------------------------------------------
  const behindComparable = d.pacing.levers.filter((l) => comparable(d, l.key as LeverKey) && (l.status === "behind" || l.status === "far behind"));
  const aheadComparable = d.pacing.levers.filter((l) => comparable(d, l.key as LeverKey) && l.status === "ahead");
  const lead = `${B} sold ${money(t.gmv)} through affiliates in the ${D} days to ${end}, ${timesMedian(L("sales").pctOfMedian)} of ${n} similar brands in ${cat}.`;
  let thesis: string;
  if (behindComparable.length) {
    thesis = `${lead} <b>${LEVER_META[heroKey].name}</b> is the gap: ${leverValue(heroKey, hero.value)} ${LEVER_META[heroKey].unit} against a peer median of ${leverValue(heroKey, hero.median)}, ${pct(hero.pctOfMedian)} of the norm.`;
  } else if (activationWeak) {
    const names = aheadComparable.map((l) => LEVER_META[l.key as LeverKey].unit).join(" and ");
    thesis = `${lead} It leads the cohort on ${names}. <b>Sample activation</b> is the gap left: ${int(d.funnel!.posted)} of ${int(d.funnel!.delivered)} delivered samples (${ratioPct(act!.rate)}) became a video.`;
  } else {
    thesis = `${lead} It leads the cohort on every lever that compares on the same basis. <b>${LEVER_META[heroKey].name}</b> has the narrowest lead at ${pct(hero.pctOfMedian)} of the peer median.`;
  }

  // ---- strategy cards ---------------------------------------------------------
  const gap = {} as Record<LeverKey, string>;
  const todo = {} as Record<LeverKey, string>;
  const stratChip = {} as Record<LeverKey, string>;
  const weakestName = LEVER_META[heroKey].name.toLowerCase();
  for (const k of ["recruitment", "retention", "conversion", "sales"] as LeverKey[]) {
    const l = L(k);
    stratChip[k] = comparable(d, k) ? l.status.toUpperCase() : "SEE CAVEAT";
  }
  const rec = L("recruitment"), ret = L("retention"), conv = L("conversion"), sales = L("sales");

  if (!comparable(d, "recruitment")) {
    gap.recruitment = `${int(rec.value)} creators posted in the window. Peer figures count cumulative rosters (median ${int(med.creators)}), so this comparison understates ${B}.`;
    todo.recruitment = activationWeak
      ? `Hold sample volume until more delivered samples turn into videos; ${int(act!.missing)} delivered samples have no video yet.`
      : `Keep recruiting at the current pace and track creators who post each week.`;
  } else if (rec.status === "ahead") {
    gap.recruitment = `${int(rec.value)} creators, ${pct(rec.pctOfMedian)} of the peer median of ${int(med.creators)}.`;
    todo.recruitment = `Recruitment is ahead. Hold volume and put the effort into ${weakestName}.`;
  } else {
    gap.recruitment = `${int(rec.value)} creators against a peer median of ${int(med.creators)} (${pct(rec.pctOfMedian)}).`;
    todo.recruitment = `Add about ${int((med.creators ?? 0) - (rec.value ?? 0))} creators to reach the median, starting with creators already posting in ${cat}.`;
  }

  const priorRet = d.targetPrior && d.targetPrior.creator_count ? d.targetPrior.video_count / d.targetPrior.creator_count : null;
  if (!comparable(d, "retention")) {
    gap.retention = `Creators who posted made ${one(ret.value)} videos each (${ratioPct(ret.value)}). Peer rates divide by cumulative rosters, so the two figures sit on different bases.`;
    todo.retention = priorRet !== null
      ? `Track videos per posting creator each week. It moved from ${one(priorRet)} to ${one(ret.value)} against the prior ${D} days.`
      : `Track videos per posting creator each week.`;
  } else if (ret.status === "ahead") {
    gap.retention = `A ${ratioPct(ret.value)} posting rate against ${ratioPct(med.posting)} for similar brands.`;
    todo.retention = `Posting is ahead. Keep the cadence and the brief that drives it.`;
  } else {
    gap.retention = `A ${ratioPct(ret.value)} posting rate against ${ratioPct(med.posting)} for similar brands (${pct(ret.pctOfMedian)}).`;
    todo.retention = `Message creators who posted once and stopped, and send a second brief with a new angle.`;
  }

  if (conv.status === "ahead") {
    gap.conversion = `${money(conv.value)} per video against ${money(med.conversion)} for similar brands (${pct(conv.pctOfMedian)}).`;
    todo.conversion = `Each video sells well. Brief new creators on the formats behind the top-selling videos to keep it there.`;
  } else {
    gap.conversion = `${money(conv.value)} per video against ${money(med.conversion)} for similar brands (${pct(conv.pctOfMedian)}).`;
    const top = d.catalog?.rows[0];
    todo.conversion = top
      ? `Steer creators to the best-selling listing, ${esc(top.name)}, and brief on the hooks behind its top videos.`
      : `Steer creators to the best-selling listing and brief on the hooks behind its top videos.`;
  }

  gap.sales = `${money(sales.value)} in ${D} days, ${signed(d.trajectory.gmv30DeltaPct)} on the prior ${D} days, against a peer median of ${money(med.gmv)}.`;
  todo.sales = sales.status === "ahead"
    ? `Sales follow the other three levers. No direct action; protect ${weakestName}.`
    : `Sales follow the levers above. Close the ${weakestName} gap first.`;

  // ---- where to start: impact-ranked candidates --------------------------------
  const cands: Candidate[] = [];
  if (activationWeak && act) {
    cands.push({
      cls: act.rate < opts.activationFloor / 2 ? "r" : "a", kind: "action", impact: act.impact,
      title: `${int(act.missing)} delivered samples have no video yet`,
      desc: `Only ${int(d.funnel!.posted)} of ${int(d.funnel!.delivered)} samples delivered in the window became a video (${ratioPct(act.rate)}). ` +
        `Lifting that to ${ratioPct(opts.activationFloor)} adds about ${int(act.extraVideos)} videos, roughly ${money(act.impact)} a month at ${B}'s own ${money(t.levers.conversion)} per video. Follow up with every delivered creator inside 7 days.`,
    });
  }
  const tv = t.levers;
  for (const k of ["conversion", "recruitment", "retention"] as LeverKey[]) {
    const l = L(k);
    if (!comparable(d, k)) continue;
    const behind = l.status === "behind" || l.status === "far behind";
    if (!behind) continue;
    let impact: number | null = null;
    if (k === "conversion" && med.conversion !== null && tv.conversion !== null) impact = (med.conversion - tv.conversion) * t.video_count;
    if (k === "recruitment" && med.creators !== null && tv.recruitment !== null && tv.retention !== null && tv.conversion !== null) impact = (med.creators - tv.recruitment) * tv.retention * tv.conversion;
    if (k === "retention" && med.posting !== null && tv.retention !== null && tv.recruitment !== null && tv.conversion !== null) impact = (med.posting - tv.retention) * tv.recruitment * tv.conversion;
    const title = k === "conversion"
      ? `${int(t.video_count)} videos earn ${pct(l.pctOfMedian)} of the peer median per video`
      : k === "recruitment"
        ? `${int((med.creators ?? 0) - (l.value ?? 0))} creators short of the peer median`
        : `${ratioPct(l.value)} posting rate against ${ratioPct(med.posting)} for similar brands`;
    cands.push({
      cls: clsOf(l.status), kind: "action", impact,
      title,
      desc: `${todo[k]}${impact !== null && impact > 0 ? ` Closing the gap is worth about ${money(impact)} a month.` : ""}`,
    });
  }
  const c = d.catalog;
  if (c && c.top1Share !== null && c.top1Share >= opts.catalogMaterialShare && c.rows.length > 1) {
    cands.push({
      cls: "a", kind: "action", impact: null,
      title: `${ratioPct(c.top1Share)} of listing sales sit on one listing`,
      desc: `${esc(c.rows[0]!.name)} carries ${ratioPct(c.top1Share)} of lifetime listing sales. Give the next listing, ${esc(c.rows[1]!.name)}, a brief of its own so one product stops carrying the shop.`,
    });
  }
  const tr = d.trajectory;
  const weeks = tr.weeks;
  const lastIdx = weeks.length - 1;
  if (lastIdx >= 1 && tr.peakIdx !== lastIdx && tr.lastVsPeakPct !== null && tr.lastVsPeakPct <= -10) {
    const peak = weeks[tr.peakIdx]!, last = weeks[lastIdx]!;
    cands.push({
      cls: tr.lastVsPeakPct <= -30 ? "r" : "a", kind: "action", impact: (peak.gmv - last.gmv) * 4,
      title: `${pct(Math.abs(tr.lastVsPeakPct))} below the six-week peak`,
      desc: `Weekly sales fell from ${money(peak.gmv)} in the week of ${weekLabel(peak.range)} to ${money(last.gmv)}. Re-activate the creators who posted in the peak week.`,
    });
  }
  for (const k of ["conversion", "sales"] as LeverKey[]) {
    const l = L(k);
    if (l.status !== "ahead") continue;
    cands.push({
      cls: "g", kind: "hold", impact: null,
      title: `${pct(l.pctOfMedian)} of the peer median on ${LEVER_META[k].unit}: hold it`,
      desc: k === "conversion"
        ? `${money(l.value)} per video against ${money(med.conversion)}. Keep the current brief and product focus while the other moves land.`
        : `${money(l.value)} in ${D} days against a peer median of ${money(med.gmv)}. No direct action.`,
    });
  }
  if (lastIdx >= 1 && tr.peakIdx === lastIdx) {
    const first = weeks[0]!, last = weeks[lastIdx]!;
    cands.push({
      cls: "g", kind: "hold", impact: null,
      title: `${int(last.videos)} videos in the latest week, a six-week high`,
      desc: `Weekly sales moved from ${money(first.gmv)} to ${money(last.gmv)} and videos from ${int(first.videos)} to ${int(last.videos)} over six weeks. Keep the posting cadence.`,
    });
  }
  for (const k of ["recruitment", "retention"] as LeverKey[]) {
    if (comparable(d, k)) continue;
    const l = L(k);
    cands.push({
      cls: "g", kind: "hold", impact: null,
      title: k === "recruitment" ? `${int(l.value)} creators posted in the window: keep the pipeline full` : `${one(l.value)} videos per posting creator: track it weekly`,
      desc: todo[k],
    });
  }
  const ranked = cands
    .map((x, i) => ({ x, i }))
    .sort((a, b) => {
      if (a.x.kind !== b.x.kind) return a.x.kind === "action" ? -1 : 1;
      const ai = a.x.impact ?? -Infinity, bi = b.x.impact ?? -Infinity;
      if (ai !== bi) return bi - ai;
      if (SEVERITY[a.x.cls] !== SEVERITY[b.x.cls]) return SEVERITY[a.x.cls] - SEVERITY[b.x.cls];
      return a.i - b.i;
    })
    .map((r) => r.x)
    .slice(0, 4);
  if (ranked.length < 4) throw new Error(`gap-rules: only ${ranked.length} step candidates; the template needs 4`);
  const weekTags = ["WEEK 1", "WEEK 2", "WEEKS 3-4", "WEEKS 3-4"];
  let ai = 0;
  const steps: Step[] = ranked.map((x) => ({ cls: x.cls, tag: x.kind === "action" ? weekTags[ai++]! : "ONGOING", title: x.title, desc: x.desc }));

  // ---- competitor snapshot (standalone read of the cohort) --------------------
  const leader = d.leaders[0];
  const thin = d.peers.filter((p) => p.video_count < 10).length;
  const peerRead =
    (leader ? `${esc(leader.brand_name)} tops the ${cat} page at ${money(leader.gmv)} in ${D}-day sales on ${int(leader.video_count)} videos. ` : "") +
    `The median peer sells ${money(med.gmv)} on ${int(med.videos)} videos at ${money(med.conversion)} per video` +
    (thin ? `; ${int(thin)} of the ${int(n)} peers posted fewer than 10 videos in the window.` : ".");

  // ---- trajectory ---------------------------------------------------------------
  const first = weeks[0], last = weeks[lastIdx];
  let trajHeadline: string;
  if (!first || !last) trajHeadline = `0 weeks of shop stats this run`;
  else if (tr.peakIdx === lastIdx) {
    const growth = first.gmv > 0 ? ((last.gmv - first.gmv) / first.gmv) * 100 : null;
    trajHeadline = growth !== null
      ? `${pct(Math.abs(growth))} ${growth >= 0 ? "up" : "down"} over ${weeks.length} weeks, peaking in the latest week`
      : `${weeks.length} weeks, peaking in the latest week at ${money(last.gmv)}`;
  } else {
    trajHeadline = `${pct(Math.abs(tr.lastVsPeakPct ?? 0))} below its ${weeks.length}-week peak`;
  }
  let trajNote = `Shop basis: ${weeks.length} seven-day windows of affiliate GMV and videos posted from ${B}'s own stats.`;
  if (first && last && first.videos > 0 && first.gmv > 0 && last.videos > 0) {
    const vg = (last.videos - first.videos) / first.videos, gg = (last.gmv - first.gmv) / first.gmv;
    if (vg > 0 && vg > 2 * Math.max(gg, 0)) {
      trajNote += ` Videos grew faster than sales (${signed(vg * 100)} against ${signed(gg * 100)}), so GMV per video moved from ${money(first.gmv / first.videos)} to ${money(last.gmv / last.videos)} a week.`;
    } else {
      trajNote += ` Weekly sales moved ${signed(gg * 100)} and videos ${signed(vg * 100)} from the first week to the latest.`;
    }
  }

  // ---- catalog ------------------------------------------------------------------
  let catalogHeadline: string, catalogNote: string;
  if (!c || !c.rows.length) {
    catalogHeadline = `0 listings returned this run`;
    catalogNote = `The listings feed returned nothing for ${B} this run, so catalog concentration is unscored.`;
  } else {
    catalogHeadline = c.rows.length > 1
      ? `${ratioPct(c.top1Share)} of listing sales on the top listing`
      : `1 listing carries all listing sales`;
    catalogNote = `Lifetime sales are price times lifetime units sold; the listings feed carries no windowed revenue. ` +
      `The top ${Math.min(3, c.rows.length)} listings hold ${ratioPct(c.top3Share)}. ` +
      (c.inactive ? `${int(c.inactive)} of ${int(c.rows.length)} listings are marked not live.` : `All ${int(c.rows.length)} listings are live.`);
  }

  // ---- cohort ------------------------------------------------------------------
  const sel = d.selection;
  const cohortDescription = sel.mode === "config"
    ? `the ${int(n)} configured peers in ${cat}`
    : `the ${int(n)} ${cat} brands nearest ${B} in ${D}-day sales${sel.supplemented ? ", filled with the next-nearest because fewer sit within the size band" : ""}`;
  const peerList = d.peers.map((p) => `${esc(p.brand_name)} (${money(p.gmv)})`).join(", ");
  const top = [...d.peers].sort((a, b) => b.gmv - a.gmv)[0]!;
  const cohortCompositionNote =
    `Peers: ${peerList}. ` +
    (d.scale.outsideBand.length
      ? `${int(d.scale.outsideBand.length)} of the ${int(n)} sit outside a 10x sales band of ${B}'s ${money(t.gmv)}. `
      : `All ${int(n)} sit inside a 10x sales band of ${B}'s ${money(t.gmv)}. `) +
    (top.gmv < t.gmv
      ? `The largest peer, ${esc(top.brand_name)}, sells ${ratioPct(top.gmv / t.gmv)} of ${B}'s ${D}-day GMV, so the medians here are a low bar.`
      : `The largest peer, ${esc(top.brand_name)}, sells ${one(top.gmv / Math.max(t.gmv, 1))}x ${B}'s ${D}-day GMV.`);
  const bolded = (s: string) => {
    const m = /^(.+?\.)(\s+.*)?$/s.exec(s);
    return m ? `<b>${m[1]}</b>${m[2] ?? ""}` : `<b>${s}</b>`;
  };
  const basis = d.selfRow
    ? [] // the shop-stats caveat in d.caveats covers the basis
    : [`Creator counts are attached rosters. The marketplace creator count is cumulative for every brand, including ${B}, while sales and videos are windowed. Retention therefore reads as the share of each roster producing inside the window, and a growing roster pulls it down even at flat output.`];
  const caveats = [
    ...basis,
    ...d.caveats.map(esc),
    `The posting rate counts videos per creator. One creator posting three times counts as three, so a high rate can come from a few prolific creators.`,
    ...(d.selection.supplemented || d.selection.caveat ? [] : [`The cohort is the ${int(n)} brands nearest ${B} in ${D}-day sales, all within a 10x band; no scale adjustment was needed.`]),
  ].map(bolded);

  // ---- recruitment math note ------------------------------------------------------
  const rate = d.funnel?.postRate ?? null;
  const recruitmentMathNote = d.capacity === null
    ? `Not sized: ${B} has not stated a monthly sample capacity.` +
      (rate !== null ? ` Once it does, this table sizes it at the measured ${ratioPct(rate)} sample-to-post rate and ${money(t.levers.conversion)} per video, both from the shop's own data.` : "")
    : rate === null
      ? `Not sized: the sample funnel was unavailable this run, so there is no measured sample-to-post rate to size ${int(d.capacity)} samples a month with.`
      : `Sized on a stated capacity of ${int(d.capacity)} samples a month at the measured ${ratioPct(rate)} sample-to-post rate (band ${ratioPct(rate * opts.activationBand[0])} to ${ratioPct(rate * opts.activationBand[2])}) and ${money(t.levers.conversion)} per video.`;

  return {
    thesis,
    heroLabel: hero.status === "ahead" ? `${HERO_LABEL[heroKey]}, the narrowest lead` : HERO_LABEL[heroKey],
    heroValue: leverValue(heroKey, hero.value),
    heroNorm: leverValue(heroKey, hero.median),
    gap, todo, stratChip, steps, peerRead,
    trajHeadline, trajNote, catalogHeadline, catalogNote,
    cohortDescription, cohortCompositionNote, caveats, recruitmentMathNote,
  };
}
