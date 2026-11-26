/**
 * weekly-exec-deck: the weekly TikTok Shop executive report as a slide deck.
 *
 * Generic across clients: the adapter in a client repo maps its engine model
 * onto this shape. Exec framing rule: the What's Working slides state only
 * positive traits, never a comparison against weaker videos.
 */
import type { Deck, SlideSpec } from "../kit/deck.ts";
import { money, compact } from "../kit/format.ts";
import { actionRows, bulletList, capText, columns, creativeCards, dividerBody, glanceBody, heading, kpiGrid, lineChart, miniTrends, productBoard, pyramid, ranked, scoreTable, simpleTable, spotlightBody, stepFunnel, tagCards, traitChips, trend, videoGrid, type BoardRow, type Series, type Spotlight, type TagCard, type VideoCard } from "../kit/deck/slides.ts";
import { esc } from "../kit/house-skin/index.ts";

const KPI = { label: "string", value: "string", delta: "number?", note: "string?", goodWhen: "string?" };
const TAG = { tag: "string", title: "string", body: "string" };
const VIDEO = { title: "string?", handle: "string", url: "string", cover: "string?", cover2: "string?", stats: [{ value: "string", label: "string" }], caption: "string?", analysis: { "?": "optional", hook: "string?", overview: "string?", points: "array?", tags: "array?" } };
const WORKING = {
  "?": "optional",
  coverage: "string",
  lead: "string?",
  traits: [{ label: "string", value: "string" }],
  hooks: ["string"],
  points: ["string"],
  trend: { "?": "optional", title: "string", note: "string?", unit: "string", dates: ["string"], highlightFrom: "number", series: [{ label: "string", values: ["number?"] }] },
};

/** A daily line under a What is working slide. unit "usd" formats the axis as dollars, "count" as plain numbers. */
export interface WorkingTrend {
  title: string;
  note?: string;
  unit: "usd" | "count";
  dates: string[];
  highlightFrom: number;
  series: Series[];
}

export interface WeeklyExecData {
  brand: string;
  period: string;
  compare: string;
  verdict: string;
  /** Optional photo cover (editorial theme): a full-bleed image as a data:image URI and a short monogram. The verdict then moves to the at-a-glance page. */
  coverPhoto?: { image: string; mark?: string } | null;
  kpis: Array<{ label: string; value: string; delta: number | null; note?: string; goodWhen?: "up" | "down" }>;
  read?: string;
  topCreators: Array<{ handle: string; gmv: number; videos: number }>;
  retention: {
    label: string;
    weeks: Array<{ week: string; active: number; fresh: number; gmv: number }>;
    window: Array<{ label: string; value: string }>;
    /** One sentence on the cohort table, naming the months it compares. */
    cohortRead?: string;
  };
  cohorts: Array<{ cohort: string; size: number; posted: string; earned: string }>;
  bottleneck?: string;
  ads?: { kpis: WeeklyExecData["kpis"]; campaigns: Array<{ name: string; spend: number; revenue: number; roi: number; orders: number }> } | null;
  /** The slide says which window and which ranking the cards show; the adapter knows, the kit does not. */
  creativesTitle: string;
  creativesSub: string;
  creatives: Array<{ handle: string; figs: string; hook: string; url: string | null; cover?: string }>;
  hookClusters: string[];
  newIn: Array<{ handle: string; gmv: number }>;
  trending: string[];
  workingAds?: { coverage: string; lead?: string; traits: Array<{ label: string; value: string }>; hooks: string[]; points: string[]; trend?: WorkingTrend } | null;
  workingAffiliates?: { coverage: string; lead?: string; traits: Array<{ label: string; value: string }>; hooks: string[]; points: string[]; trend?: WorkingTrend } | null;
  takeaways: string[];
  /** Video-led sections. Each is optional: a deck without them renders the original text slides. */
  spotlights?: { items: Spotlight[] } | null;
  creatorCards?: { sub: string; items: VideoCard[] } | null;
  products?: { sub: string; takeaway?: string; items: VideoCard[] } | null;
  levels?: { note: string; rows: Array<{ level: string; creators: number; gmvShare: number; gmv: number; medianVideos: number; activeThisWeek: string }> } | null;
  trendingVideos?: { items: VideoCard[] } | null;
  /** Daily trend slide: the report week shaded inside a longer daily window. */
  daily?: { title: string; sub: string; dates: string[]; highlightFrom: number; series: Series[]; minis: Array<{ label: string; value: string; note?: string; values: Array<number | null> }> } | null;
  /** Product leaderboard: photo, figures, daily trend, best video. Replaces the products video slide when present. */
  productBoard?: { title: string; sub: string; takeaway?: string; columns: string[]; sparkLabel: string; rows: BoardRow[] } | null;
  /** At-a-glance page after the cover: one figure, the read, the decisions it asks for. */
  glance?: { figure: string; figureLabel: string; read: string; actions: TagCard[] } | null;
  /** Footer source lines. `shop` goes on every shop-data slide; the category and tier slides carry their own. */
  sources?: { shop: string } | null;
  /** Category context: a divider, a peer comparison table, and peer videos beside this week's new videos. */
  category?: {
    divider: { kicker: string; title: string; lead: string; source: string };
    table: { title: string; sub: string; head: string[]; rows: Array<{ cells: string[]; own?: boolean; muted?: boolean }>; legend: string; actions: TagCard[]; source: string };
    videos: { title: string; sub: string; items: VideoCard[]; source: string } | null;
  } | null;
  /** Creator-level pyramid (top level first) with its table. */
  tiers?: { title: string; sub: string; bands: Array<{ label: string; value: string }>; head: string[]; rows: string[][]; legend: string; source: string } | null;
  /** A step funnel shown on the creator-levels slide. */
  funnel?: { title: string; steps: Array<{ label: string; value: string; note?: string }>; note: string } | null;
  /** Title for the paid slide when the window differs from the report week. */
  adsTitle?: string;
  /** Creatives ranked by return, beside the spend-ranked cards. */
  creativesByRoi?: { title: string; rows: string[][]; note: string } | null;
  /** The closing action list. Replaces the takeaways slide when present. */
  actions?: { title: string; items: Array<{ action: string; detail?: string; owner: string; due: string }> } | null;
}

/** With a daily trend the chart takes the room of the second row of traits and the third hook and selling point: three traits, two hooks and two points, shorter caps. */
const workingBody = (w: NonNullable<WeeklyExecData["workingAds"]>, where: string): string =>
  (w.lead ? `<div class="card summary" data-slot="lead">${esc(capText(`${where}.lead`, w.lead, w.trend ? 220 : 260))}</div>` : "") + traitChips(w.traits, `${where}.traits`, w.trend ? 3 : 6) + columns("two", heading("Hooks that land") + bulletList(w.hooks, `${where}.hooks`, w.trend ? 2 : 3, w.trend ? 120 : 150), heading("Selling points") + bulletList(w.points, `${where}.points`, w.trend ? 2 : 3, w.trend ? 120 : 150)) +
  (w.trend ? workingTrend(w.trend, `${where}.trend`) : "") +
  `<p class="legend">${esc(capText(`${where}.coverage`, w.coverage, 140))}</p>`;

/** The compact daily chart on a What is working slide: a labelled line, the report week shaded. */
const workingTrend = (t: WorkingTrend, where: string): string => {
  const fmt = t.unit === "usd" ? (n: number) => "$" + compact(n) : (n: number) => compact(n);
  const head = `<div class="wt-head" data-slot="trend-title"><b>${esc(capText(`${where}.title`, t.title, 50))}</b>${t.note ? `<span>${esc(capText(`${where}.note`, t.note, 60))}</span>` : ""}</div>`;
  return `<div class="wt">${head}${lineChart({ dates: t.dates, series: t.series, highlightFrom: t.highlightFrom, highlightLabel: "This week", fmt, height: 100, where })}</div>`;
};

/** 28 example dates for the daily slides. */
const EX_DATES = Array.from({ length: 28 }, (_, i) => new Date(Date.UTC(2026, 7, 31 + i)).toISOString().slice(0, 10));

const deck: Deck<WeeklyExecData> = {
  name: "weekly-exec-deck",
  description: "Weekly TikTok Shop executive report: verdict, program KPIs, video spotlights, creators, products, creator levels, retention, ads, creatives, what is working, takeaways. Video sections are optional.",
  skin: "B",
  shape: {
    brand: "string",
    period: "string",
    compare: "string",
    verdict: "string",
    coverPhoto: { "?": "optional", image: "string", mark: "string?" },
    kpis: [KPI],
    read: "string?",
    topCreators: [{ handle: "string", gmv: "number", videos: "number" }],
    retention: { label: "string", weeks: [{ week: "string", active: "number", fresh: "number", gmv: "number" }], window: [{ label: "string", value: "string" }], cohortRead: "string?" },
    cohorts: [{ cohort: "string", size: "number", posted: "string", earned: "string" }],
    bottleneck: "string?",
    ads: { "?": "optional", kpis: [KPI], campaigns: [{ name: "string", spend: "number", revenue: "number", roi: "number", orders: "number" }] },
    creativesTitle: "string",
    creativesSub: "string",
    creatives: [{ handle: "string", figs: "string", hook: "string", url: "string?", cover: "string?" }],
    hookClusters: ["string"],
    newIn: [{ handle: "string", gmv: "number" }],
    trending: ["string"],
    workingAds: WORKING,
    workingAffiliates: WORKING,
    takeaways: ["string"],
    spotlights: { "?": "optional", items: [{ tag: "string", title: "string", video: VIDEO, overview: "string", why: [{ title: "string", body: "string" }], brief: "string?", window: "string?" }] },
    creatorCards: { "?": "optional", sub: "string", items: [VIDEO] },
    products: { "?": "optional", sub: "string", takeaway: "string?", items: [VIDEO] },
    levels: { "?": "optional", note: "string", rows: [{ level: "string", creators: "number", gmvShare: "number", gmv: "number", medianVideos: "number", activeThisWeek: "string" }] },
    trendingVideos: { "?": "optional", items: [VIDEO] },
    daily: { "?": "optional", title: "string", sub: "string", dates: ["string"], highlightFrom: "number", series: [{ label: "string", values: ["number?"] }], minis: [{ label: "string", value: "string", note: "string?", values: ["number?"] }] },
    glance: { "?": "optional", figure: "string", figureLabel: "string", read: "string", actions: [TAG] },
    sources: { "?": "optional", shop: "string" },
    category: {
      "?": "optional",
      divider: { kicker: "string", title: "string", lead: "string", source: "string" },
      table: { title: "string", sub: "string", head: ["string"], rows: [{ cells: ["string"], own: "boolean?", muted: "boolean?" }], legend: "string", actions: [TAG], source: "string" },
      videos: { "?": "optional", title: "string", sub: "string", items: [VIDEO], source: "string" },
    },
    tiers: { "?": "optional", title: "string", sub: "string", bands: [{ label: "string", value: "string" }], head: ["string"], rows: [["string"]], legend: "string", source: "string" },
    funnel: { "?": "optional", title: "string", steps: [{ label: "string", value: "string", note: "string?" }], note: "string" },
    adsTitle: "string?",
    creativesByRoi: { "?": "optional", title: "string", rows: [["string"]], note: "string" },
    actions: { "?": "optional", title: "string", items: [{ action: "string", detail: "string?", owner: "string", due: "string" }] },
    productBoard: {
      "?": "optional", title: "string", sub: "string", takeaway: "string?", columns: ["string"], sparkLabel: "string",
      rows: [{ name: "string", sub: "string?", image: "string?", cells: [{ value: "string", delta: "number?", note: "string?" }], spark: { "?": "optional", values: ["number?"], highlightFrom: "number?" }, video: { "?": "optional", url: "string", cover: "string?", handle: "string" } }],
    },
  },
  example: {
    brand: "Example Brand",
    glance: {
      figure: "$412K",
      figureLabel: "Shop GMV, +8.2% on the prior week",
      read: "More creators posted and each video earned slightly more. The gap sits in converting new posters into earners.",
      actions: [
        { tag: "Double down", title: "Brief the routine hook", body: "The top two videos open on a routine; brief it to every new poster." },
        { tag: "Fix", title: "Turn posters into earners", body: "Most new posters have no sale yet; follow up on the first video." },
      ],
    },
    sources: { shop: "TikTok Shop data, pulled Sep 28" },
    category: {
      divider: { kicker: "Category context", title: "How the category moved", lead: "Where the brand sits against its peers this week.", source: "TikTok Shop marketplace estimates" },
      table: {
        title: "Peers this week",
        sub: "Marketplace estimates, Sep 21 to Sep 27",
        head: ["Brand", "GMV, week", "GMV, 30 days", "Videos, week", "GMV per video", "Roster"],
        rows: [
          { cells: ["Peer one", "$220K", "$950K", "420", "$524", "9.7K"] },
          { cells: ["Example Brand", "$48K", "$239K", "210", "$232", "4.2K"], own: true },
        ],
        legend: "Estimates from public marketplace data; they will not match the shop's own figures.",
        actions: [{ tag: "Watch", title: "Peer video volume", body: "Peers post four times the videos; track the gap weekly." }],
        source: "TikTok Shop marketplace estimates",
      },
      videos: null,
    },
    tiers: {
      title: "1,200 creators at level 3 and above",
      sub: "Levels by 30-day affiliate GMV",
      bands: [{ label: "L5", value: "40 creators" }, { label: "L4", value: "300 creators" }, { label: "L3", value: "860 creators" }],
      head: ["Level", "Creators", "Posted", "GMV", "Samples"],
      rows: [["L5", "40", "2", "$310", "4"], ["L4", "300", "9", "$120", "20"], ["L3", "860", "30", "$900", "60"], ["L3+ total", "1,200", "41", "$1,330", "84"]],
      legend: "Creators who have worked with the shop, by level.",
      source: "TikTok Shop data",
    },
    funnel: { title: "This week's samples", steps: [{ label: "Shipped", value: "402" }, { label: "Posted", value: "106", note: "26% of shipped" }, { label: "Earning", value: "13", note: "12% of posted" }], note: "Status as of the pull date." },
    adsTitle: "GMV Max",
    creativesByRoi: { title: "Highest ROI", rows: [["@creator_two", "3.9x", "$1.2K"], ["@creator_one", "3.4x", "$4.1K"]], note: "Creatives with at least $100 spend." },
    actions: { title: "What to do next week", items: [{ action: "Confirm ad spend after the reporting gap", detail: "No spend was reported after Sep 24.", owner: "Paid team", due: "Sep 30" }] },
    period: "Sep 21 to Sep 27",
    compare: "Sep 14 to Sep 20",
    verdict: "Affiliate GMV grew 12% on more creators posting, and ad ROI held above 3x.",
    kpis: [
      { label: "Total GMV", value: "$412K", delta: 8.2, note: "all channels" },
      { label: "Affiliate GMV", value: "$301K", delta: 12.1 },
      { label: "Units sold", value: "9,840", delta: 6.4 },
      { label: "Video views", value: "18.2M", delta: 3.1 },
      { label: "GMV per video", value: "$118", delta: 4.0 },
      { label: "Creators posting", value: "1,142", delta: 9.0 },
      { label: "First-time posters", value: "216", delta: 14.5 },
      { label: "Samples shipped", value: "1,380", delta: -2.0, goodWhen: "up" },
    ],
    read: "More creators are posting and each video earns slightly more.",
    topCreators: [
      { handle: "@creator_one", gmv: 21400, videos: 9 },
      { handle: "@creator_two", gmv: 17250, videos: 6 },
      { handle: "@creator_three", gmv: 12800, videos: 11 },
    ],
    retention: {
      label: "Retention is improving: more creators came back than left.",
      weeks: [
        { week: "Aug 3", active: 920, fresh: 180, gmv: 210000 },
        { week: "Aug 10", active: 980, fresh: 190, gmv: 232000 },
        { week: "Aug 17", active: 1010, fresh: 175, gmv: 244000 },
        { week: "Aug 24", active: 1040, fresh: 201, gmv: 251000 },
      ],
      window: [
        { label: "Active", value: "1,142" },
        { label: "New", value: "216" },
        { label: "Returning", value: "926" },
        { label: "Retained", value: "804" },
        { label: "Reactivated", value: "122" },
        { label: "Churned", value: "190" },
      ],
    },
    cohorts: [
      { cohort: "Jun", size: 240, posted: "61% / 44%", earned: "38% / 27%" },
      { cohort: "Jul", size: 268, posted: "64% / 47%", earned: "41% / 29%" },
    ],
    bottleneck: "Biggest sample bottleneck: content pending after delivery.",
    ads: {
      kpis: [
        { label: "Ad spend", value: "$31.2K", delta: 5.0, goodWhen: "down" },
        { label: "Ad revenue", value: "$104K", delta: 9.0 },
        { label: "ROI", value: "3.3x", delta: 3.8 },
        { label: "Orders", value: "2,310", delta: 7.2 },
      ],
      campaigns: [
        { name: "Hero product", spend: 18200, revenue: 62400, roi: 3.4, orders: 1400 },
        { name: "Bundle push", spend: 9100, revenue: 27300, roi: 3.0, orders: 640 },
      ],
    },
    creativesTitle: "Top creatives, last 30 days",
    creativesSub: "Ranked by ad spend and ROI",
    creatives: [
      { handle: "@creator_one", figs: "$4,120 spend · 3.9x ROI · 210 orders", hook: "Before and after in the first two seconds", url: "https://www.tiktok.com/@creator_one/video/1" },
      { handle: "@creator_two", figs: "$3,380 spend · 3.4x ROI · 160 orders", hook: "Creator shows the product in use at once", url: null },
    ],
    hookClusters: ["Result shown before any talking", "Direct question to the viewer"],
    newIn: [
      { handle: "@new_one", gmv: 5200 },
      { handle: "@new_two", gmv: 3900 },
    ],
    trending: ["Category product A is climbing on TikTok Shop", "Competitor video on routine format drew 1.2M views"],
    workingAds: {
      coverage: "Based on 40 of 52 analysed ad creatives.",
      lead: "Lead with the result and show the product in the first three seconds.",
      traits: [
        { label: "Product in first 3s", value: "Yes" },
        { label: "Face on screen", value: "Yes" },
      ],
      hooks: ["Result first, explanation after"],
      points: ["Visible texture change"],
      trend: {
        title: "Daily ad spend and ad revenue",
        note: "last 28 days",
        unit: "usd",
        dates: EX_DATES,
        highlightFrom: 21,
        series: [
          { label: "Ad spend", values: EX_DATES.map((_, i) => 4000 + ((i * 431) % 900)) },
          { label: "Ad revenue", values: EX_DATES.map((_, i) => 9000 + ((i * 977) % 2400)) },
        ],
      },
    },
    workingAffiliates: null,
    takeaways: ["Keep scaling the two creators above $15K", "Brief new posters on result-first hooks", "Hold ad budget; ROI is above target"],
    spotlights: {
      items: [
        {
          tag: "#1 video this week",
          title: "Ever noticed how tight your skin feels after a shower?",
          video: { handle: "@creator_one", url: "https://www.tiktok.com/@creator_one/video/1", stats: [{ value: "$4.1K", label: "GMV to date" }, { value: "92K", label: "Views" }] },
          overview: "A one-take routine video. The creator names a common problem in the first line, unboxes the set, then shows each product on skin before holding the box to camera.",
          why: [
            { title: "The hook is a question", body: "It names a problem most viewers have had, so they stay to see the fix." },
            { title: "The product is on skin", body: "Every product is shown in use, not just held up, so the result is believable." },
          ],
        },
      ],
    },
    creatorCards: {
      sub: "Posts from this week, GMV to date. Cover = each creator's best video",
      items: [
        { handle: "@creator_one", url: "https://www.tiktok.com/@creator_one/video/1", stats: [{ value: "$21.4K", label: "GMV to date" }, { value: "9", label: "videos, 5 earning" }], analysis: { hook: "Your body deserves skincare too.", overview: "A shelf of body care products with a voiceover on upgrading the shower routine for softer skin.", points: ["Upgrading your shower routine is easy", "Soft, smooth, moisturized skin"], tags: ["casual", "review", "faceless"] } },
        { handle: "@creator_two", url: "https://www.tiktok.com/@creator_two/video/2", stats: [{ value: "$17.3K", label: "GMV to date" }, { value: "6", label: "videos, 4 earning" }], analysis: { hook: "Stop. Watch this before you buy a body wash.", overview: "A creator tests the wash on camera and compares it with the one she used before.", points: ["Visible exfoliation after one use"], tags: ["energetic", "demo", "face on camera"] } },
        { handle: "@creator_three", url: "https://www.tiktok.com/@creator_three/video/3", stats: [{ value: "$9.8K", label: "GMV to date" }, { value: "4", label: "videos, 2 earning" }] },
      ],
    },
    products: {
      sub: "Top products by GMV this week. Cover = the product's best video",
      takeaway: "The bundle carries the week; the serum grew fastest.",
      items: [
        { title: "Body care bundle", handle: "@creator_one", url: "https://www.tiktok.com/@creator_one/video/1", stats: [{ value: "$88K", label: "GMV, +12%" }, { value: "71%", label: "from affiliates" }] },
        { title: "Vitamin serum", handle: "@creator_two", url: "https://www.tiktok.com/@creator_two/video/2", stats: [{ value: "$41K", label: "GMV, +30%" }, { value: "64%", label: "from affiliates" }] },
      ],
    },
    levels: {
      note: "Creators who posted in the last 30 days, ranked by GMV from those posts.",
      rows: [
        { level: "Top 10", creators: 10, gmvShare: 42, gmv: 126000, medianVideos: 11, activeThisWeek: "90%" },
        { level: "Ranks 11 to 50", creators: 40, gmvShare: 31, gmv: 93000, medianVideos: 6, activeThisWeek: "68%" },
        { level: "Other earners", creators: 420, gmvShare: 27, gmv: 81000, medianVideos: 2, activeThisWeek: "35%" },
        { level: "Posted, no sales yet", creators: 610, gmvShare: 0, gmv: 0, medianVideos: 1, activeThisWeek: "22%" },
      ],
    },
    trendingVideos: null,
    daily: {
      title: "Affiliate GMV $301K this week, the best 7 days of the month",
      sub: "Daily, last 28 days. Shaded = this week",
      dates: EX_DATES,
      highlightFrom: 21,
      series: [
        { label: "Shop GMV", values: EX_DATES.map((_, i) => 52000 + ((i * 7919) % 9000) + i * 300) },
        { label: "Affiliate GMV", values: EX_DATES.map((_, i) => 36000 + ((i * 5113) % 7000) + i * 250) },
      ],
      minis: [
        { label: "Videos posted", value: "1,240", note: "this week", values: EX_DATES.map((_, i) => 160 + ((i * 37) % 40)) },
        { label: "Creators posting", value: "1,142", note: "this week", values: EX_DATES.map((_, i) => 150 + ((i * 53) % 35)) },
        { label: "Ad spend", value: "$31.2K", note: "this week", values: EX_DATES.map((_, i) => 4000 + ((i * 431) % 900)) },
      ],
    },
    productBoard: {
      title: "Top 5 products, $280K GMV this week",
      sub: "By GMV this week. Trend = daily GMV, last 28 days",
      takeaway: "The bundle carries the week; the serum grew fastest.",
      columns: ["GMV", "Units", "From affiliates", "Ad ROI"],
      sparkLabel: "Daily GMV, 28 days",
      rows: [
        { name: "Body care bundle", sub: "$82.00", cells: [{ value: "$88K", delta: 12.0 }, { value: "1,070" }, { value: "71%" }, { value: "3.1x" }], spark: { values: EX_DATES.map((_, i) => 9000 + ((i * 811) % 3000)), highlightFrom: 21 }, video: { handle: "@creator_one", url: "https://www.tiktok.com/@creator_one/video/1" } },
        { name: "Vitamin serum", sub: "$24.00", cells: [{ value: "$41K", delta: 30.0 }, { value: "1,710" }, { value: "64%" }, { value: "2.7x" }], spark: { values: EX_DATES.map((_, i) => 3000 + i * 90), highlightFrom: 21 }, video: { handle: "@creator_two", url: "https://www.tiktok.com/@creator_two/video/2" } },
      ],
    },
  },
  label: () => "Weekly executive report",
  slides(d): SlideSpec[] {
    const out: SlideSpec[] = [];
    const src = d.sources?.shop;
    const push = (x: SlideSpec) => out.push(x.source || x.cls === "cover" || !src ? x : { ...x, source: src });
    push({
      cls: "cover",
      eyebrow: "Weekly executive report",
      title: d.brand,
      body: d.coverPhoto && /^data:image\/(png|jpe?g|webp);base64,/.test(d.coverPhoto.image)
        ? `<img class="cv-photo" src="${d.coverPhoto.image}" alt="">${d.coverPhoto.mark ? `<div class="cv-mono">${esc(capText("coverPhoto.mark", d.coverPhoto.mark, 2))}</div>` : ""}<h1>${esc(capText("brand", d.brand, 40))} TikTok Shop</h1><div class="cv-period">Weekly executive report &nbsp;|&nbsp; ${esc(d.period)}</div>`
        : `<div class="sl-eyebrow">Weekly executive report</div><h1>${esc(capText("brand", d.brand, 40))} TikTok Shop</h1><div class="cv-period">${esc(d.period)} &nbsp;&middot;&nbsp; vs ${esc(d.compare)}</div><div class="cv-verdict" data-slot="verdict">${esc(capText("verdict", d.verdict, 200))}</div>`,
    });
    if (d.glance) push({ eyebrow: "At a glance", title: "The week in one page", sub: `${d.period} vs ${d.compare}`, body: glanceBody(d.coverPhoto ? { ...d.glance, lead: d.verdict } : d.glance) });
    push({ eyebrow: "Program performance", title: "Where the week landed", sub: `${d.period} vs ${d.compare}`, body: kpiGrid(d.kpis) + (d.read ? `<p class="legend">${esc(capText("read", d.read, 160))}</p>` : "") });
    if (d.daily) {
      const dl = d.daily;
      push({
        eyebrow: "Daily trend",
        title: capText("daily.title", dl.title, 70),
        sub: capText("daily.sub", dl.sub, 90),
        body: lineChart({ dates: dl.dates, series: dl.series, highlightFrom: dl.highlightFrom, highlightLabel: "This week", fmt: (n) => "$" + compact(n), height: 190, where: "daily" }) + miniTrends(dl.minis.map((m) => ({ ...m, highlightFrom: dl.highlightFrom })), "daily.minis"),
      });
    }
    if (d.category) {
      const c = d.category;
      push({ cls: "divider", eyebrow: c.divider.kicker, title: c.divider.title, body: dividerBody(c.divider, "category.divider"), source: c.divider.source });
      push({
        eyebrow: "Category context",
        title: capText("category.table.title", c.table.title, 56),
        sub: capText("category.table.sub", c.table.sub, 90),
        body: scoreTable(c.table.head, c.table.rows, { maxRows: 7, where: "category.table" }) + (c.table.actions.length ? tagCards(c.table.actions, "category.table.actions", 2) : "") + `<p class="legend">${esc(capText("category.table.legend", c.table.legend, 140))}</p>`,
        source: c.table.source,
      });
      if (c.videos?.items.length) {
        push({
          eyebrow: "Category context",
          title: capText("category.videos.title", c.videos.title, 70),
          sub: capText("category.videos.sub", c.videos.sub, 90),
          body: columns("wide-left", videoGrid(c.videos.items, "category.videos", { size: "md", max: 3 }), heading("Our top new videos this week") + simpleTable(["Creator", "GMV to date"], d.newIn.map((n) => [n.handle, money(n.gmv)]), { maxRows: 6, where: "newIn" })),
          source: c.videos.source,
        });
      }
    }
    for (const [i, sp] of (d.spotlights?.items ?? []).slice(0, 2).entries()) {
      push({ eyebrow: "What moved the needle", title: capText(`spotlights[${i}].title`, sp.title, 90), ...(sp.window ? { sub: capText(`spotlights[${i}].window`, sp.window, 60) } : {}), body: spotlightBody(sp, `spotlights[${i}]`) });
    }
    push(
      d.creatorCards?.items.length
        ? { eyebrow: "Creators", title: "Top creators this week", sub: capText("creatorCards.sub", d.creatorCards.sub, 90), body: videoGrid(d.creatorCards.items, "creatorCards", d.creatorCards.items.some((x) => x.analysis) ? { layout: "row", max: 3 } : { size: "md", max: 4 }) }
        : {
            eyebrow: "Creators",
            title: "Top creators by GMV",
            sub: `Posts from ${d.period}, GMV to date`,
            body: ranked(d.topCreators.map((c) => ({ label: c.handle, value: c.gmv, display: `${money(c.gmv)} · ${c.videos} videos` }))),
          },
    );
    if (d.productBoard?.rows.length) {
      const pb = d.productBoard;
      push({
        eyebrow: "Products",
        title: capText("productBoard.title", pb.title, 70),
        sub: capText("productBoard.sub", pb.sub, 90),
        body: productBoard(pb.rows, { columns: pb.columns, sparkLabel: pb.sparkLabel, where: "productBoard" }) + (pb.takeaway ? `<div class="card summary" data-slot="productBoard.takeaway">${esc(capText("productBoard.takeaway", pb.takeaway, 200))}</div>` : ""),
      });
    } else if (d.products?.items.length) {
      push({
        eyebrow: "Products",
        title: "What sold, and the video selling it",
        sub: capText("products.sub", d.products.sub, 90),
        body: videoGrid(d.products.items, "products", d.products.items.some((x) => x.analysis) ? { layout: "row", max: 3 } : { size: "md", max: 3 }) + (d.products.takeaway ? `<div class="card summary" data-slot="products.takeaway">${esc(capText("products.takeaway", d.products.takeaway, 200))}</div>` : ""),
      });
    }
    if (d.levels?.rows.length) {
      push({
        eyebrow: "Creator levels",
        title: "Where the GMV comes from, by creator rank",
        sub: "Last 30 days",
        body:
          columns(
            "two",
            ranked(d.levels.rows.map((r) => ({ label: r.level, value: r.gmvShare, display: `${r.gmvShare.toFixed(0)}% of GMV · ${money(r.gmv)}` })), "levels"),
            simpleTable(["Rank", "Creators", "Median videos", "Posted this week"], d.levels.rows.map((r) => [r.level, compact(r.creators), String(r.medianVideos), r.activeThisWeek]), { maxRows: 5, where: "levels.rows", dense: true }),
          ) +
          (d.funnel ? heading(capText("funnel.title", d.funnel.title, 60)) + stepFunnel(d.funnel.steps) + `<p class="legend">${esc(capText("funnel.note", d.funnel.note, 160))}</p>` : "") +
          `<p class="legend">${esc(capText("levels.note", d.levels.note, 160))}</p>`,
      });
    }
    if (d.tiers) {
      const t = d.tiers;
      push({
        eyebrow: "Creator pyramid",
        title: capText("tiers.title", t.title, 70),
        sub: capText("tiers.sub", t.sub, 90),
        body: columns("two", pyramid(t.bands, "tiers.bands"), simpleTable(t.head, t.rows, { maxRows: 8, where: "tiers.rows" })) + `<p class="legend">${esc(capText("tiers.legend", t.legend, 220))}</p>`,
        source: t.source,
      });
    }
    // one retention slide: the 8-week trend and this week's groups, then whether new cohorts stick
    push({
      eyebrow: "Retention",
      title: capText("retention.label", d.retention.label, 80),
      sub: "Active creators and GMV, last 8 weeks",
      body:
        columns(
          "wide-left",
          trend(d.retention.weeks.map((w) => ({ label: w.week, bar: w.active, line: w.gmv })), { barLabel: "Active creators", lineLabel: "Affiliate GMV", fmtLine: (n) => "$" + compact(n) }),
          simpleTable(["Week over week", "Creators"], d.retention.window.map((w) => [w.label, w.value]), { maxRows: 6, where: "retention.window", dense: true }),
        ) +
        heading("Monthly cohorts: share posting and earning again in months 1 and 2") +
        simpleTable(["Cohort", "Creators", "Posted again (m1 / m2)", "Earned again (m1 / m2)"], d.cohorts.slice(-3).map((c) => [c.cohort, compact(c.size), c.posted, c.earned]), { maxRows: 3, where: "cohorts", dense: true }) +
        // the cohort read and the sample bottleneck share one legend line: two paragraphs cost a gap the slide does not have
        (d.retention.cohortRead || d.bottleneck
          ? `<p class="legend">${[d.retention.cohortRead ? esc(capText("retention.cohortRead", d.retention.cohortRead, 160)) : "", d.bottleneck ? esc(capText("bottleneck", d.bottleneck, 200)) : ""].filter(Boolean).join(" ")}</p>`
          : ""),
    });
    if (d.ads) {
      push({
        eyebrow: "Paid",
        title: capText("adsTitle", d.adsTitle ?? "GMV Max", 70),
        sub: `${d.period}. Spend, revenue and ROAS are shop totals; the table lists campaigns only`,
        body: kpiGrid(d.ads.kpis.slice(0, 4), "ads.kpis") + simpleTable(["Campaign", "Spend", "Revenue", "ROI", "Orders"], d.ads.campaigns.map((c) => [c.name, money(c.spend), money(c.revenue), c.roi.toFixed(1) + "x", compact(c.orders)]), { maxRows: 8, where: "ads.campaigns" }),
      });
    }
    const cards =
      d.creatives.length && d.creatives.every((c) => c.cover && c.url)
        ? videoGrid(d.creatives.slice(0, d.creativesByRoi ? 3 : 6).map((c) => ({ handle: c.handle, url: c.url!, cover: c.cover, stats: c.figs.split(" · ").slice(0, 3).map((x) => { const [v, ...rest] = x.split(" "); return { value: v!, label: rest.join(" ") }; }), caption: capText("creatives.hook", c.hook, d.creativesByRoi ? 70 : 110) })), "creatives", { size: "sm", max: d.creativesByRoi ? 3 : 6 })
        : creativeCards(d.creatives.slice(0, d.creativesByRoi ? 3 : 6));
    push({
      eyebrow: "Creatives",
      title: capText("creativesTitle", d.creativesTitle, 70),
      sub: capText("creativesSub", d.creativesSub, 90),
      body:
        (d.creativesByRoi
          ? columns("wide-left", cards, heading(capText("creativesByRoi.title", d.creativesByRoi.title, 40)) + simpleTable(["Creator", "ROI", "Spend", "Orders"], d.creativesByRoi.rows, { maxRows: 5, where: "creativesByRoi", dense: true }) + `<p class="legend">${esc(capText("creativesByRoi.note", d.creativesByRoi.note, 120))}</p>`)
          : cards) + (d.hookClusters.length && !d.creativesByRoi ? bulletList(d.hookClusters, "hookClusters", 3, 150) : ""),
    });
    if (!d.category) {
      push({
        eyebrow: "Momentum",
        title: "New this week and trending",
        body: columns("two", heading("Top videos posted this week") + simpleTable(["Creator", "GMV to date"], d.newIn.map((n) => [n.handle, money(n.gmv)]), { maxRows: 6, where: "newIn" }), heading("Trending in the category") + (d.trendingVideos?.items.length ? bulletList(d.trending.slice(0, 3), "trending", 3, 160) + videoGrid(d.trendingVideos.items, "trendingVideos", { size: "sm", max: 2 }) : bulletList(d.trending, "trending", 5, 160))),
      });
    }
    if (d.workingAds) push({ eyebrow: "What is working", title: "Ads: the winning pattern", sub: "Last 30 days", body: workingBody(d.workingAds, "workingAds") });
    if (d.workingAffiliates) push({ eyebrow: "What is working", title: "Affiliates: the winning pattern", sub: "Last 30 days", body: workingBody(d.workingAffiliates, "workingAffiliates") });
    if (d.actions?.items.length) push({ eyebrow: "Next steps", title: capText("actions.title", d.actions.title, 70), body: actionRows(d.actions.items) });
    else push({ eyebrow: "Takeaways", title: "What to do next week", body: bulletList(d.takeaways, "takeaways", 5, 200) });
    return out;
  },
};
/** Every list at its cap and every passage near its length cap: the worst weekly report the slides must still hold. */
const nth = <A>(n: number, f: (i: number) => A): A[] => Array.from({ length: n }, (_, i) => f(i));
const near = (n: number): string => ("A passage that uses most of the room it is given on its slide, " as string).repeat(4).slice(0, n - 1).trimEnd() + ".";
const ex = deck.example;
/** A 1x1 placeholder so the stress render measures the two-frame spotlight (no real imagery in the kit). */
const PX = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
deck.stress = {
  ...ex,
  kpis: nth(8, (i) => ({ label: `Metric number ${i + 1}`, value: "$1,234K", delta: i % 2 ? -3.5 : 4.2, note: "a note near its cap of chars" })),
  read: near(160),
  topCreators: nth(10, (i) => ({ handle: `@creator_with_a_long_handle_${i + 1}`, gmv: 20000 - i * 1500, videos: 3 + i })),
  cohorts: nth(8, (i) => ({ cohort: `Month ${i + 1}`, size: 900 + i, posted: "61% / 44%", earned: "38% / 27%" })),
  bottleneck: near(160),
  coverPhoto: { image: PX, mark: "E" },
  retention: { ...ex.retention, label: near(80), cohortRead: near(160) },
  ads: { kpis: ex.ads!.kpis, campaigns: nth(8, (i) => ({ name: `Campaign name that runs fairly long ${i + 1}`, spend: 9000 - i * 500, revenue: 30000 - i * 1000, roi: 3.1, orders: 600 - i * 10 })) },
  creatives: nth(6, (i) => ({ handle: `@creator_handle_${i + 1}`, figs: "$4,120 spend · 3.9x ROI · 210 orders and more", hook: near(120), url: "https://www.tiktok.com/@creator/video/1" })),
  newIn: nth(6, (i) => ({ handle: `@new_creator_${i + 1}`, gmv: 5200 - i * 300 })),
  trending: nth(5, () => near(160)),
  workingAds: { coverage: near(140), lead: near(220), traits: nth(3, (i) => ({ label: `Trait label ${i + 1}`, value: "A value near forty chars wide ok" })), hooks: nth(2, () => near(120)), points: nth(2, () => near(120)), trend: { title: near(50), note: near(60), unit: "count", dates: nth(35, (i) => new Date(Date.UTC(2026, 7, 24 + i)).toISOString().slice(0, 10)), highlightFrom: 28, series: nth(3, (k) => ({ label: `Series label near forty chars wide ${k}`, values: nth(35, (i) => (i === 10 ? null : 1_234 + i * 90 * (k + 1))) })) } },
  workingAffiliates: { coverage: near(140), lead: near(260), traits: nth(6, (i) => ({ label: `Trait label ${i + 1}`, value: "A value near forty chars wide ok" })), hooks: nth(3, () => near(150)), points: nth(3, () => near(150)) },
  takeaways: nth(5, () => near(200)),
  spotlights: { items: nth(2, (i) => ({ tag: "#1 video this week, a tag", title: near(90), video: { handle: `@a_long_creator_handle_${i}`, url: "https://www.tiktok.com/@c/video/1", cover: PX, cover2: PX, stats: [{ value: "$12,345", label: "GMV to date, near cap" }, { value: "1.2M", label: "Views" }] }, overview: near(330), why: nth(2, () => ({ title: "A why-card title near forty chars", body: near(170) })) })) },
  creatorCards: { sub: near(90), items: nth(3, (i) => ({ handle: `@a_long_creator_handle_${i}`, url: "https://www.tiktok.com/@c/video/1", stats: [{ value: "$12,345", label: "GMV to date" }, { value: "17", label: "videos, 6 earning" }], analysis: { hook: near(100), overview: near(150), points: [near(70), near(70)], tags: [near(22), near(22), near(22)] } })) },
  products: { sub: near(90), takeaway: near(200), items: nth(3, (i) => ({ title: "A product name that runs to the cap of 48", handle: `@a_long_creator_handle_${i}`, url: "https://www.tiktok.com/@c/video/1", stats: [{ value: "$12,345", label: "GMV, +123% vs prior" }, { value: "100%", label: "from affiliates" }], caption: near(110) })) },
  levels: { note: near(160), rows: ex.levels!.rows },
  daily: { ...ex.daily!, title: near(70), sub: near(90), dates: Array.from({ length: 35 }, (_, i) => new Date(Date.UTC(2026, 7, 24 + i)).toISOString().slice(0, 10)), highlightFrom: 28, series: nth(3, (k) => ({ label: `Series label near forty chars wide ${k}`, values: nth(35, (i) => (i === 10 ? null : 1_234_000 + i * 9000 * (k + 1))) })), minis: nth(4, (k) => ({ label: `Mini label near thirty c ${k}`, value: "$1,234.5K", note: "a note near its cap of forty char", values: nth(35, (i) => 100 + ((i * 37 * (k + 1)) % 60)) })) },
  productBoard: { title: near(70), sub: near(90), takeaway: near(140), columns: ["Column one", "Column two", "Column three", "Column four"], sparkLabel: "Daily GMV, 28 days", rows: nth(5, (i) => ({ name: near(48), sub: "A sub line near 28 chars ok", image: PX, cells: nth(4, () => ({ value: "$1,234.5K", delta: -123.4, note: "a note, 16 char" })), spark: { values: nth(35, (j) => 1000 + ((j * 131 * (i + 1)) % 700)), highlightFrom: 28 }, video: { handle: "@a_long_creator_handle", url: "https://www.tiktok.com/@c/video/1", cover: PX } })) },
  trendingVideos: { items: nth(2, (i) => ({ handle: `@competitor_${i}`, title: "Competitor brand name", url: "https://www.tiktok.com/@c/video/1", stats: [{ value: "1.2M", label: "views" }] })) },
  glance: { figure: "$1,234.5K", figureLabel: near(60), read: near(420), actions: nth(4, () => ({ tag: "Double down 12", title: near(48), body: near(150) })) },
  sources: { shop: "TikTok Shop data, pulled Nov 8" },
  category: {
    divider: { kicker: near(30), title: near(40), lead: near(200), source: near(80) },
    table: { title: near(56), sub: near(90), head: nth(6, (i) => `Column head ${i}`), rows: nth(7, (i) => ({ cells: ["A brand name near 30 chars ok", "$1,234.5K", "$12,345K", "12,345", "$1,234", "19.5K"], own: i === 1, muted: i === 7 })), legend: near(140), actions: nth(2, () => ({ tag: "Watch", title: near(48), body: near(150) })), source: near(80) },
    videos: { title: near(70), sub: near(90), items: nth(3, (i) => ({ title: "Competitor brand name", handle: `@a_long_competitor_handle_${i}`, url: "https://www.tiktok.com/@c/video/1", cover: PX, stats: [{ value: "$12,345", label: "GMV this week" }, { value: "562.6K", label: "views" }], caption: near(110) })), source: near(80) },
  },
  tiers: { title: near(70), sub: near(90), bands: nth(5, (i) => ({ label: `L${7 - i}`, value: "12,345 creators" })), head: ["Level", "Creators", "Posted", "GMV", "Samples"], rows: nth(6, () => ["L3+ total", "12,345", "1,234", "$12,345", "1,234"]), legend: near(220), source: near(80) },
  funnel: { title: near(60), steps: nth(3, () => ({ label: "Shipped this week", value: "12,345", note: "26.4% of the step before" })), note: near(160) },
  adsTitle: near(70),
  hookClusters: [near(140), near(140)],
  creativesByRoi: { title: near(40), rows: nth(5, () => ["@a_creator_handle_long", "12.3x", "$1,234", "123"]), note: near(120) },
  actions: { title: near(70), items: nth(5, () => ({ action: near(90), detail: near(110), owner: "Paid media team lead", due: "Nov 17 (prop.)" })) },
};
export default deck;
