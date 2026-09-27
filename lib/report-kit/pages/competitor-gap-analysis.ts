/**
 * Page: competitive gap analysis. Skin B.
 *
 * A brand against its category peers on four levers (recruitment, retention,
 * conversion, monthly sales): masthead, thesis, scorecard, lever bars, peer
 * snapshot, trajectory, strategy, ranked steps, catalog, benchmark table,
 * caveats. Ported from the Employee-Sandbox template (2026-09-24).
 */
import type { Page } from "../kit/page.ts";
import { esc, houseDocument, leverBars, numberedH2, peerCards, scoreTiles, stepCards, strategyCards, tableWrap, trajectory, type Tone } from "../kit/index.ts";
import { moneyK } from "../kit/format.ts";

export type LeverStatus = "ahead" | "at midpoint" | "behind" | "far behind";

export interface GapLever {
  /** Display value, e.g. "387", "300%", "$99", "$115K". */
  value: string;
  /** Percent of the cohort median, e.g. 128. */
  pctOfNorm: number;
  status: LeverStatus;
  /** Strategy chip text, e.g. "AHEAD", "SEE CAVEAT". */
  stratChip: string;
  /** The gap sentence on the strategy card. */
  gap: string;
  /** What to do. */
  todo: string;
}

export interface GapPeer {
  name: string;
  gmv: string;
  creators: string;
  posting: string;
  perVideo: string;
  read: string;
}

export interface GapWeek {
  label: string;
  gmv: number;
  videos: number;
}

export interface GapStep {
  title: string;
  tag: string;
  desc: string;
  status: LeverStatus;
}

export interface GapListing {
  name: string;
  sales: string;
  units: string;
  price: string;
}

export interface GapBenchmarkRow {
  brand: string;
  sales: string;
  creators: string;
  videos: string;
  posting: string;
  perVideo: string;
}

export interface GapData {
  brand: string;
  category: string;
  window: string;
  windowShort: string;
  windowEnd: string;
  preparedDate: string;
  nPeers: number;
  thesis: string;
  hero: { label: string; value: string; norm: string };
  levers: {
    recruitment: GapLever;
    retention: GapLever;
    conversion: GapLever;
    sales: GapLever;
  };
  peers: GapPeer[];
  trajectory: { headline: string; weeks: GapWeek[]; peakLabel: string; note: string };
  steps: GapStep[];
  catalog: { headline: string; rows: GapListing[]; note: string };
  recruitmentMath?: {
    samplesPerMonth: number;
    rows: Array<{ samples: string; rate: string; creators: string; videos: string; gmv: string }>;
    note: string;
  };
  benchmark: { rows: GapBenchmarkRow[]; you: GapBenchmarkRow; cohortNote: string; cohortDescription: string };
  caveats: string[];
}

const TONE: Record<LeverStatus, Tone> = { ahead: "good", "at midpoint": "warn", behind: "warn", "far behind": "bad" };
const CHIP: Record<LeverStatus, string> = { ahead: "AHEAD", "at midpoint": "AT MIDPOINT", behind: "BEHIND", "far behind": "FAR BEHIND" };

const leverShape = { value: "string", pctOfNorm: "number", status: "string", stratChip: "string", gap: "string", todo: "string" };
const benchRow = { brand: "string", sales: "string", creators: "string", videos: "string", posting: "string", perVideo: "string" };

const page: Page<GapData> = {
  name: "competitor-gap-analysis",
  description: "Brand vs category peers on four levers (recruitment, retention, conversion, sales): scorecard, lever bars, peer snapshot, trajectory, what to do, ranked steps, catalog, benchmark table.",
  skin: "B",
  shape: {
    brand: "string",
    category: "string",
    window: "string",
    windowShort: "string",
    windowEnd: "string",
    preparedDate: "string",
    nPeers: "number",
    thesis: "string",
    hero: { label: "string", value: "string", norm: "string" },
    levers: { recruitment: leverShape, retention: leverShape, conversion: leverShape, sales: leverShape },
    peers: [{ name: "string", gmv: "string", creators: "string", posting: "string", perVideo: "string", read: "string" }],
    trajectory: { headline: "string", weeks: [{ label: "string", gmv: "number", videos: "number" }], peakLabel: "string", note: "string" },
    steps: [{ title: "string", tag: "string", desc: "string", status: "string" }],
    catalog: { headline: "string", rows: [{ name: "string", sales: "string", units: "string", price: "string" }], note: "string" },
    recruitmentMath: { "?": "object", samplesPerMonth: "number", rows: [{ samples: "string", rate: "string", creators: "string", videos: "string", gmv: "string" }], note: "string" },
    benchmark: { rows: [benchRow], you: benchRow, cohortNote: "string", cohortDescription: "string" },
    caveats: ["string"],
  },
  example: {
    brand: "Example Brand",
    category: "Fitness Supplements",
    window: "Aug 21 to Sep 19, 2026 (30 days)",
    windowShort: "30d",
    windowEnd: "2026-09-19",
    preparedDate: "2026-09-24",
    nPeers: 6,
    thesis: "Example Brand sold $115K through affiliates in the 30 days to Sep 19, 2.8x the median of 6 similar brands in Fitness Supplements. It leads the cohort on sales per video and total sales. Sample activation is the gap left: 188 of 1,698 delivered samples (11%) became a video.",
    hero: { label: "Sales per video, the narrowest lead", value: "$99", norm: "$41" },
    levers: {
      recruitment: { value: "387", pctOfNorm: 128, status: "ahead", stratChip: "AHEAD", gap: "387 creators posted in the window. Peer figures count creators who posted, so the basis matches.", todo: "Recruitment is ahead. Hold volume and put the effort into retention." },
      retention: { value: "300%", pctOfNorm: 46, status: "far behind", stratChip: "SEE CAVEAT", gap: "Creators who posted made 3.0 videos each; peers post 6.6 per creator. Half the roster stops after one video.", todo: "Nudge every one-video creator for a second post with their proven product. Repeat posts cost no sample and no outreach." },
      conversion: { value: "$99", pctOfNorm: 243, status: "ahead", stratChip: "AHEAD", gap: "Each video sells $99 against a peer median of $41.", todo: "Each video sells well. Brief new creators on the formats behind the top-selling videos to keep it there." },
      sales: { value: "$115K", pctOfNorm: 283, status: "ahead", stratChip: "AHEAD", gap: "$115K in the window against a peer median of $41K.", todo: "Sales are ahead. The next dollar comes from retention: more videos from the creators already posting." },
    },
    peers: [
      { name: "Peer median (6 brands)", gmv: "$41K", creators: "303", posting: "657%", perVideo: "$41", read: "The category leader does $85K in 30-day sales on 308 videos. The median peer sells $41K on 990 videos at $41 per video; 2 of the 6 peers posted fewer than 100 videos in the window." },
      { name: "Peer One Nutrition", gmv: "$85K", creators: "412", posting: "748%", perVideo: "$28", read: "The largest peer by sales and the most videos in the cohort. It reaches its total on volume: 3,081 videos at $28 each, a third of Example Brand's rate per video." },
    ],
    trajectory: {
      headline: "21% up over 6 weeks, peaking in the latest week",
      weeks: [
        { label: "Aug 9-15", gmv: 24100, videos: 88 },
        { label: "Aug 16-22", gmv: 26300, videos: 141 },
        { label: "Aug 23-29", gmv: 25400, videos: 172 },
        { label: "Aug 30 - Sep 5", gmv: 26900, videos: 227 },
        { label: "Sep 6-12", gmv: 28700, videos: 338 },
        { label: "Sep 13-19", gmv: 29200, videos: 386 },
      ],
      peakLabel: "week of Sep 13-19",
      note: "Shop basis: 6 seven-day windows of affiliate GMV and videos posted from Example Brand's own stats. Videos grew faster than sales (+338% against +21%), so GMV per video moved from $274 to $76 a week.",
    },
    steps: [
      { title: "Get a second video from every one-video creator", tag: "free · this week", desc: "Half the posting roster stopped after one video. A second post uses the sample they already have.", status: "far behind" },
      { title: "Keep sample volume where it is", tag: "no change", desc: "Recruitment is ahead of the cohort; adding samples before fixing follow-through buys more one-video creators.", status: "ahead" },
      { title: "Brief the top three formats to new creators", tag: "this month", desc: "Sales per video is the strongest lever. Protect it as the roster grows.", status: "ahead" },
      { title: "Re-check in 30 days", tag: "next report", desc: "Posting rate is the number to move. Everything else is holding.", status: "at midpoint" },
    ],
    catalog: {
      headline: "one listing carries 71% of lifetime sales",
      rows: [
        { name: "Hero SKU 12-pack", sales: "$1.42M", units: "48,100", price: "$29.99" },
        { name: "Starter bundle", sales: "$412K", units: "18,300", price: "$22.50" },
        { name: "Single-serve sampler", sales: "$168K", units: "21,000", price: "$7.99" },
      ],
      note: "Lifetime figures from the shop's product list. The hero listing is where every new creator should start.",
    },
    recruitmentMath: {
      samplesPerMonth: 500,
      rows: [
        { samples: "500", rate: "11%", creators: "55", videos: "165", gmv: "$16.3K" },
        { samples: "750", rate: "11%", creators: "83", videos: "248", gmv: "$24.5K" },
        { samples: "1,000", rate: "11%", creators: "110", videos: "330", gmv: "$32.7K" },
      ],
      note: "Uses the measured 11% sample-to-post rate and $99 per video. Raising the post rate moves these rows more than raising samples does.",
    },
    benchmark: {
      rows: [
        { brand: "Peer One Nutrition", sales: "$85K", creators: "412", videos: "3,081", posting: "748%", perVideo: "$28" },
        { brand: "Peer Two Labs", sales: "$52K", creators: "318", videos: "1,244", posting: "391%", perVideo: "$42" },
        { brand: "Peer Three Co", sales: "$41K", creators: "303", videos: "990", posting: "327%", perVideo: "$41" },
        { brand: "Peer Four Wellness", sales: "$38K", creators: "287", videos: "2,105", posting: "733%", perVideo: "$18" },
        { brand: "Peer Five Fuel", sales: "$12K", creators: "96", videos: "78", posting: "81%", perVideo: "$154" },
        { brand: "Peer Six Naturals", sales: "$4K", creators: "61", videos: "44", posting: "72%", perVideo: "$91" },
      ],
      you: { brand: "Example Brand", sales: "$115K", creators: "387", videos: "1,161", posting: "300%", perVideo: "$99" },
      cohortNote: "Two peers posted fewer than 100 videos in the window and pull the median down; the read above uses the median, not the mean, for that reason.",
      cohortDescription: "the six brands nearest Example Brand's sales on the Fitness Supplements category page",
    },
    caveats: [
      "Retention is measured as videos per posting creator. Peer counts include creators who posted; Example Brand's count is its posting roster too, so the bases match this run.",
      "Category pages list brands by marketplace sales, so a brand that sells mostly through its own site is under-represented here.",
    ],
  },
  render(d, doc) {
    const L = d.levers;
    const order = [
      { key: "Recruitment", sub: "(creators)", l: L.recruitment },
      { key: "Retention", sub: "(posting rate)", l: L.retention },
      { key: "Conversion", sub: "(sales / video)", l: L.conversion },
      { key: "Monthly sales", sub: "(GMV)", l: L.sales },
    ];
    let n = 0;
    const h2 = (t: string) => numberedH2(++n, t);

    const masthead = `<header class="masthead">
  <div class="eyebrow">TikTok Shop · Competitive gap analysis</div>
  <h1>${esc(d.brand)}</h1>
  <div class="meta"><span><b>Category</b> ${esc(d.category)}</span><span><b>Window</b> ${esc(d.window)}</span><span><b>Benchmark</b> ${d.nPeers} similar brands</span><span><b>Prepared</b> ${esc(d.preparedDate)}</span><span><b>Source</b> TikTok Shop marketplace and shop data</span></div>
</header>`;

    const thesis = `<div class="thesis">
  <p class="lead">${esc(d.thesis)}</p>
  <div class="bignum"><div class="k">${esc(d.hero.label)}</div><div class="v">${esc(d.hero.value)}</div><div class="s">vs <b>${esc(d.hero.norm)}</b> for similar brands</div></div>
</div>`;

    const scorecard = h2(`Scorecard: ${d.window} vs similar brands`) + scoreTiles(order.map((o) => ({ label: `${o.key} ${o.sub}`, value: o.l.value, sub: `${o.l.pctOfNorm.toLocaleString()}% of similar`, chip: CHIP[o.l.status], tone: TONE[o.l.status] })));

    const levers = h2("Each lever as a share of the similar-brand level") + leverBars(order.map((o) => ({ label: o.key, pct: o.l.pctOfNorm, tone: TONE[o.l.status], status: o.l.status })), { normLabel: "Dashed line = similar-brand norm (100%)" });

    const peers = h2("Competitor snapshot: how the peers are doing") + peerCards(d.peers.map((p) => ({ name: p.name, stats: [{ value: p.gmv, unit: "GMV" }, { value: p.creators, unit: "creators" }, { value: p.posting, unit: "posting" }, { value: p.perVideo, unit: "/video" }], read: p.read })));

    const traj = h2(`Trajectory: ${d.trajectory.headline}`) + trajectory({ points: d.trajectory.weeks.map((w) => ({ label: w.label, bar: w.gmv, line: w.videos })), barLabel: "Weekly sales (GMV)", lineLabel: "Videos posted", fmtBar: moneyK, note: `Proven peak: ${d.trajectory.peakLabel}` }) + `<p class="note">${esc(d.trajectory.note)}</p>`;

    const strat = h2("What to do about each lever") + strategyCards([order[1]!, order[0]!, order[2]!, order[3]!].map((o) => ({ title: o.key, chip: o.l.stratChip, chipTone: TONE[o.l.status], gap: o.l.gap, todo: o.l.todo })));

    const steps = h2("Where to start: ranked by impact") + stepCards(d.steps.map((s) => ({ title: s.title, tag: s.tag, desc: s.desc, tone: TONE[s.status] })));

    const catalog = h2(`Catalog: ${d.catalog.headline}`) + tableWrap(`<table><thead><tr><th class="text">Listing</th><th class="num">Lifetime sales</th><th class="num">Lifetime units</th><th class="num">Price</th></tr></thead><tbody>${d.catalog.rows.map((r) => `<tr><td class="text">${esc(r.name)}</td><td class="num">${esc(r.sales)}</td><td class="num">${esc(r.units)}</td><td class="num">${esc(r.price)}</td></tr>`).join("")}</tbody></table>`, { fit: true }) + `<p class="note">${esc(d.catalog.note)}</p>`;

    const rm = d.recruitmentMath;
    const math = rm
      ? h2(`Recruitment math: sizing a ${rm.samplesPerMonth.toLocaleString()}-sample/month program`) + tableWrap(`<table><thead><tr><th>Samples/mo</th><th class="num">Sample-to-post rate</th><th class="num">New posting creators</th><th class="num">New videos (est.)</th><th class="num">Incremental GMV/mo</th></tr></thead><tbody>${rm.rows.map((r) => `<tr><td>${esc(r.samples)}</td><td class="num">${esc(r.rate)}</td><td class="num">${esc(r.creators)}</td><td class="num">${esc(r.videos)}</td><td class="num">${esc(r.gmv)}</td></tr>`).join("")}</tbody></table>`, { fit: true }) + `<p class="note">${esc(rm.note)}</p>`
      : "";

    const row = (r: GapBenchmarkRow, you = false) => `<tr${you ? ' class="you"' : ""}><td class="text">${esc(r.brand)}</td><td class="num">${esc(r.sales)}</td><td class="num">${esc(r.creators)}</td><td class="num">${esc(r.videos)}</td><td class="num">${esc(r.posting)}</td><td class="num">${esc(r.perVideo)}</td></tr>`;
    const bench = h2(`The benchmark: your ${d.nPeers} similar brands`) + tableWrap(`<table><thead><tr><th class="text">Brand</th><th class="num">Sales (${esc(d.windowShort)})</th><th class="num">Creators</th><th class="num">Videos</th><th class="num">Posting %</th><th class="num">$/Video</th></tr></thead><tbody>${d.benchmark.rows.map((r) => row(r)).join("")}${row(d.benchmark.you, true)}</tbody></table>`, { fit: true }) + `<p class="note">${esc(d.benchmark.cohortNote)}</p>`;

    const caveats = h2("Things to keep in mind when reading this") + d.caveats.map((c) => `<p class="note caveat">${esc(c)}</p>`).join("");

    const legend = `<p class="legend">Levers: Recruitment = creators · Retention = videos ÷ creators, shown as % · Conversion = GMV ÷ videos · Monthly sales = GMV. "Similar brands" = ${esc(d.benchmark.cohortDescription)}. Percentages are the brand's value as a share of that cohort's median. Ranks are out of ${d.nPeers + 1} (the brand plus ${d.nPeers} peers).</p>`;

    return houseDocument({
      title: `${d.brand}: Competitive gap analysis ${d.windowEnd}`,
      body: masthead + thesis + scorecard + levers + peers + traj + strat + steps + catalog + math + bench + caveats + legend,
      skin: doc.skin,
      brand: doc.brand,
      footer: { label: "Competitive gap analysis · read-only", basis: `Prepared ${d.preparedDate} · TikTok Shop marketplace and shop data · windows ending ${d.windowEnd} · figures rounded for readability` },
      extraCss: `
.masthead{border-top:3px solid var(--ink);padding-top:18px;margin-top:8px}
.masthead .eyebrow{font-family:var(--font-mono);font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--clay-deep);font-weight:700}
.masthead h1{font-size:40px;line-height:1.05;letter-spacing:-.02em;margin:14px 0 0}
.masthead .meta{font-family:var(--font-mono);font-size:12.5px;color:var(--slate);margin-top:18px;display:flex;flex-wrap:wrap;gap:6px 22px;border-top:2px solid var(--ink);padding-top:14px}
.masthead .meta b{color:var(--ink);font-weight:700}
.thesis{display:grid;grid-template-columns:1fr 260px;gap:30px;align-items:center;background:var(--clay);border:4px solid var(--ink);box-shadow:12px 12px 0 var(--ink);padding:30px 34px;margin:40px 0 8px}
.thesis .lead{font-size:19px;line-height:1.5;margin:0;letter-spacing:-.01em;color:#fff}
.thesis .lead b{color:#fff;font-weight:800}
.bignum{border-left:3px solid var(--clay-tint);padding-left:30px}
.bignum .k{font-family:var(--font-mono);font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:var(--clay-tint)}
.bignum .v{font-family:var(--font-mono);font-size:54px;font-weight:700;line-height:1;color:#fff;margin:6px 0}
.bignum .s{font-size:14px;color:#fff}
.bignum .s b{color:#fff}
.note{font-size:13.5px;color:var(--slate);line-height:1.65;margin:14px 0 0}
.note.caveat{background:var(--amber-tint);border:3px solid var(--ink);box-shadow:6px 6px 0 var(--clay);padding:14px 18px;margin:14px 0 0}
tr.you td{background:var(--clay);color:#fff;font-weight:800}
@media(max-width:760px){.thesis{grid-template-columns:1fr;gap:22px}.bignum{border-left:0;border-top:3px solid var(--clay-tint);padding-left:0;padding-top:20px}.masthead h1{font-size:30px}}`,
    });
  },
};

export default page;
