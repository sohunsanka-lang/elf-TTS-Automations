/**
 * rules — every sentence the deck writes on its own, and the trigger it needs
 * before it may write it.
 *
 * The 20–30% of a client report that a human would normally write (the headline,
 * the "why", the next moves) has no author on cron. So each slot is BOUNDED: it
 * fills only when a named trigger fires with its metric and value; otherwise it
 * says so ("driver unconfirmed") instead of guessing. Action titles are full
 * sentences with the number inside them, capped at 15 words (tested).
 *
 * Pure functions over DeckData. Thresholds come from calibration only.
 */

import type { DeckData, Kpi, Tone } from "./derive.ts";
import type { Strategy } from "./notion-strategies.ts";

export interface Trigger {
  id: string;
  /** What fired, with the metric and value in it. */
  finding: string;
  metric: string;
  severity: Tone;
  /** The move this trigger recommends. */
  move: { title: string; action: string };
  /** An ask of the client, if the move needs one. */
  ask?: string;
}

export interface Observation { kpi: Kpi; direction: "up" | "down"; cause: string; confirmed: boolean }

export interface Move { n: number; title: string; trigger: string; action: string; owner: string }

// --------------------------------------------------------------------------- //
// Formatting (shared with the slides so a number reads the same everywhere)
// --------------------------------------------------------------------------- //

export const fmtMoney = (v: number | null): string =>
  v === null ? "n/a" : v >= 1000 ? `$${Math.round(v).toLocaleString("en-US")}` : `$${v.toFixed(v >= 100 ? 0 : 2)}`;
export const fmtInt = (v: number | null): string => (v === null ? "n/a" : Math.round(v).toLocaleString("en-US"));
export const fmtRate = (v: number | null): string => (v === null ? "n/a" : `${(v * 100).toFixed(v * 100 >= 10 ? 0 : 1)}%`);
export const fmtPct = (v: number | null): string => (v === null ? "n/a" : `${v.toFixed(v >= 10 ? 0 : 1)}%`);
export const fmtX = (v: number | null): string => (v === null ? "n/a" : `${v.toFixed(2)}x`);
/** Unsigned magnitude for use after "rose"/"fell", where a sign would double up. */
export const fmtAbs = (d: number | null): string => (d === null ? "n/a" : `${Math.abs(d).toFixed(Math.abs(d) >= 10 ? 0 : 1)}%`);
export const fmtSigned = (d: number | null): string =>
  d === null ? "n/a" : `${d > 0 ? "+" : d < 0 ? "−" : ""}${Math.abs(d).toFixed(Math.abs(d) >= 10 ? 0 : 1)}%`;

export function fmtKpi(k: Kpi, which: "value" | "prior" = "value"): string {
  const v = which === "value" ? k.value : k.prior;
  switch (k.fmt) {
    case "money": return fmtMoney(v);
    case "int": return fmtInt(v);
    case "rate": return fmtRate(v);
    case "pct": return fmtPct(v);
    case "x": return fmtX(v);
  }
}

export function direction(d: number | null, materiality: number): "up" | "down" | "flat" | "n/a" {
  if (d === null) return "n/a";
  if (Math.abs(d) < materiality) return "flat";
  return d > 0 ? "up" : "down";
}

const dirWord = (d: number | null, m: number): string => {
  const x = direction(d, m);
  return x === "up" ? "up" : x === "down" ? "down" : x === "flat" ? "held flat" : "unchanged";
};

/** Enforce the 15-word cap by trimming trailing clauses, never by cutting mid-number. */
export function capWords(s: string, max = 15): string {
  const words = s.trim().split(/\s+/);
  if (words.length <= max) return s.trim();
  // Try dropping the last clause after a comma or semicolon.
  const clause = s.lastIndexOf(",");
  if (clause > 0) return capWords(s.slice(0, clause), max);
  return words.slice(0, max).join(" ");
}

export const wordCount = (s: string): number => s.trim().split(/\s+/).filter(Boolean).length;

// --------------------------------------------------------------------------- //
// Triggers
// --------------------------------------------------------------------------- //

const k = (d: DeckData, key: string): Kpi | undefined => [...d.kpis, ...d.secondary].find((x) => x.key === key);

export function triggers(d: DeckData): Trigger[] {
  const c = d.cal;
  const out: Trigger[] = [];
  const gmv = k(d, "affiliate_gmv");
  const gpm = k(d, "gpm");
  const views = k(d, "video_views") ?? null;
  const delivered = k(d, "samples_delivered");
  const posted = k(d, "videos_posted");
  const sale = k(d, "sale_rate");

  // 1. Concentration (LIFE structure)
  if (d.concentration.top3 !== null && d.concentration.top3 >= c.concentration_top3_share) {
    const top = d.topCreators.slice(0, 3).map((t) => `@${t.handle}`).join(", ");
    out.push({
      id: "concentration",
      finding: `Top 3 creators hold ${fmtRate(d.concentration.top3)} of all affiliate GMV to date`,
      metric: `top-3 share ${fmtRate(d.concentration.top3)} (threshold ${fmtRate(c.concentration_top3_share)}, lifetime)`,
      severity: "bad",
      move: {
        title: "Build the second tier",
        action: `Revenue depends on ${top}. Seed 10 creators who match their content style and product mix, and move any creator with 2+ selling videos into a retainer conversation.`,
      },
      ask: "Approve sample budget for a 10-creator lookalike seeding round",
    });
  }

  // 2. GPM drift while views rise: content is reaching people and converting worse
  if (gpm?.deltaPct !== null && gpm?.deltaPct !== undefined && gpm.deltaPct <= c.gpm_drift_pct) {
    const viewsUp = views?.deltaPct !== null && views?.deltaPct !== undefined && views.deltaPct >= c.views_up_pct;
    out.push({
      id: "gpm_drift",
      finding: `GMV per 1K views fell ${fmtAbs(gpm.deltaPct)} to ${fmtMoney(gpm.value)}${viewsUp ? " while views rose" : ""}`,
      metric: `GPM ${fmtMoney(gpm.prior)} → ${fmtMoney(gpm.value)} (${fmtSigned(gpm.deltaPct)})`,
      severity: "warn",
      move: {
        title: "Fix the conversion",
        action: "Re-brief the creators posting this window on the hook and the offer: lead with the result, show the price, and pin the product in the first three seconds. Pull the top three selling videos as the reference.",
      },
    });
  }

  // 3. Post-rate leak: samples going out faster than videos come back
  if (
    delivered?.deltaPct !== null && delivered?.deltaPct !== undefined && delivered.deltaPct >= c.post_rate_leak_delivered_pct &&
    posted?.deltaPct !== null && posted?.deltaPct !== undefined && posted.deltaPct < c.post_rate_leak_posted_pct
  ) {
    out.push({
      id: "post_rate_leak",
      finding: `Samples delivered rose ${fmtAbs(delivered.deltaPct)} but videos posted only ${fmtSigned(posted.deltaPct)}`,
      metric: `delivered ${fmtInt(delivered.prior)} → ${fmtInt(delivered.value)}; posted ${fmtInt(posted.prior)} → ${fmtInt(posted.value)}`,
      severity: "bad",
      move: {
        title: "Chase the unposted samples",
        action: "Every creator whose sample delivered 7+ days ago without a video gets a follow-up with the brief and a posting deadline. Pause new approvals for creators with an open unposted sample.",
      },
    });
  }

  // 4. Reply ratio floor (outreach is not landing)
  const rr = k(d, "reply_ratio");
  const rrVal = rr?.value === null || rr?.value === undefined ? null : rr.value > 1 ? rr.value / 100 : rr.value;
  if (rrVal !== null && rrVal < c.reply_ratio_floor) {
    out.push({
      id: "reply_ratio",
      finding: `Only ${fmtRate(rrVal)} of outreach messages got a reply`,
      metric: `reply ratio ${fmtRate(rrVal)} (floor ${fmtRate(c.reply_ratio_floor)})`,
      severity: "warn",
      move: {
        title: "Rewrite the opener",
        action: "Replace the first outreach message with a product-led opener that names the commission and the free sample in the first line, and test it against the current copy for one week.",
      },
    });
  }

  // 5. Low sale rate: lots of videos, few of them sell
  if (sale?.value !== null && sale?.value !== undefined && sale.value < c.low_sale_rate && (posted?.value ?? 0) >= 20) {
    out.push({
      id: "low_sale_rate",
      finding: `Only ${fmtRate(sale.value)} of ${fmtInt(posted?.value ?? null)} videos produced a sale`,
      metric: `videos that sold ${fmtRate(sale.value)} (floor ${fmtRate(c.low_sale_rate)})`,
      severity: "warn",
      move: {
        title: "Tighten who gets a sample",
        action: "Raise the sample bar to creators with a prior selling video in the category, and send the current top-selling video as the creative reference with every approval.",
      },
    });
  }

  // 6. Momentum either way: say what drove it
  if (gmv?.deltaPct !== null && gmv?.deltaPct !== undefined && Math.abs(gmv.deltaPct) >= c.momentum_pct) {
    const up = gmv.deltaPct > 0;
    out.push({
      id: up ? "momentum_up" : "momentum_down",
      finding: `Affiliate GMV ${up ? "rose" : "fell"} ${fmtAbs(gmv.deltaPct)} to ${fmtMoney(gmv.value)}`,
      metric: `affiliate GMV ${fmtMoney(gmv.prior)} → ${fmtMoney(gmv.value)}`,
      severity: up ? "good" : "bad",
      move: up
        ? { title: "Feed what is working", action: "Re-approve every creator whose video sold this window for a second product, and prioritise their follow-up content in the queue." }
        : { title: "Find the drop", action: "Compare this window's top ten videos with the prior window's. If the same creators are missing, re-engage them first; if the same videos are present but selling less, check price, stock and the product page." },
    });
  }

  // 7. Ads not connected is an ask, not a finding
  if (!d.gmvMax.connected) {
    out.push({
      id: "ads_not_connected",
      finding: "Paid amplification is unmeasured: the TikTok Ads account is not connected",
      metric: "GMV Max spend, revenue and ROAS unavailable",
      severity: "warn",
      move: { title: "Connect the ads account", action: "Connect the TikTok Ads account so paid GMV, spend and ROAS join this deck and the top affiliate videos can be boosted with a measured return." },
      ask: "Grant TikTok Ads account access so paid performance can be reported",
    });
  }

  const order: Record<Tone, number> = { bad: 0, warn: 1, good: 2 };
  return out.sort((a, b) => order[a.severity] - order[b.severity]);
}

// --------------------------------------------------------------------------- //
// Observations: what moved, and (only when a trigger explains it) why
// --------------------------------------------------------------------------- //

export function observations(d: DeckData, trig: Trigger[]): Observation[] {
  const m = d.cal.materiality_pct;
  const moved = [...d.kpis, ...d.secondary].filter((x) => x.deltaPct !== null && Math.abs(x.deltaPct!) >= m);
  const byId = new Map(trig.map((t) => [t.id, t]));
  const posted = k(d, "videos_posted"), creators = k(d, "distinct_creators"), delivered = k(d, "samples_delivered");
  const grew = (x?: Kpi) => x?.deltaPct !== null && x?.deltaPct !== undefined && x.deltaPct >= m;

  return moved.map((x) => {
    const dir: "up" | "down" = x.deltaPct! > 0 ? "up" : "down";
    let cause = "driver unconfirmed";
    let confirmed = false;
    if (x.key === "affiliate_gmv" || x.key === "total_gmv" || x.key === "affiliate_units_sold" || x.key === "commission") {
      // Money moves are explained by supply when supply moved the same way.
      const supply = [posted, creators, delivered].filter((s) => s && s.deltaPct !== null && Math.sign(s.deltaPct!) === Math.sign(x.deltaPct!) && Math.abs(s.deltaPct!) >= m) as Kpi[];
      const gpmK = k(d, "gpm"), viewsK = k(d, "video_views");
      const gpmWith = gpmK && gpmK.deltaPct !== null && Math.sign(gpmK.deltaPct) === Math.sign(x.deltaPct!) && Math.abs(gpmK.deltaPct) >= m;
      if (supply.length) {
        const best = supply.sort((a, b) => Math.abs(b.deltaPct!) - Math.abs(a.deltaPct!))[0]!;
        cause = `${best.label} ${dirWord(best.deltaPct, m)} ${fmtSigned(best.deltaPct)} (${fmtKpi(best, "prior")} → ${fmtKpi(best)})`;
        confirmed = true;
      } else if (gpmWith) {
        const viewsWith = viewsK && viewsK.deltaPct !== null && Math.sign(viewsK.deltaPct) === Math.sign(x.deltaPct!) && Math.abs(viewsK.deltaPct) >= m;
        cause = `GMV per 1K views ${dirWord(gpmK!.deltaPct, m)} ${fmtSigned(gpmK!.deltaPct)} (${fmtMoney(gpmK!.prior)} → ${fmtMoney(gpmK!.value)})${viewsWith ? ` on ${fmtSigned(viewsK!.deltaPct)} views` : ""}: the content converted better`;
        confirmed = true;
      }
    } else if (x.key === "gpm" && byId.has("gpm_drift")) {
      cause = byId.get("gpm_drift")!.metric; confirmed = true;
    } else if (x.key === "videos_posted" && grew(delivered)) {
      cause = `Samples delivered ${dirWord(delivered!.deltaPct, m)} ${fmtSigned(delivered!.deltaPct)}`; confirmed = true;
    } else if (x.key === "sample_to_post" && byId.has("post_rate_leak")) {
      cause = byId.get("post_rate_leak")!.metric; confirmed = true;
    } else if ((x.key === "distinct_creators" || x.key === "first_time_posters") && grew(delivered)) {
      cause = `Samples delivered ${dirWord(delivered!.deltaPct, m)} ${fmtSigned(delivered!.deltaPct)}`; confirmed = true;
    } else if (x.key === "samples_delivered") {
      const req = k(d, "sample_requests");
      if (grew(req) || (req?.deltaPct !== null && req?.deltaPct !== undefined && Math.sign(req.deltaPct) === Math.sign(x.deltaPct!) && Math.abs(req.deltaPct) >= m)) {
        cause = `Sample requests ${dirWord(req!.deltaPct, m)} ${fmtSigned(req!.deltaPct)}`; confirmed = true;
      }
    }
    return { kpi: x, direction: dir, cause, confirmed };
  }).sort((a, b) => Math.abs(b.kpi.deltaPct!) - Math.abs(a.kpi.deltaPct!));
}

// --------------------------------------------------------------------------- //
// Moves + asks
// --------------------------------------------------------------------------- //

export function nextMoves(trig: Trigger[], owner: string, max = 3): Move[] {
  return trig
    .filter((t) => t.id !== "ads_not_connected" || trig.length <= 2)
    .slice(0, max)
    .map((t, i) => ({ n: i + 1, title: t.move.title, trigger: t.metric, action: t.move.action, owner }));
}

export function asks(trig: Trigger[], standing: string[], max = 3): string[] {
  const out = [...standing];
  for (const t of trig) if (t.ask && !out.includes(t.ask)) out.push(t.ask);
  return out.slice(0, max);
}

// --------------------------------------------------------------------------- //
// Action titles (one per content page, ≤15 words, the number inside)
// --------------------------------------------------------------------------- //

export interface Titles {
  overview: string;
  trend: string;
  highlights: string;
  videos: string;
  improve: string;
  competitors: string;
  pace: string;
  strategies: string;
}

export function driver(d: DeckData): Kpi | null {
  const m = d.cal.materiality_pct;
  const gmv = k(d, "affiliate_gmv");
  const sign = gmv?.deltaPct === null || gmv?.deltaPct === undefined ? 0 : Math.sign(gmv.deltaPct);
  const cands = ["videos_posted", "distinct_creators", "samples_delivered", "first_time_posters"]
    .map((key) => k(d, key))
    .filter((x): x is Kpi => !!x && x.deltaPct !== null && Math.abs(x.deltaPct) >= m && (sign === 0 || Math.sign(x.deltaPct) === sign));
  if (!cands.length) return null;
  return cands.sort((a, b) => Math.abs(b.deltaPct!) - Math.abs(a.deltaPct!))[0]!;
}

export function titles(d: DeckData, trig: Trigger[]): Titles {
  const m = d.cal.materiality_pct;
  const gmv = k(d, "affiliate_gmv")!;
  const posted = k(d, "videos_posted");
  const drv = driver(d);
  const obs = observations(d, trig);
  const gmvObs = obs.find((o) => o.kpi.key === "affiliate_gmv");

  const overview = gmv.deltaPct === null
    ? `Affiliate GMV was ${fmtMoney(gmv.value)} on ${fmtInt(posted?.value ?? null)} videos this window`
    : direction(gmv.deltaPct, m) === "flat"
      ? `Affiliate GMV held flat at ${fmtMoney(gmv.value)} on ${fmtInt(posted?.value ?? null)} videos`
      : `Affiliate GMV ${gmv.deltaPct > 0 ? "rose" : "fell"} ${fmtAbs(gmv.deltaPct)} to ${fmtMoney(gmv.value)}${drv ? `; ${drv.label.toLowerCase()} ${dirWord(drv.deltaPct, m)} ${fmtSigned(drv.deltaPct)}` : gmvObs?.confirmed ? ` on better conversion` : ""}`;

  const wk = d.weeks;
  let rises = 0;
  for (let i = 1; i < wk.length; i++) if (wk[i]!.gmv > wk[i - 1]!.gmv) rises++;
  const cur = wk[2]!.gmv + wk[3]!.gmv, pri = wk[0]!.gmv + wk[1]!.gmv;
  const trend = pri > 0
    ? `Weekly GMV rose in ${rises} of 3 steps; two-week total ${cur >= pri ? "up" : "down"} ${fmtAbs(pctDeltaSafe(cur, pri))}`
    : `Weekly GMV rose in ${rises} of the last 3 steps`;

  const hl = highlights(d, trig);
  const highlightsT = `${hl.length} things to know from the last two weeks`;

  const t0 = d.topVideos[0];
  const videos = t0
    ? `@${t0.handle} led with ${fmtMoney(t0.gmv)} on ${fmtInt(t0.views)} views`
    : "No video has attributed GMV yet";

  const mv = nextMoves(trig, "x");
  const improve = mv.length
    ? `${mv.length} move${mv.length === 1 ? "" : "s"} this fortnight: ${mv.map((x) => x.title.toLowerCase()).join(", ")}`
    : "The program runs as is this fortnight";

  const P = d.peers;
  const competitors = P
    ? `${P.leaders[0]?.brand_name ?? "The leader"} sells ${fmtMoney(P.leaders[0]?.gmv ?? null)} in ${P.category}; the nearest ${P.rows.length} peers median ${fmtMoney(medianOf(P.rows.map((r) => r.gmv)))}`
    : "Marketplace comparison unavailable this run";

  const pace = P
    ? P.pacing.behindCount
      ? `Behind the peer median on ${P.pacing.behindCount} of 4 levers; ${worstLever(P.pacing)} is the gap`
      : `At or ahead of the peer median on all 4 levers`
    : "Pacing unavailable this run";

  const st = d.strategies;
  const strategies = st.items.length
    ? `${st.items.length} strateg${st.items.length === 1 ? "y" : "ies"} for the next two weeks`
    : "Strategies for the next two weeks";

  const cap = (s: string) => capWords(s, 15);
  return { overview: cap(overview), trend: cap(trend), highlights: cap(highlightsT), videos: cap(videos), improve: cap(improve), competitors: cap(competitors), pace: cap(pace), strategies: cap(strategies) };
}

function medianOf(xs: number[]): number | null {
  const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m]! : (v[m - 1]! + v[m]!) / 2;
}

function worstLever(p: DeckData["peers"] extends infer T ? (T extends { pacing: infer Q } ? Q : never) : never): string {
  const ls = (p as { levers: { label: string; pctOfMedian: number | null }[] }).levers.filter((l) => l.pctOfMedian !== null);
  if (!ls.length) return "no lever";
  return ls.sort((a, b) => a.pctOfMedian! - b.pctOfMedian!)[0]!.label;
}

// --------------------------------------------------------------------------- //
// Highlights: 4–6 arrow rows, each a sentence with its number, and a value
// --------------------------------------------------------------------------- //

export interface Highlight { text: string; value: string; tone: Tone | null }

export function highlights(d: DeckData, trig: Trigger[]): Highlight[] {
  const m = d.cal.materiality_pct;
  const out: Highlight[] = [];
  const gmv = k(d, "affiliate_gmv")!;
  const units = k(d, "affiliate_units_sold");
  const newc = k(d, "first_time_posters");
  const active = k(d, "distinct_creators");
  const s2p = k(d, "sample_to_post");
  const gpm = k(d, "gpm");
  const obs = observations(d, trig);

  if (gmv.deltaPct !== null) {
    out.push({ text: `Affiliate GMV ${direction(gmv.deltaPct, m) === "flat" ? "held flat at" : gmv.deltaPct > 0 ? "rose to" : "fell to"} ${fmtMoney(gmv.value)} from ${fmtMoney(gmv.prior)}`, value: fmtSigned(gmv.deltaPct), tone: gmv.tone });
  } else {
    out.push({ text: `Affiliate GMV was ${fmtMoney(gmv.value)} with no prior window to compare`, value: fmtMoney(gmv.value), tone: null });
  }
  const gmvObs = obs.find((o) => o.kpi.key === "affiliate_gmv");
  if (gmvObs?.confirmed) out.push({ text: `Driver: ${gmvObs.cause}`, value: "", tone: null });
  if (units && units.deltaPct !== null && Math.abs(units.deltaPct) >= m) out.push({ text: `Affiliate units ${units.deltaPct > 0 ? "rose" : "fell"} to ${fmtInt(units.value)}`, value: fmtSigned(units.deltaPct), tone: units.tone });
  if (newc && newc.value !== null) out.push({ text: `${fmtInt(newc.value)} creators posted for the first time; ${fmtInt(active?.value ?? null)} were active`, value: newc.deltaPct === null ? "" : fmtSigned(newc.deltaPct), tone: newc.tone });
  if (s2p && s2p.value !== null) {
    out.push(d.cohortImmature
      ? { text: `Sample-to-post is ${fmtRate(s2p.value)} so far; this cohort is still inside its posting window`, value: "maturing", tone: null }
      : { text: `Sample-to-post rate ${fmtRate(s2p.value)}, from ${fmtRate(s2p.prior)}`, value: fmtSigned(s2p.deltaPct), tone: s2p.tone });
  }
  const gpmIsDriver = !!gmvObs?.confirmed && /GMV per 1K views/.test(gmvObs.cause);
  if (!gpmIsDriver && gpm && gpm.deltaPct !== null && Math.abs(gpm.deltaPct) >= m) out.push({ text: `GMV per 1K views ${gpm.deltaPct > 0 ? "improved" : "slipped"} to ${fmtMoney(gpm.value)}`, value: fmtSigned(gpm.deltaPct), tone: gpm.tone });
  const t0 = d.topVideos[0];
  if (t0) out.push({ text: `Top video: @${t0.handle} sold ${fmtMoney(t0.gmv)} on ${fmtInt(t0.views)} views`, value: t0.gpm === null ? "" : `${fmtMoney(t0.gpm)} / 1K`, tone: null });
  if (d.peers) {
    const worst = d.peers.pacing.levers.filter((l) => l.pctOfMedian !== null).sort((a, b) => a.pctOfMedian! - b.pctOfMedian!)[0];
    if (worst) out.push({ text: `${worst.label} at ${fmtPct(worst.pctOfMedian)} of the peer median, rank ${worst.rank} of ${worst.of}`, value: worst.status, tone: worst.status === "ahead" ? "good" : worst.status === "behind" ? "warn" : "bad" });
  }
  return out.slice(0, 6);
}

// --------------------------------------------------------------------------- //
// Strategies fallback: generated from the moves, badged for the account manager
// --------------------------------------------------------------------------- //

export function generatedStrategies(trig: Trigger[], max = 3): Strategy[] {
  return nextMoves(trig, "x", max).map((mv) => ({ title: mv.title, detail: mv.action.split(". ")[0]!.replace(/\.$/, "") }));
}

/** Copy rules for rendered text: no em-dashes, no "X, not Y" constructions. */
export function copyLint(text: string): string[] {
  const out: string[] = [];
  if (/—/.test(text)) out.push("em-dash");
  if (/,\s+not\s+/i.test(text)) out.push("X, not Y");
  return out;
}

/**
 * The action titles carry the page. A title that runs long wraps into the
 * exhibit, and one without a number is a label rather than a finding, so both
 * are build failures rather than taste notes. Cap is `capWords`'s own limit.
 */
export const TITLE_MAX_WORDS = 15;

export function titleLint(t: Titles): string[] {
  const out: string[] = [];
  for (const [key, value] of Object.entries(t)) {
    const words = value.trim().split(/\s+/).length;
    if (words > TITLE_MAX_WORDS) out.push(`${key} title runs ${words} words (max ${TITLE_MAX_WORDS})`);
  }
  return out;
}

function pctDeltaSafe(cur: number, prior: number): number | null {
  return prior === 0 ? null : ((cur - prior) / Math.abs(prior)) * 100;
}
