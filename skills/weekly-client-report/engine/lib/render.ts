/**
 * render — the offline-safe HTML report, Skin B (the house default for reports).
 *
 * The whole <style> head is chassisCss(skin): embedded faces, the :root built by
 * houseRootCss(resolveSkin(...)), the font bindings and the component anatomy.
 * This file names no colour and no font; scripts/check-presentation.ts scans it.
 * Markup comes from the chassis section builders so the stylesheet and the
 * elements cannot disagree. No clock, no network, no script.
 *
 * Section order (SKILL.md "Presentation"): hero · KPI scorecard · the read ·
 * headline table · creator funnel · top videos · next moves · method.
 */

import { resolveSkin, type HouseSkin } from "./house-skin/index.ts";
import { basisTag, brandbar, chassisCss, esc, foot, hero, kpiRow, kpiTile, numberedH2 } from "./report-chassis/index.ts";
import { SOURCE_AVERAGED, type ReportModel } from "./derive.ts";
import { compact, count, fmtValue, money, pct, perK, signed, truncate } from "./format.ts";
const cnt = (v: number | undefined): string => (v === undefined ? "n/a" : count(v));
import { AVERAGED_NOTE, methodLines, type MethodNotes } from "./markdown.ts";
import { heroTitle, readSentences, type Move } from "./rules.ts";
import { label } from "./windows.ts";

export function reportSkin(): HouseSkin {
  return resolveSkin(null, "B");
}

function deltaSpan(d: number | null, upIsGood = true): string {
  if (d === null) return `<span class="delta-flat">n/a</span>`;
  const r = Number(d.toFixed(1));
  const cls = r === 0 ? "delta-flat" : (r > 0) === upIsGood ? "delta-pos" : "delta-neg";
  const arrow = r > 0 ? "▲" : r < 0 ? "▼" : "";
  return `<span class="${cls}">${arrow} ${esc(signed(d))}</span>`;
}

const KPI_NOTES: Record<string, string> = {
  affiliate_gmv: "Headline basis",
  affiliate_units_sold: "Units sold through creators",
  videos_posted: "Creator videos posted",
  video_views: "Views across creator videos",
};

export function renderHtml(m: ReportModel, moves: Move[], o: MethodNotes, skin: HouseSkin = reportSkin()): string {
  const W = m.windows;
  const sec: string[] = [];

  sec.push(brandbar({ brand: m.brand }));
  sec.push(hero({
    eyebrow: `${m.brand} · weekly report`,
    title: heroTitle(m),
    dek: `Week of <b>${esc(label(W.current))}</b>, vs prior week ${esc(label(W.prior))}.`,
    metaline: `Run date <b>${esc(W.runDate)}</b> &nbsp; ${basisTag("WEEKLY")}`,
  }));

  // 1. KPI scorecard
  sec.push(kpiRow(m.kpis.map((k) => kpiTile({
    label: k.label,
    value: esc(k.fmt === "count" && k.cur >= 1e4 ? compact(k.cur) : fmtValue(k.cur, k.fmt)),
    delta: `${deltaSpan(k.delta)} <span class="muted">WoW</span>`,
    note: KPI_NOTES[k.key] ?? "",
  }))));

  // 2. The read
  sec.push(`<div class="banner"><span class="bh">The read</span>${esc(readSentences(m).join(" "))}</div>`);

  // 3. Headline table
  sec.push(numberedH2(1, "Headline numbers"));
  const statRows = m.stats.map((s) => {
    const mark = s.key === "total_gmv" && m.totalBelowAffiliate ? "<sup>1</sup>" : SOURCE_AVERAGED.has(s.key) ? "<sup>2</sup>" : "";
    return `<tr><td class="strong">${esc(s.label)}${mark}</td><td class="num">${esc(fmtValue(s.cur, s.fmt))}</td><td class="num">${esc(fmtValue(s.prior, s.fmt))}</td><td class="num">${deltaSpan(s.delta)}</td></tr>`;
  }).join("\n");
  sec.push(`<table><thead><tr><th>Stat</th><th>This week</th><th>Last week</th><th>WoW</th></tr></thead><tbody>\n${statRows}\n</tbody></table>`);
  if (m.totalBelowAffiliate) sec.push(`<p class="legend"><sup>1</sup> Total GMV is below affiliate GMV on this shop; both are shown as returned.</p>`);
  sec.push(`<p class="legend"><sup>2</sup> ${esc(AVERAGED_NOTE)}</p>`);

  // 4. Creator funnel
  sec.push(numberedH2(2, "Creator sample funnel"));
  const fRows = m.funnel.lines.map((f) =>
    `<tr><td class="strong">${esc(f.label)}</td><td class="num">${esc(count(f.cur))}</td><td class="num">${f.prior === null ? "n/a" : esc(count(f.prior))}</td><td class="num">${deltaSpan(f.delta)}</td></tr>`,
  ).join("\n");
  sec.push(`<table><thead><tr><th>Stage</th><th>This week</th><th>Last week</th><th>WoW</th></tr></thead><tbody>\n${fRows}\n</tbody></table>`);
  const fl = (s: string) => m.funnel.lines.find((l) => l.stage === s);
  const facts = [
    `<b>Post rate</b> (posted ÷ approved) ${esc(pct(m.funnel.postRate.cur))} this week (${esc(cnt(fl("posted")?.cur))} of ${esc(cnt(fl("approved")?.cur))}), ${esc(pct(m.funnel.postRate.prior))} last week.`,
    `<b>Delivery rate</b> (delivered ÷ shipped) ${esc(pct(m.funnel.deliveryRate.cur))} this week, ${esc(pct(m.funnel.deliveryRate.prior))} last week.`,
  ];
  if (m.funnel.contentPending !== null) facts.push(`<b>Open in Content Pending</b> ${esc(count(m.funnel.contentPending))}.`);
  if (m.funnel.bottleneck) facts.push(`<b>Biggest drop-off stage</b> ${esc(m.funnel.bottleneck)}.`);
  sec.push(`<p class="sub">${facts.join("<br>")}</p>`);

  // 5. Top videos
  sec.push(numberedH2(3, `Top ${m.videos.top.length} videos ${m.videos.basis === "window" ? "posted this week" : "by all-time GMV"}`));
  const vRows = m.videos.top.map((v, i) =>
    `<tr><td class="num">${i + 1}</td><td class="strong">@${esc(v.handle)}</td><td>${esc(truncate(v.title || "(untitled)"))}</td>` +
    `<td class="num">${esc(money(v.gmv))}</td><td class="num">${esc(count(v.units_sold))}</td><td class="num">${esc(count(v.views))}</td>` +
    `<td class="num">${esc(perK(v.gmvPer1k))}</td><td class="num">${esc(money(v.ad_spend))}</td>` +
    `<td>${v.url ? `<a class="vlink" href="${esc(v.url)}">watch</a>` : "n/a"}</td></tr>`,
  ).join("\n");
  sec.push(`<table><thead><tr><th>#</th><th>Creator</th><th>Title</th><th>GMV</th><th>Units</th><th>Views</th><th>GMV / 1K views</th><th>Ad spend</th><th>Link</th></tr></thead><tbody>\n${vRows}\n</tbody></table>`);
  sec.push(`<p class="legend">${m.videos.basis === "life" ? `${basisTag("LIFE")} ` : ""}${
    m.videos.topShare !== null
      ? `Top-${m.videos.top.length} share of affiliate GMV: <b>${esc(pct(m.videos.topShare))}</b>. GMV is to date for videos posted in the window.`
      : "Top-N share of affiliate GMV: n/a. All-time rows cannot be compared with one week of GMV."
  }</p>`);

  // 6. Next moves
  sec.push(numberedH2(4, "Next moves"));
  if (moves.length === 0) sec.push(`<p class="sub">No rule fired this week.</p>`);
  moves.forEach((mv, i) => {
    sec.push(`<div class="card"><h3>${i + 1}. ${esc(mv.title)}</h3><p class="sub"><b>Trigger</b> ${esc(mv.trigger)}</p><p class="sub"><b>Do</b> ${esc(mv.action)}</p></div>`);
  });
  if (moves.length > 0 && moves.length < 3) sec.push(`<p class="legend">No further flags this week.</p>`);

  // 7. Method
  sec.push(numberedH2(5, "Method"));
  sec.push(`<ul class="legend">\n${methodLines(m, o).map((l) => `<li>${esc(l)}</li>`).join("\n")}\n</ul>`);

  sec.push(foot({ brand: m.brand, label: `Weekly report · ${W.current.from} to ${W.current.to}`, basis: "WEEKLY · last 7 days vs prior 7" }));

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(m.brand)} weekly report ${esc(W.runDate)}</title>
<style>
${chassisCss(skin)}
</style>
</head>
<body>
<div class="wrap">
${sec.join("\n")}
</div>
</body>
</html>
`;
}
