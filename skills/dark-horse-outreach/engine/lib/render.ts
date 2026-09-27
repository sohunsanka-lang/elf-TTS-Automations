/**
 * render: the client-facing poach list, on the house chassis (Skin B).
 *
 * The <style> head is `chassisCss(resolveSkin(null))` and nothing else: the
 * :root, the embedded faces and the component anatomy all come from the
 * vendored lib/house-skin + lib/report-chassis. This file names no colour and
 * no font. Markup comes from the chassis section builders.
 *
 * Copy rules (CLAUDE.md): number-led titles, no em-dashes, no "X, not Y", no
 * vendor names. Deterministic: no clock; the stamp is the window-end Saturday.
 */

import { resolveSkin } from "./house-skin/index.ts";
import { chassisCss, brandbar, hero, numberedH2, kpiRow, kpiTile, basisTag, foot, esc } from "./report-chassis/index.ts";
import { byGrowth, median, prospects, type DarkHorse, type ScoutResult } from "./dark-horses.ts";
import { TIER_LABEL, TIER_ORDER, groupByTier, type Tier } from "./tiers.ts";
import { weekLabel, utcDate, type ScoutWindows } from "./windows.ts";
import { fmtCompact, fmtInt, fmtMoney, pct } from "./metrics.ts";

export interface RenderInput {
  brand: string;
  searchTerm: string;
  windows: ScoutWindows;
  result: ScoutResult;
}

const plural = (n: number, one: string, many = `${one}s`): string => `${fmtInt(n)} ${n === 1 ? one : many}`;

function longDate(isoDay: string): string {
  const d = utcDate(isoDay);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** "What stands out" bullets, computed from kept rows only. */
export function observations(all: DarkHorse[]): string[] {
  if (all.length === 0) return ["0 creators cleared the dark-horse band this week. The funnel below shows where each competitor's creators fell out."];
  const notes: string[] = [];
  const byHandle = new Map<string, Set<string>>();
  for (const r of all) {
    const s = byHandle.get(r.handle) ?? new Set<string>();
    s.add(r.source_brand);
    byHandle.set(r.handle, s);
  }
  const multi = [...byHandle.entries()].filter(([, s]) => s.size > 1).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  if (multi.length) {
    notes.push(
      `${plural(multi.length, "creator")} ramping on more than one competitor at once, the strongest poach signal: ` +
        multi.slice(0, 5).map(([h, s]) => `@${h} (${[...s].join(", ")})`).join("; ") + ".",
    );
  }
  const uniq = prospects(all);
  const t = groupByTier(uniq);
  const followers = uniq.map((r) => r.follower_cnt).filter((n) => n > 0);
  notes.push(
    `${fmtInt(t.micro.length)} micro, ${fmtInt(t.mid.length)} mid and ${fmtInt(t.big.length)} big creators` +
      (followers.length ? `; median ${fmtInt(median(followers))} followers.` : "."),
  );
  const catCount = new Map<string, number>();
  for (const r of uniq) for (const c of r.category) catCount.set(c, (catCount.get(c) ?? 0) + 1);
  const topCats = [...catCount.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 4);
  if (topCats.length) notes.push(`Top creator categories: ${topCats.map(([c, n]) => `${c} (${n})`).join(", ")}.`);
  const med = median(all.map((r) => r.growth));
  const tripled = all.filter((r) => r.growth >= 2).length;
  notes.push(
    `Median week-over-week growth ${pct(med)}` + (tripled ? `; ${plural(tripled, "creator")} more than tripled.` : "."),
  );
  return notes;
}

function brandTable(rows: DarkHorse[]): string {
  const body = rows.length
    ? [...rows].sort(byGrowth).map((r) => `<tr>
  <td class="strong">@${esc(r.handle)}</td>
  <td><span class="tag">${esc(r.tier.toUpperCase())}</span></td>
  <td class="num">${fmtCompact(r.follower_cnt)}</td>
  <td class="num">${fmtMoney(r.week1_gmv)}</td>
  <td class="num">${fmtMoney(r.week2_gmv)}</td>
  <td class="num"><span class="delta-pos">+${pct(r.growth)}</span></td>
  <td class="num">${fmtMoney(r.med_gmv_revenue)}</td>
  <td>${esc(r.category.slice(0, 2).join(", "))}</td>
</tr>`).join("\n")
    : `<tr><td colspan="8">0 creators cleared the band on this product this week.</td></tr>`;
  return `<table>
<thead><tr><th>Handle</th><th>Tier</th><th>Followers</th><th>Wk 1 sales</th><th>Wk 2 sales</th><th>Growth</th><th>All products ${basisTag("L30D")}</th><th>Category</th></tr></thead>
<tbody>
${body}
</tbody>
</table>`;
}

function tierTable(all: DarkHorse[]): string {
  const t = groupByTier(prospects(all));
  const rows = TIER_ORDER.map((tier: Tier) => {
    const r = t[tier];
    const top = r[0];
    return `<tr>
  <td class="strong">${esc(TIER_LABEL[tier])}</td>
  <td class="num">${fmtInt(r.length)}</td>
  <td class="num">${r.length ? `+${pct(median(r.map((x) => x.growth)))}` : "n/a"}</td>
  <td class="num">${r.length ? fmtMoney(median(r.map((x) => x.week2_gmv))) : "n/a"}</td>
  <td>${top ? `@${esc(top.handle)}` : "n/a"}</td>
</tr>`;
  }).join("\n");
  return `<table>
<thead><tr><th>Tier</th><th>Creators</th><th>Median growth</th><th>Median wk 2 sales</th><th>Fastest</th></tr></thead>
<tbody>
${rows}
</tbody>
</table>`;
}

function funnelTable(result: ScoutResult): string {
  const th = result.thresholds;
  const rows = result.perBrand.map(({ pick, stats }) => `<tr>
  <td class="strong">${esc(pick.brand)}</td>
  <td class="num">${fmtInt(stats.week1)}</td>
  <td class="num">${fmtInt(stats.week2)}</td>
  <td class="num">${fmtInt(stats.both)}</td>
  <td class="num">${fmtInt(stats.belowFloor)}</td>
  <td class="num">${fmtInt(stats.grew)}</td>
  <td class="num">${fmtInt(stats.excludedBig)}</td>
  <td class="num strong">${fmtInt(stats.kept)}</td>
</tr>`).join("\n");
  return `<table>
<thead><tr><th>Competitor</th><th>Wk 1 creators</th><th>Wk 2 creators</th><th>In both</th><th>Wk 1 under ${fmtMoney(th.minWeek1Gmv)}</th><th>Grew ${pct(th.minGrowth)}+</th><th>Over ${fmtMoney(th.maxWeek2Gmv)}</th><th>Kept</th></tr></thead>
<tbody>
${rows}
</tbody>
</table>`;
}

export function renderPoachList(inp: RenderInput): string {
  const { result, windows } = inp;
  const skin = resolveSkin(null);
  const uniq = prospects(result.all);
  const th = result.thresholds;
  const top = uniq[0];
  const w1 = weekLabel(windows.week1), w2 = weekLabel(windows.week2);
  const title = `${plural(uniq.length, "dark horse")} on ${plural(result.picks.length, "competitor product")}`;

  const sections: string[] = [];
  let n = 1;
  sections.push(numberedH2(n++, `${plural(observations(result.all).length, "signal")} across these creators`));
  sections.push(`<div class="card"><ul>\n${observations(result.all).map((o) => `<li>${esc(o)}</li>`).join("\n")}\n</ul></div>`);

  sections.push(numberedH2(n++, `${plural(uniq.length, "creator")} across 3 tiers`));
  sections.push(`<p class="sub">Each tier gets its own 2 or 3 DM drafts. A creator ramping on two competitors is counted once.</p>`);
  sections.push(tierTable(result.all));

  for (const { pick, kept } of result.perBrand) {
    sections.push(numberedH2(n++, `${fmtInt(kept.length)} ramping on ${pick.brand}`));
    sections.push(`<p class="sub">Product: <b>${esc(pick.product_name)}</b>. ${fmtMoney(pick.gmv)} in sales across both weeks.</p>`);
    sections.push(brandTable(kept));
  }

  const scanned = result.perBrand.reduce((a, b) => a + b.stats.week1 + b.stats.week2, 0);
  sections.push(numberedH2(n++, `${fmtInt(scanned)} creator rows narrowed to ${fmtInt(result.all.length)}`));
  sections.push(`<p class="sub">A dark horse sold the product in both weeks, did at least ${fmtMoney(th.minWeek1Gmv)} in week 1, grew at least ${pct(th.minGrowth)}, and landed between ${fmtMoney(th.minWeek2Gmv)} and ${fmtMoney(th.maxWeek2Gmv)} in week 2. Above that ceiling a creator is already established.</p>`);
  sections.push(funnelTable(result));
  if (result.unmatched.length) {
    sections.push(`<div class="banner warn"><span class="bh">${plural(result.unmatched.length, "competitor")} not found</span>No product matched ${esc(result.unmatched.join(", "))} in the top 50 "${esc(inp.searchTerm)}" results for these weeks, so they are not in this list.</div>`);
  }

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(inp.brand)}: ${esc(title)}</title>
<style>
${chassisCss(skin)}
</style>
</head>
<body>
<div class="wrap">
${brandbar({ brand: inp.brand })}
${hero({
    eyebrow: `Dark horse outreach · week ending ${longDate(windows.lastSat)}`,
    title,
    dek: `Creators growing fast on competitor ${esc(inp.searchTerm)} products who are not yet established. ` +
      `Recruit them before they break out. DM drafts per tier ship alongside this list; nothing has been sent.`,
    metaline: `Week 1 <b>${esc(w1)}</b> vs week 2 <b>${esc(w2)}</b> · ${esc(result.picks.map((p) => p.brand).join(", "))}`,
  })}
${kpiRow([
    kpiTile({ label: "Competitor products", value: fmtInt(result.picks.length), note: `top seller per brand for "${inp.searchTerm}"` }),
    kpiTile({ label: "Creators scanned", value: fmtInt(result.creatorsScanned), note: "unique handles, both weeks" }),
    kpiTile({ label: "Dark horses", value: fmtInt(uniq.length), note: `${fmtInt(result.all.length)} creator-product rows` }),
    kpiTile({ label: "Fastest riser", value: top ? fmtMoney(top.week2_gmv) : "n/a", note: top ? `@${top.handle}, up from ${fmtMoney(top.week1_gmv)} in week 1` : "none this week" }),
  ])}
${sections.join("\n")}
${foot({ brand: inp.brand, label: "Dark horse outreach", basis: `Competitor product sales by creator, ${w1} vs ${w2}. Draft only: nothing sent.` })}
</div>
</body>
</html>
`;
}
