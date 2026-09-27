/**
 * Page: weekly client report. Skin B.
 *
 * Last 7 days vs prior 7: hero, four KPI tiles, the read, headline table,
 * creator sample funnel, top videos, next moves, method. Ported from the
 * Employee-Sandbox renderer (2026-09-24).
 */
import type { Page } from "../kit/page.ts";
import { banner, basisTag, esc, hero, houseDocument, kpiRow, kpiTile, numberedH2, tableWrap } from "../kit/index.ts";
import { compact, deltaPct, fmt, money, nn } from "../kit/format.ts";

export interface WeeklyStat {
  label: string;
  /** Pre-formatted display values: the page never guesses a unit. */
  cur: string;
  prior: string;
  /** WoW change in percent, e.g. 7.7. null = not comparable. */
  deltaPct: number | null;
  /** Green when the number goes up (true) or down (false). */
  upIsGood: boolean;
  /** Footnote marker index into `footnotes`, 1-based. */
  footnote?: number;
}

export interface WeeklyKpi {
  label: string;
  value: string;
  deltaPct: number | null;
  upIsGood: boolean;
  note: string;
}

export interface FunnelLine {
  label: string;
  cur: number;
  prior: number | null;
  deltaPct: number | null;
}

export interface TopVideo {
  handle: string;
  title: string;
  gmv: number;
  units: number;
  views: number;
  gmvPer1k: number | null;
  adSpend: number;
  url?: string;
}

export interface Move {
  title: string;
  trigger: string;
  action: string;
}

export interface WeeklyReportData {
  brand: string;
  window: { current: string; prior: string; runDate: string; from: string; to: string };
  /** Number-led hero title, e.g. "$29,775 affiliate GMV, up 7.7% week over week". */
  title: string;
  kpis: WeeklyKpi[];
  read: string;
  stats: WeeklyStat[];
  footnotes: string[];
  funnel: {
    lines: FunnelLine[];
    postRate: { cur: string; prior: string; posted: number; approved: number };
    deliveryRate: { cur: string; prior: string };
    contentPending: number | null;
    bottleneck: string | null;
  };
  videos: {
    /** "window" = posted this week, "life" = all-time GMV. */
    basis: "window" | "life";
    top: TopVideo[];
    topShare: string | null;
  };
  moves: Move[];
  method: string[];
}

const page: Page<WeeklyReportData> = {
  name: "weekly-client-report",
  description: "Scheduled Monday week-in-review: 16 shop stats WoW, the six-stage creator sample funnel, top videos, and rule-derived next moves.",
  skin: "B",
  shape: {
    brand: "string",
    window: { current: "string", prior: "string", runDate: "string", from: "string", to: "string" },
    title: "string",
    kpis: [{ label: "string", value: "string", deltaPct: "number?", upIsGood: "boolean", note: "string" }],
    read: "string",
    stats: [{ label: "string", cur: "string", prior: "string", deltaPct: "number?", upIsGood: "boolean", footnote: "number?" }],
    footnotes: ["string"],
    funnel: {
      lines: [{ label: "string", cur: "number", prior: "number?", deltaPct: "number?" }],
      postRate: { cur: "string", prior: "string", posted: "number", approved: "number" },
      deliveryRate: { cur: "string", prior: "string" },
      contentPending: "number?",
      bottleneck: "string?",
    },
    videos: { basis: "string", top: [{ handle: "string", title: "string", gmv: "number", units: "number", views: "number", gmvPer1k: "number?", adSpend: "number", url: "string?" }], topShare: "string?" },
    moves: [{ title: "string", trigger: "string", action: "string" }],
    method: ["string"],
  },
  example: {
    brand: "Example Brand",
    window: { current: "Sep 14 to Sep 20, 2026", prior: "Sep 7 to Sep 13, 2026", runDate: "2026-09-21", from: "2026-09-14", to: "2026-09-20" },
    title: "$29,775 affiliate GMV, up 7.7% week over week",
    kpis: [
      { label: "Affiliate GMV", value: "$29,775", deltaPct: 7.7, upIsGood: true, note: "Headline basis" },
      { label: "Affiliate units sold", value: "478", deltaPct: 30.3, upIsGood: true, note: "Units sold through creators" },
      { label: "Videos posted", value: "334", deltaPct: -13.7, upIsGood: true, note: "Creator videos posted" },
      { label: "Video views", value: "8.04M", deltaPct: 36.0, upIsGood: true, note: "Views across creator videos" },
    ],
    read: "Affiliate GMV finished at $29,775, up 7.7% on the prior week, on 478 units (+30.3%). Creators posted 334 videos (-13.7%) that drew 8.04M views (+36.0%), which works out to $3.70 of affiliate GMV per 1K views. The sample funnel approved 1,017 requests (+28.2%) and saw 70 posts, a post rate of 6.9%. The biggest mover was samples delivered, up 44.8%.",
    stats: [
      { label: "Affiliate GMV", cur: "$29,775", prior: "$27,647", deltaPct: 7.7, upIsGood: true },
      { label: "Total GMV", cur: "$11,448", prior: "$12,137", deltaPct: -5.7, upIsGood: true, footnote: 1 },
      { label: "Affiliate units sold", cur: "478", prior: "367", deltaPct: 30.3, upIsGood: true },
      { label: "Videos posted", cur: "334", prior: "387", deltaPct: -13.7, upIsGood: true },
      { label: "Video views", cur: "8,040,668", prior: "5,910,228", deltaPct: 36.0, upIsGood: true },
      { label: "GMV per 1K views", cur: "$58.60", prior: "$58.60", deltaPct: 0, upIsGood: true, footnote: 2 },
      { label: "Commission", cur: "$1,882", prior: "$1,575", deltaPct: 19.5, upIsGood: true },
      { label: "Distinct creators", cur: "162", prior: "180", deltaPct: -10.0, upIsGood: true },
      { label: "First-time posters", cur: "47", prior: "69", deltaPct: -31.9, upIsGood: true },
      { label: "Sample requests", cur: "1,023", prior: "798", deltaPct: 28.2, upIsGood: true },
      { label: "Samples delivered", cur: "388", prior: "268", deltaPct: 44.8, upIsGood: true },
      { label: "GMV per sample delivered", cur: "$76.74", prior: "$103.16", deltaPct: -25.6, upIsGood: true },
      { label: "DMs sent", cur: "1,238", prior: "898", deltaPct: 37.9, upIsGood: true },
      { label: "Replies", cur: "92", prior: "67", deltaPct: 37.3, upIsGood: true },
    ],
    footnotes: [
      "Total GMV is below affiliate GMV on this shop; both are shown as returned.",
      "Returned by the source on its own averaging basis; it does not equal affiliate GMV divided by views or videos.",
    ],
    funnel: {
      lines: [
        { label: "Requested", cur: 1017, prior: 793, deltaPct: 28.2 },
        { label: "Approved", cur: 1017, prior: 793, deltaPct: 28.2 },
        { label: "Shipped", cur: 1017, prior: 793, deltaPct: 28.2 },
        { label: "Delivered", cur: 724, prior: 588, deltaPct: 23.1 },
        { label: "Posted", cur: 70, prior: 70, deltaPct: 0 },
      ],
      postRate: { cur: "6.9%", prior: "8.8%", posted: 70, approved: 1017 },
      deliveryRate: { cur: "71.2%", prior: "74.1%" },
      contentPending: 4,
      bottleneck: "Posted",
    },
    videos: {
      basis: "window",
      top: [
        { handle: "creator_one", title: "Morning routine with the new flavor", gmv: 4120, units: 61, views: 412000, gmvPer1k: 10.0, adSpend: 0, url: "https://www.tiktok.com/" },
        { handle: "creator_two", title: "Three days in and here is the honest take", gmv: 2980, units: 44, views: 265000, gmvPer1k: 11.2, adSpend: 120, url: "https://www.tiktok.com/" },
        { handle: "creator_three", title: "What I pack for the gym", gmv: 1740, units: 27, views: 198000, gmvPer1k: 8.8, adSpend: 0, url: "https://www.tiktok.com/" },
      ],
      topShare: "29.7%",
    },
    moves: [
      { title: "Chase the 4 creators sitting in Content Pending", trigger: "Post rate 6.9% (posted 70 of 1,017 approved), below the 10% floor.", action: "Send the day-7 nudge with the top video linked as the reference cut." },
      { title: "Rebrief on the morning-routine format", trigger: "Top video did $4,120 on 412K views; the top 3 hold 29.7% of the week's affiliate GMV.", action: "Put the hook and the setting into next week's brief; seed it to the 47 first-time posters." },
    ],
    method: [
      "Windows: last 7 complete days vs the 7 before; both start on a Monday.",
      "Stats come from the shop's own weekly stats with the source's WoW delta; the funnel is two calls, deltas computed here.",
      "Top videos are ranked by GMV to date for videos posted in the window.",
      "Next moves come from a fixed, priority-ordered rule list; a rule prints only when its trigger value fires.",
    ],
  },
  render(d, doc) {
    const sec: string[] = [];
    sec.push(hero({
      eyebrow: `${d.brand} · Weekly report`,
      title: d.title,
      dek: `Week of <b>${esc(d.window.current)}</b>, vs prior week ${esc(d.window.prior)}.`,
      metaline: `Run date <b>${esc(d.window.runDate)}</b> &nbsp; ${basisTag("WEEKLY")}`,
    }));
    sec.push(kpiRow(d.kpis.map((k) => kpiTile({ label: k.label, value: esc(k.value), delta: deltaPct(k.deltaPct, k.upIsGood ? "up" : "down", "WoW"), note: k.note }))));
    sec.push(banner(`<span class="bh">The read</span>${esc(d.read)}`));

    sec.push(numberedH2(1, "Headline numbers"));
    const statRows = d.stats
      .map((s) => `<tr><td class="strong">${esc(s.label)}${s.footnote ? `<sup>${s.footnote}</sup>` : ""}</td><td class="num">${esc(s.cur)}</td><td class="num">${esc(s.prior)}</td><td class="num">${deltaPct(s.deltaPct, s.upIsGood ? "up" : "down")}</td></tr>`)
      .join("\n");
    sec.push(tableWrap(`<table><thead><tr><th>Stat</th><th class="num">This week</th><th class="num">Last week</th><th class="num">WoW</th></tr></thead><tbody>${statRows}</tbody></table>`, { fit: true }));
    d.footnotes.forEach((f, i) => sec.push(`<p class="legend"><sup>${i + 1}</sup> ${esc(f)}</p>`));

    sec.push(numberedH2(2, "Creator sample funnel"));
    const fRows = d.funnel.lines
      .map((f) => `<tr><td class="strong">${esc(f.label)}</td><td class="num">${fmt(f.cur)}</td><td class="num">${f.prior == null ? "n/a" : fmt(f.prior)}</td><td class="num">${deltaPct(f.deltaPct)}</td></tr>`)
      .join("\n");
    sec.push(tableWrap(`<table><thead><tr><th>Stage</th><th class="num">This week</th><th class="num">Last week</th><th class="num">WoW</th></tr></thead><tbody>${fRows}</tbody></table>`, { fit: true }));
    const facts = [
      `<b>Post rate</b> (posted ÷ approved) ${esc(d.funnel.postRate.cur)} this week (${fmt(d.funnel.postRate.posted)} of ${fmt(d.funnel.postRate.approved)}), ${esc(d.funnel.postRate.prior)} last week.`,
      `<b>Delivery rate</b> (delivered ÷ shipped) ${esc(d.funnel.deliveryRate.cur)} this week, ${esc(d.funnel.deliveryRate.prior)} last week.`,
    ];
    if (d.funnel.contentPending != null) facts.push(`<b>Open in Content Pending</b> ${fmt(d.funnel.contentPending)}.`);
    if (d.funnel.bottleneck) facts.push(`<b>Biggest drop-off stage</b> ${esc(d.funnel.bottleneck)}.`);
    sec.push(`<p class="sub">${facts.join("<br>")}</p>`);

    sec.push(numberedH2(3, `Top ${d.videos.top.length} videos ${d.videos.basis === "window" ? "posted this week" : "by all-time GMV"}`));
    const vRows = d.videos.top
      .map((v, i) => `<tr><td class="num">${i + 1}</td><td class="strong">@${esc(v.handle)}</td><td class="text">${esc(v.title || "(untitled)")}</td><td class="num">${money(v.gmv)}</td><td class="num">${fmt(v.units)}</td><td class="num">${compact(v.views)}</td><td class="num">${nn(v.gmvPer1k, (x) => "$" + x.toFixed(2))}</td><td class="num">${money(v.adSpend)}</td><td>${v.url ? `<a class="vlink" href="${esc(v.url)}" target="_blank" rel="noopener">watch</a>` : "n/a"}</td></tr>`)
      .join("\n");
    sec.push(tableWrap(`<table><thead><tr><th>#</th><th>Creator</th><th class="text">Title</th><th class="num">GMV</th><th class="num">Units</th><th class="num">Views</th><th class="num">GMV / 1K views</th><th class="num">Ad spend</th><th>Link</th></tr></thead><tbody>${vRows}</tbody></table>`, { fit: true }));
    sec.push(`<p class="legend">${d.videos.basis === "life" ? `${basisTag("LIFE")} ` : ""}${d.videos.topShare ? `Top-${d.videos.top.length} share of affiliate GMV: <b>${esc(d.videos.topShare)}</b>. GMV is to date for videos posted in the window.` : "Top-N share of affiliate GMV: n/a. All-time rows cannot be compared with one week of GMV."}</p>`);

    sec.push(numberedH2(4, "Next moves"));
    if (d.moves.length === 0) sec.push(`<p class="sub">No rule fired this week.</p>`);
    d.moves.forEach((mv, i) => sec.push(`<div class="card"><h3>${i + 1}. ${esc(mv.title)}</h3><p class="sub"><b>Trigger</b> ${esc(mv.trigger)}</p><p class="sub"><b>Do</b> ${esc(mv.action)}</p></div>`));
    if (d.moves.length > 0 && d.moves.length < 3) sec.push(`<p class="legend">No further flags this week.</p>`);

    sec.push(numberedH2(5, "Method"));
    sec.push(`<ul class="legend">${d.method.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`);

    return houseDocument({
      title: `${d.brand} weekly report ${d.window.runDate}`,
      body: sec.join("\n"),
      skin: doc.skin,
      brand: doc.brand,
      extraCss: `.card h3{margin:0 0 6px;font-size:16px}.card .sub{margin:4px 0}`,
      footer: { label: `Weekly report · ${d.window.from} to ${d.window.to}`, basis: "WEEKLY · last 7 days vs prior 7" },
    });
  },
};

export default page;
