/**
 * slides — the thirteen pages of the biweekly review, in the fixed order the
 * skill promises, in the Skin D "panel deck" idiom.
 *
 *   1 Cover · 2 Divider Performance · 3 Overview · 4 Trending · 5 Highlights ·
 *   6 Top 3 creator videos · 7 What we are doing to improve GMV (the one accent
 *   page) · 8 Divider Competitors · 9 What competitors are doing · 10 How we
 *   pace · 11 Divider Next week · 12 Top strategies for next week · 13 Method
 *
 * Every content page: a breadcrumb pill, an ACTION TITLE (a full sentence with
 * the number in it), one exhibit, and a footer lane with the client, the source
 * (endpoint + window + pull date) and the page number.
 *
 * All text is escaped here. No vendor name appears in the output. Inline SVG
 * uses currentColor only; there is no hex in this file.
 */

import { esc } from "../lib/report-chassis/index.ts";
import type { DeckData, Kpi } from "./derive.ts";
import type { Narrative } from "./narrative.ts";
import type { Strategy } from "./notion-strategies.ts";
import {
  copyLint, fmtInt, fmtKpi, fmtMoney, fmtPct, fmtRate, fmtSigned, generatedStrategies, highlights, nextMoves, titles, triggers,
  type Move, type Trigger,
} from "./rules.ts";
import type { LogoInk } from "./logo-ink.ts";
import { label as wlabel, weekLabel } from "./windows.ts";

export const SLIDE_COUNT = 13;

export interface SlideContext {
  d: DeckData;
  narrative: Narrative;
  owner: string;
  logoDataUri: string | null;
  /** Light-ink marks sit bare on the dark panel; dark-ink marks get a light chip. */
  logoInk: LogoInk;
  pulled: string; // YYYY-MM-DD
}

// --------------------------------------------------------------------------- //
// Frame
// --------------------------------------------------------------------------- //

const crumb = (section: string) => `<span class="crumb">Biweekly<span class="sep">|</span>${esc(section)}</span>`;
const basisTag = (b: string) => `<span class="basis">${esc(b)}</span>`;

function foot(ctx: SlideContext, n: number, source: string): string {
  return `<footer class="slide-foot"><span>${esc(ctx.d.brand)} · TikTok Shop biweekly review</span><span>${esc(source)}</span><span class="pg">${n} / ${SLIDE_COUNT}</span></footer>`;
}

function slide(ctx: SlideContext, n: number, o: { section: string; title: string; tags?: string[]; body: string; source: string; cls?: string; exhibitCls?: string }): string {
  return `<section class="slide${o.cls ? ` ${o.cls}` : ""}">
<div class="slide-top">${crumb(o.section)}<div class="tags">${(o.tags ?? []).map(basisTag).join("")}</div></div>
<h1 class="action">${esc(o.title)}</h1>
<div class="exhibit${o.exhibitCls ? ` ${o.exhibitCls}` : ""}">${o.body}</div>
${foot(ctx, n, o.source)}
</section>`;
}

const pillFor = (k: Kpi): string => {
  const cls = k.tone === "good" ? "pill-good" : k.tone === "bad" ? "pill-bad" : k.deltaPct === null ? "pill-flat" : "pill-info";
  return `<span class="pill ${cls}">${fmtSigned(k.deltaPct)}</span>`;
};

const statsSrc = (ctx: SlideContext) => {
  const d = ctx.d;
  return `POST /shop/stats · ${d.windows.current.from} → ${d.windows.current.to} vs ${d.windows.prior.from} → ${d.windows.prior.to} · pulled ${ctx.pulled}`;
};

function nextReviewDate(d: DeckData): string {
  const t = new Date(Date.UTC(+d.windows.lastSat.slice(0, 4), +d.windows.lastSat.slice(5, 7) - 1, +d.windows.lastSat.slice(8, 10)) + 14 * 86_400_000);
  return t.toISOString().slice(0, 10);
}

const trunc = (t: string, n = 70) => (t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t);

const dots = (cols: number, rows: number, on = 0) => {
  let s = `<div class="dots" style="--cols:${cols}">`;
  for (let i = 0; i < cols * rows; i++) s += `<i${i < on ? ' class="on"' : ""}></i>`;
  return s + "</div>";
};

// --------------------------------------------------------------------------- //
// 1. Cover + dividers
// --------------------------------------------------------------------------- //

function drows(ctx: SlideContext, section: string, progress: [boolean, boolean, boolean]): string {
  const d = ctx.d;
  const logo = ctx.logoDataUri ? `<img class="logo ink-${ctx.logoInk}" src="${ctx.logoDataUri}" alt="${esc(d.brand)}">` : `<span>${esc(d.brand)}</span>`;
  const year = d.windows.current.to.slice(0, 4);
  return `<div class="drows rows">
<div class="row"><span>Two weeks ending ${esc(wlabel(d.windows.current))}</span><span>Prepared ${esc(d.preparedAt)}</span></div>
<div class="row">${logo}<span class="year">${esc(year)}</span></div>
<div class="row"><span>${esc(section)}</span><span class="prog">${progress.map((p) => `<i${p ? ' class="on"' : ""}></i>`).join("")}</span></div>
</div>`;
}

function cover(ctx: SlideContext): string {
  const d = ctx.d;
  const chip = ctx.logoDataUri ? `<div class="logo-chip ink-${ctx.logoInk}"><img src="${ctx.logoDataUri}" alt="${esc(d.brand)}"></div>` : "";
  return `<section class="slide full cover"><div class="panel">
${crumb(d.brand)}
${chip}
<div class="brand display">${esc(d.brand)}</div>
<div class="sub">Biweekly review</div>
<div class="win">TikTok Shop affiliate program · two weeks ending <b>${esc(wlabel(d.windows.current))}</b><br>compared with ${esc(wlabel(d.windows.prior))}</div>
${drows(ctx, `${SLIDE_COUNT} pages`, [false, false, false])}
</div></section>`;
}

function divider(ctx: SlideContext, no: string, section: string, progress: [boolean, boolean, boolean]): string {
  return `<section class="slide full divider"><div class="panel">
${crumb(section)}
<div class="no display" style="margin-top:56px">${esc(no)}</div>
<div class="sec display">${esc(section)}</div>
${drows(ctx, section, progress)}
</div></section>`;
}

// --------------------------------------------------------------------------- //
// 3. Performance overview
// --------------------------------------------------------------------------- //

function overview(ctx: SlideContext, n: number, trig: Trigger[]): string {
  const d = ctx.d;
  const t = titles(d, trig);
  const gmv = d.kpis[0]!;
  const gpm = d.secondary.find((k) => k.key === "gpm");
  const rest = [...d.kpis.slice(1), ...(gpm ? [gpm] : [])].slice(0, 6);
  const tile = (k: Kpi, hero = false) => {
    const maturing = k.key === "sample_to_post" && d.cohortImmature;
    const pill = maturing ? `<span class="pill pill-flat">maturing</span>` : pillFor(k);
    const note = maturing ? "cohort still inside its posting window" : k.note;
    return `<div class="ktile${hero ? " hero" : ""}"><div class="lbl">${esc(k.label)}</div><div><div class="n">${fmtKpi(k)}</div><div class="d">${pill}<span>vs ${fmtKpi(k, "prior")} prior</span></div>${note && !hero ? `<div class="note">${esc(note)}</div>` : ""}</div></div>`;
  };
  const body = `<div class="kgrid">${tile(gmv, true)}${rest.map((k) => tile(k)).join("")}</div>`;
  return slide(ctx, n, { section: "Performance", title: t.overview, tags: ["WINDOW"], body, source: statsSrc(ctx) });
}

// --------------------------------------------------------------------------- //
// 4. Trending
// --------------------------------------------------------------------------- //

function barChart(ctx: SlideContext, key: "gmv" | "videos", ttl: string, fmt: (v: number) => string): string {
  const w = ctx.d.weeks;
  const max = Math.max(...w.map((x) => x[key]), 1);
  const H = 300;
  const hs = w.map((x) => Math.max(6, Math.round((x[key] / max) * H)));
  const cols = w.map((x, i) => `<div class="barcol"><div class="v">${fmt(x[key])}</div><div class="bar${x.current ? "" : " prior"}" style="height:${hs[i]}px"></div><div class="lb">${esc(weekLabel(x.label))}${x.current ? "" : "<br>prior"}</div></div>`).join("");
  const cur = w[2]![key] + w[3]![key], pri = w[0]![key] + w[1]![key];
  const dlt = pri > 0 ? ((cur - pri) / pri) * 100 : null;
  // Dotted connector from the taller prior bar to the taller current bar; label at the midpoint.
  const priorTop = 1 - Math.max(hs[0]!, hs[1]!) / (H + 60), curTop = 1 - Math.max(hs[2]!, hs[3]!) / (H + 60);
  const conn = dlt === null ? "" : `<svg class="conn" viewBox="0 0 100 100" preserveAspectRatio="none"><path class="l" d="M 37 ${(priorTop * 100).toFixed(1)} L 62 ${(curTop * 100).toFixed(1)}" vector-effect="non-scaling-stroke"/></svg><div style="position:absolute;left:50%;top:${(Math.min(priorTop, curTop) * 100 - 9).toFixed(1)}%;transform:translateX(-50%);font-size:14px;color:var(--blue);white-space:nowrap;background:var(--card);padding:0 6px;border-radius:6px">${fmtSigned(dlt)}</div>`;
  return `<div class="panel chart"><div class="ttl">${esc(ttl)}</div><div class="sum">${fmt(cur)} in the last two weeks, ${fmt(pri)} in the two before</div><div class="bars">${cols}${conn}</div></div>`;
}

function trending(ctx: SlideContext, n: number, trig: Trigger[]): string {
  const d = ctx.d;
  const t = titles(d, trig);
  const body = barChart(ctx, "gmv", "Affiliate GMV by week", (v) => fmtMoney(v)) + barChart(ctx, "videos", "Videos posted by week", (v) => fmtInt(v));
  return slide(ctx, n, { section: "Performance", title: t.trend, tags: ["WINDOW"], body, exhibitCls: "cols-2", source: `POST /shop/stats daily_counts · ${d.windows.prior.from} → ${d.windows.current.to} · pulled ${ctx.pulled}` });
}

// --------------------------------------------------------------------------- //
// 5. Highlights
// --------------------------------------------------------------------------- //

function highlightsSlide(ctx: SlideContext, n: number, trig: Trigger[]): string {
  const d = ctx.d, N = ctx.narrative;
  const t = titles(d, trig);
  const rows = N.highlights?.length
    ? N.highlights.map((s) => { const [tx, val = ""] = s.split("|"); return { text: tx!.trim(), value: val.trim(), tone: null as null }; })
    : highlights(d, trig);
  const body = `<div class="panel hl"><div class="rows">${rows.map((r) => `<div class="row"><span class="arw">→</span><span class="tx">${esc(r.text)}</span><span class="val${r.tone === "good" ? " pill pill-good" : r.tone === "bad" ? " pill pill-bad" : ""}">${esc(r.value)}</span></div>`).join("")}</div></div>`;
  return slide(ctx, n, { section: "Performance", title: t.highlights, tags: ["WINDOW"], body, source: `${statsSrc(ctx)} · videos: POST /timeseries/videos` });
}

// --------------------------------------------------------------------------- //
// 6. Top 3 creator videos
// --------------------------------------------------------------------------- //

function videoCards(ctx: SlideContext, n: number, trig: Trigger[]): string {
  const d = ctx.d;
  const t = titles(d, trig);
  const vids = d.topVideos.slice(0, 3);
  const cards = vids.map((v, i) => {
    const id = /\/video\/(\d+)/.exec(v.url ?? "")?.[1] ?? "";
    const th = d.thumbs[id]?.dataUri ?? null;
    const frame = th ? `<img src="${th}" alt="">` : dots(12, 8, 0);
    const open = v.url ? ` href="${esc(v.url)}"` : "";
    return `<${v.url ? "a" : "div"} class="vcard"${open}><div class="frame">${frame}<span class="rank">${i + 1}</span></div><div class="meta"><div class="h">@${esc(v.handle)}</div><div class="t">${esc(trunc(v.title || d.thumbs[id]?.caption || "(untitled)", 60))}</div><div class="g">${fmtMoney(v.gmv)}</div><div class="s">${fmtInt(v.views)} views · ${fmtInt(v.units)} units${v.gpm === null ? "" : ` · ${fmtMoney(v.gpm)} per 1K views`}${v.posted ? ` · posted ${esc(v.posted)}` : ""}</div></div></${v.url ? "a" : "div"}>`;
  }).join("");
  const body = vids.length
    ? `<div class="vcards">${cards}</div>`
    : `<div class="panel quiet"><div class="ttl">No creator video has attributed GMV yet</div></div>`;
  const basis = d.topVideosBasis === "WINDOW" ? "WINDOW" : "LIFE";
  return slide(ctx, n, { section: "Performance", title: t.videos, tags: [basis], body, source: `POST /timeseries/videos · ${basis === "WINDOW" ? "posted this window" : "program to date"} · frames via TikTok oEmbed · pulled ${ctx.pulled}` });
}

// --------------------------------------------------------------------------- //
// 7. What we are doing to improve GMV (the one accent page)
// --------------------------------------------------------------------------- //

function improve(ctx: SlideContext, n: number, trig: Trigger[]): string {
  const d = ctx.d, N = ctx.narrative;
  // The account manager's moves win over the rule-generated ones, same as page 12.
  const authored = !!N.moves?.length;
  const mv: Move[] = authored
    ? N.moves!.map((m, i) => ({ n: i + 1, title: m.title, trigger: m.trigger ?? "", action: m.action, owner: m.owner ?? ctx.owner }))
    : nextMoves(trig, ctx.owner);
  const rows = mv.length
    ? mv.map((m) => `<div class="row"><span class="arw">→</span><div><div class="mt">${esc(m.title)}</div><div class="tx">${esc(m.action)}</div><div class="own">${m.trigger ? `Trigger · ${esc(m.trigger)} · ` : ""}owner ${esc(m.owner)} · due ${esc(nextReviewDate(d))}</div></div></div>`).join("")
    : `<div class="row"><span class="arw">→</span><div><div class="mt">Keep the program running as is</div><div class="tx">No rule fired this window. The standing work continues: approve samples, brief creators, follow up on unposted samples.</div></div></div>`;
  const gmv = d.kpis[0]!;
  return `<section class="slide full hero-accent"><div class="panel-accent">
${crumb("Plan")}
<div class="bracket display" style="margin-top:40px">What we are doing to improve GMV</div>
<div class="lede">Affiliate GMV is ${fmtMoney(gmv.value)} this window. Each move below names the ${authored ? "signal behind it" : "number that triggered it"} and the person who owns it.</div>
<div class="guide rows" style="display:flex;flex-direction:column">${rows}</div>
${foot(ctx, n, authored ? `Moves written by the account team from the live program · next review after ${nextReviewDate(d)}` : `Moves derive from the rules over POST /shop/stats and /timeseries/affiliates · next review after ${nextReviewDate(d)}`)}
</div></section>`;
}

// --------------------------------------------------------------------------- //
// 9. What competitors are doing
// --------------------------------------------------------------------------- //

function competitors(ctx: SlideContext, n: number, trig: Trigger[]): string {
  const d = ctx.d, P = d.peers;
  const t = titles(d, trig);
  if (!P) {
    const body = `<div class="panel quiet"><div class="ttl">Marketplace comparison unavailable this run</div><div class="tx">${esc(d.intelError ?? "The intelligence routes returned nothing.")}</div></div>`;
    return slide(ctx, n, { section: "Competitors", title: t.competitors, body, source: `POST /intelligence/brands/search · pulled ${ctx.pulled}` });
  }
  const row = (r: typeof P.rows[number], cls: string) => `<div class="row ${cls}"><span class="nm">${esc(r.brand_name)}</span><span class="num">${fmtMoney(r.gmv)}</span><span class="num">${fmtInt(r.video_count)}</span><span class="num">${r.creator_count === null ? "n/a" : fmtInt(r.creator_count)}</span><span class="num">${r.levers.conversion === null ? "n/a" : fmtMoney(r.levers.conversion)}</span></div>`;
  const table = `<div class="panel peers"><div class="rows">
<div class="row head"><span>Brand · ${esc(P.category)}</span><span class="num">GMV</span><span class="num">Videos</span><span class="num">Creators ${basisTag("LIFE")}</span><span class="num">GMV / video</span></div>
<div class="grp">Category leaders</div>${P.leaders.map((r) => row(r, "lead")).join("")}
<div class="grp">Nearest peers and ${esc(d.brand)}</div>${[...P.rows, P.target].sort((a, b) => b.gmv - a.gmv).map((r) => row(r, r.brand_id === P.target.brand_id ? "me" : "")).join("")}
</div></div>`;
  const src = P.leaderVideos ?? P.peerVideos;
  const vrows = (src?.rows ?? []).slice(0, 3).map((v) => `<div class="row"><span class="arw">→</span><${v.url ? "a" : "div"} class="lk"${v.url ? ` href="${esc(v.url)}"` : ""}><div class="h">@${esc(v.handle)}${v.is_ad ? ` <span class="pill pill-info">ad</span>` : ""}</div><div class="t">${esc(trunc(v.description || v.product_name || "", 70))}</div></${v.url ? "a" : "div"}><div><div class="val">${fmtMoney(v.gmv)}</div><div class="sv">${fmtInt(v.views)} views</div></div></div>`).join("");
  const right = `<div class="panel pv"><div class="label">What ${esc(src?.brand ?? "the leader")}'s top videos did this window</div><div class="rows" style="margin-top:8px">${vrows || `<div class="row"><span class="arw">→</span><span class="t">No video rows returned for this window.</span></div>`}</div></div>`;
  return slide(ctx, n, { section: "Competitors", title: t.competitors, tags: ["WINDOW"], body: table + right, exhibitCls: "cols-2-1", source: `POST /intelligence/brands/search + brands/videos/list · ${d.windows.current.from} → ${d.windows.current.to} · marketplace basis · pulled ${ctx.pulled}` });
}

// --------------------------------------------------------------------------- //
// 10. How we pace
// --------------------------------------------------------------------------- //

function pace(ctx: SlideContext, n: number, trig: Trigger[]): string {
  const d = ctx.d, P = d.peers;
  const t = titles(d, trig);
  if (!P) {
    const body = `<div class="panel quiet"><div class="ttl">Pacing unavailable this run</div><div class="tx">${esc(d.intelError ?? "")}</div></div>`;
    return slide(ctx, n, { section: "Competitors", title: t.pace, body, source: `POST /intelligence/brands/search · pulled ${ctx.pulled}` });
  }
  const fmtL = (key: string, v: number | null) => v === null ? "n/a" : key === "retention" ? `${v.toFixed(2)}` : key === "recruitment" ? fmtInt(v) : fmtMoney(v);
  const panels = P.pacing.levers.map((l) => {
    const pill = l.status === "ahead" ? "pill-good" : l.status === "behind" ? "pill-info" : l.status === "far behind" ? "pill-bad" : "pill-flat";
    return `<div class="lever"><div class="lbl">${esc(l.label)} ${basisTag(l.basis)}</div><div class="n">${fmtL(l.key, l.value)}</div><div class="pct">${l.pctOfMedian === null ? "n/a" : `${fmtPct(l.pctOfMedian)} of peer median`} <span class="pill ${pill}">${esc(l.status)}</span></div><div class="rank">Rank ${l.rank ?? "n/a"} of ${l.of}${l.key === "recruitment" ? " · cumulative" : l.deltaPct === null ? "" : ` · ${fmtSigned(l.deltaPct)} vs prior window`}</div>${l.value !== null && l.median !== null && l.value < l.median ? `<div class="gap">To reach the median: ${l.key === "recruitment" ? `+${fmtInt(l.median - l.value)} creators` : l.key === "retention" ? `+${(l.median - l.value).toFixed(2)} videos per creator` : l.key === "conversion" ? `+${fmtMoney(l.median - l.value)} per video` : `+${fmtMoney(l.median - l.value)} in two weeks`}</div>` : l.value !== null && l.median !== null ? `<div class="gap">Ahead of the median by ${l.key === "recruitment" ? `${fmtInt(l.value - l.median)} creators` : l.key === "retention" ? `${(l.value - l.median).toFixed(2)} videos per creator` : fmtMoney(l.value - l.median)}</div>` : ""}<div class="med">Peer median ${fmtL(l.key, l.median)}${l.key === "recruitment" || l.medianDeltaPct === null ? "" : `, ${fmtSigned(l.medianDeltaPct)} vs prior`}</div></div>`;
  }).join("");
  const body = `<div class="pace">${panels}</div>`;
  return slide(ctx, n, { section: "Competitors", title: t.pace, tags: ["WINDOW", "LIFE"], body, source: `Levers per the competitor gap analysis · peers: ${P.rows.map((r) => r.brand_name).join(", ")} · pulled ${ctx.pulled}` });
}

// --------------------------------------------------------------------------- //
// 12. Top strategies for next week
// --------------------------------------------------------------------------- //

function strategiesSlide(ctx: SlideContext, n: number, trig: Trigger[]): string {
  const d = ctx.d, N = ctx.narrative;
  const t = titles(d, trig);
  let items: Strategy[] = d.strategies.items;
  let source = d.strategies.source;
  if (N.strategies?.length) { items = N.strategies.map((x) => ({ title: x.title, detail: x.detail ?? "" })); source = "narrative"; }
  if (!items.length) { items = generatedStrategies(trig); source = "generated"; }
  const generated = source === "generated";
  const left = `<div class="panel"><div class="label">Top strategies · next two weeks</div><div class="rows" style="margin-top:8px">${items.map((s, i) => `<div class="row"><span class="arw">${i + 1}/</span><div><div class="big">${esc(s.title)}</div>${generated ? `<span class="fill">Account manager to fill</span>` : ""}</div></div>`).join("")}</div></div>`;
  const right = `<div class="panel" style="display:flex;flex-direction:column"><div class="label">What each one means</div><div class="rows" style="margin-top:8px">${items.map((s, i) => `<div class="row"><span class="arw">${i + 1}/</span><div class="tx">${esc(s.detail || "Detail to be added by the account manager.")}</div></div>`).join("")}</div><div class="src">${generated ? `Drafted from this window's rules. The account manager replaces these in narrative.json next to the deliverable.` : `Written by the account manager.`}${d.strategies.note ? ` ${esc(d.strategies.note)}` : ""}</div></div>`;
  return slide(ctx, n, { section: "Next week", title: t.strategies, body: left + right, exhibitCls: "guide", source: `Owner · ${ctx.owner} · in effect until ${nextReviewDate(d)}` });
}

// --------------------------------------------------------------------------- //
// 13. Method
// --------------------------------------------------------------------------- //

function method(ctx: SlideContext, n: number): string {
  const d = ctx.d, P = d.peers;
  const caveats = [...d.caveats, ...d.degraded.map((x) => `Route unavailable this run: ${x}`)];
  if (d.cohortImmature) caveats.push("The sample funnel binds on request date; the newest requests have not had the median request-to-post time yet, so sample-to-post reads low until the cohort matures.");
  if (P?.selection.caveat) caveats.push(P.selection.caveat);
  const cohort = P
    ? `<dl><dt>Category</dt><dd>${esc(P.category)}</dd><dt>Cohort</dt><dd>${P.selection.mode === "config" ? "brand ids from the client config" : `auto: the ${P.rows.length} brands nearest above ${esc(d.brand)} in two-week GMV, within ${d.cal.scale_ratio}x`}</dd><dt>Leaders</dt><dd>top ${P.leaders.length} of the category by GMV, shown separately</dd><dt>Peers</dt><dd>${esc(P.rows.map((r) => r.brand_name).join(", "))}</dd></dl>`
    : `<dl><dt>Cohort</dt><dd>${esc(d.intelError ?? "not available")}</dd></dl>`;
  const body = `<div class="panel-light method">
<div><div class="ttl">Windows</div><dl>
<dt>This window</dt><dd>${esc(d.windows.current.from)} → ${esc(d.windows.current.to)}, two complete Sun–Sat weeks</dd>
<dt>Prior window</dt><dd>${esc(d.windows.prior.from)} → ${esc(d.windows.prior.to)}</dd>
<dt>Prepared</dt><dd>${esc(d.preparedAt)} · next review after ${esc(nextReviewDate(d))}</dd>
<dt>WINDOW</dt><dd>Measured inside the dates above.</dd>
<dt>LIFE</dt><dd>Program to date, where the source does not honour a date window.</dd>
</dl></div>
<div><div class="ttl">Definitions</div><dl>
<dt>Affiliate GMV</dt><dd>Sales attributed to creator content through the shop's affiliate program. The hard number; no halo is claimed.</dd>
<dt>Active / new creators</dt><dd>Distinct creators who posted in the window; creators whose first-ever video landed in it.</dd>
<dt>Sample-to-post</dt><dd>Sampled creators who posted ÷ samples delivered, from the sample funnel.</dd>
<dt>GMV per 1K views</dt><dd>Affiliate GMV per thousand video views.</dd>
<dt>Pacing levers</dt><dd>Creators recruited (cumulative), videos per creator, GMV per video, two-week sales; each vs the peer median.</dd>
</dl></div>
<div><div class="ttl">Cohort and caveats</div>${cohort}${caveats.length ? `<ul>${caveats.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>` : ""}</div>
</div>`;
  return slide(ctx, n, { section: "Method", title: "How to read this deck", body, source: `All figures pulled ${ctx.pulled} · read-only · no change was made to the program` });
}

// --------------------------------------------------------------------------- //

export function buildSlides(ctx: SlideContext): string[] {
  const trig = triggers(ctx.d);
  const out = [
    cover(ctx),
    divider(ctx, "01", "Performance", [true, false, false]),
    overview(ctx, 3, trig),
    trending(ctx, 4, trig),
    highlightsSlide(ctx, 5, trig),
    videoCards(ctx, 6, trig),
    improve(ctx, 7, trig),
    divider(ctx, "02", "Competitors", [false, true, false]),
    competitors(ctx, 9, trig),
    pace(ctx, 10, trig),
    divider(ctx, "03", "Next week", [false, false, true]),
    strategiesSlide(ctx, 12, trig),
    method(ctx, 13),
  ];
  if (out.length !== SLIDE_COUNT) throw new Error(`slides: built ${out.length}, expected ${SLIDE_COUNT}`);
  return out;
}

/** Copy-rule violations in the rendered text (tags stripped). Empty when clean. */
export function lintSlides(html: string): string[] {
  const text = html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ");
  const out = copyLint(text);
  // The spine is fixed at ${SLIDE_COUNT} pages. A builder that silently drops or
  // doubles a page changes what the client is told, so count what was emitted.
  const pages = (html.match(/<section class="slide/g) ?? []).length;
  if (pages !== SLIDE_COUNT) out.push(`${pages} slides emitted, expected ${SLIDE_COUNT}`);
  // A vendor name in a client render is the one presentation rule with no
  // rendering symptom: the deck looks perfect and still names our tooling.
  for (const v of ["Cruva", "cruva", "Claude", "Anthropic"]) {
    if (text.includes(v)) out.push(`vendor name "${v}" in client-facing text`);
  }
  return out;
}
