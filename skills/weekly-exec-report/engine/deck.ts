#!/usr/bin/env bun
/**
 * /weekly-exec-report deck renderer: the same facts the Slack thread is built
 * from, as a slide deck and PDF. Never posts anything.
 *
 *   bun skills/weekly-exec-report/engine/deck.ts --client <slug> | --config <path>  [--end YYYY-MM-DD | --dir <folder>] [--pdf] [--final]
 *
 * Reads facts.json, trending.json, insights.json from data/weekly-exec-report/<end>/
 * (or from --dir, which is also where the outputs go: the cloud routine uses /tmp/<client>).
 * Writes deck.html, deck.pdf (with --pdf) and headline.txt (the Slack root message).
 *
 * Agent-written text (insights.json) fills the lead sentences and takeaways. Until it
 * exists the deck carries a visible [[AGENT: ...]] slot and --final refuses to finish.
 * Numbers are never invented here: every figure comes from facts.json.
 */
import { videoIdOf } from "./lib/media/tiktok.ts";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { configPathFromArgs, loadReportConfig, type ReportConfig } from "./config.ts";
import { renderDeck } from "./lib/report-kit/kit/deck.ts";
import { printPdf } from "./lib/report-kit/kit/pdf.ts";
import { assertDeckFits } from "./lib/report-kit/kit/render-probe.ts";
import deck, { type WeeklyExecData, type WorkingTrend } from "./lib/report-kit/decks/weekly-exec-deck.ts";
import { dayLabel } from "./lib/report-kit/kit/deck/slides.ts";
import { productImageUri } from "./lib/media/product-images.ts";
import { cohortCell, cohortRead, retentionTitle, int, md, monthName, pct, retentionRead, shownCohorts, shortName, signed, span, usd, winningTraits, type Insights, type Trending } from "./format.ts";
import type { Facts, VideoRef } from "./weekly-exec-report.ts";
import { analysisFromRow } from "./weekly-exec-report.ts";
import type { PatternBlock } from "./lib/cruva/patterns.ts";
import type { TiersFile } from "./tiers.ts";
import { checkNumbers, checksMarkdown } from "./check-numbers.ts";

/** competitor-brands.json, written by the agent from the marketplace brand search (SKILL.md step 3b). Estimates, not shop-reported. */
export interface CompetitorBrands {
  windows: { week: { from: string; to: string }; l30: { from: string; to: string } };
  brands: Array<{ name: string; brand_id: string; own?: boolean; week: { gmv: number; videos: number }; l30: { gmv: number; videos: number }; creators: number }>;
  missing?: Array<{ name: string; note: string }>;
}

const ROOT = resolve(import.meta.dir, "../../..");

/** Cruva-sourced display text is clipped to the slide cap with an ellipsis. Agent text is never clipped: a cap breach is an error. */
/** Shorten to n characters at a word boundary (never mid-word), with "..." when anything was cut. */
const clip = (s: string, n: number) => {
  if (s.length <= n) return s;
  const cut = s.slice(0, n - 3);
  const sp = cut.lastIndexOf(" ");
  return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.\-"'“”]+$/, "") + "...";
};
const at = (h: string) => (!h ? "Handle unavailable" : h.startsWith("@") ? h : `@${h}`);
const sentences = (t: string | string[] | undefined): string[] =>
  t == null ? [] : (Array.isArray(t) ? t : t.split(/(?<=[.!?])\s+/)).map((x) => x.trim()).filter(Boolean);

/** Compact money for a KPI tile: $412K, $1.2M, $118. */
export function moneyShort(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e6) return "$" + (n / 1e6).toFixed(2).replace(/\.?0+$/, "") + "M";
  if (a >= 1e3) return "$" + (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
  return "$" + Math.round(n);
}
export function countShort(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
  if (a >= 1e4) return Math.round(n / 1e3) + "K";
  return Math.round(n).toLocaleString("en-US");
}
const chg = (a: number, b: number) => (b ? ((a - b) / b) * 100 : null);

export interface DeckInputs {
  config: ReportConfig;
  facts: Facts;
  trending: Trending | null;
  insights: Insights | null;
  /** Inline frame (data URI) for a video id: 0 = opening frame, 1 = mid-video frame. Undefined when none was cut. */
  coverOf?: (id: string | undefined, which?: 0 | 1) => string | undefined;
  /** Cruva's analysis per video id, from video-analysis.json (the routine's MCP search_videos pull). Wins over the engine's copy. */
  analysisOf?: (id: string) => { hook?: string; overview?: string; points?: string[]; tags?: string[] } | null;
  /** Inline product photo (data URI) for a product id. Undefined when none is saved. */
  productImageOf?: (id: string) => string | undefined;
  /** Peer rows for the category slides; null = no category section. */
  competitors?: CompetitorBrands | null;
  /** L3+ creator pyramid and this week's sample funnel (tiers.ts); null = no pyramid slide. */
  tiers?: TiersFile | null;
  /** The day the peer rows were pulled, e.g. "Nov 12". */
  competitorsPulled?: string;
  /** The day the shop data was pulled, e.g. "Nov 10", for the slide footers. */
  pulled?: string;
}

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const weekday = (d: string) => WEEKDAY[new Date(d + "T00:00:00Z").getUTCDay()]!;

/** Map the engine's model onto the kit's weekly-exec-deck shape. `slots` collects open agent placeholders. */
export function toDeckData(inp: DeckInputs, slots: string[] = []): WeeklyExecData {
  const { facts: f, trending, insights: ins, config: rc } = inp;
  const coverOf = inp.coverOf ?? (() => undefined);
  const s = f.statsW, p = f.statsP;
  const slot = (what: string) => {
    const t = `[[AGENT: ${what}]]`;
    slots.push(t);
    return t;
  };

  const aov = (x: typeof s) => (x.total_units_sold.total_count ? x.total_gmv.total_count / x.total_units_sold.total_count : null);
  const aovW = aov(s), aovP = aov(p);
  const aovNote = aovW != null ? `all channels, AOV ${usd2(aovW)}${aovP != null ? ` (prior ${usd2(aovP)})` : ""}` : "all channels";
  const gpvW = s.affiliate_videos_posted.total_count ? s.affiliate_gmv.total_count / s.affiliate_videos_posted.total_count : 0;
  const gpvP = p.affiliate_videos_posted.total_count ? p.affiliate_gmv.total_count / p.affiliate_videos_posted.total_count : 0;
  const stat = (label: string, k: keyof Facts["statsW"], fmt: (n: number) => string, note?: string) => ({ label, value: fmt(s[k].total_count), delta: s[k].percent_change, note });

  const kpis: WeeklyExecData["kpis"] = [
    stat("Shop GMV", "total_gmv", moneyShort, aovNote),
    stat("Affiliate GMV", "affiliate_gmv", moneyShort),
    stat("Units sold", "total_units_sold", countShort),
    stat("Video views", "video_views", countShort),
    { label: "GMV per video", value: "$" + gpvW.toFixed(gpvW < 100 ? 2 : 0), delta: chg(gpvW, gpvP), note: `affiliate GMV ÷ ${int(s.affiliate_videos_posted.total_count)} videos posted` },
    stat("Active creators", "distinct_creators", countShort, "posted this week"),
    stat("First-time posters", "first_time_posters", countShort),
    stat("Samples shipped", "samples_shipped", countShort),
  ];

  const aff = s.affiliate_gmv.percent_change;
  const verdict = `Affiliate GMV ${moneyShort(s.affiliate_gmv.total_count)}, ${signed(aff)} on the prior week, from ${int(s.distinct_creators.total_count)} active creators (${signed(s.distinct_creators.percent_change)}).`;

  const rw = f.retentionW;
  // the cohort table shows the last 3 cohorts; the read and the title use exactly those rows
  const cohortRows = shownCohorts(f).slice(-3);

  const d = f.ads.detail;
  const roas = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "n/a" : `${x.toFixed(1)}x`);
  const ads: WeeklyExecData["ads"] = d
    ? {
        // a stalled feed (adsStale) shows the figures with no week-over-week change: the week is incomplete
        kpis: f.daily?.adsStale
          ? [
              { label: "Ad spend", value: moneyShort(d.totalsW.ad_spend), delta: null, note: `none reported after ${dayLabel(f.daily.adsStale.lastSpendDay)}` },
              { label: "Ad revenue", value: moneyShort(d.totalsW.ad_revenue), delta: null, note: `through ${dayLabel(f.daily.adsStale.lastSpendDay)}` },
              { label: "ROAS", value: roas(d.totalsW.ad_roi), delta: null, note: `${f.daily.adsStale.enabled} campaigns enabled` },
              { label: "Orders, listed campaigns", value: countShort(d.listedOrdersW), delta: null, note: `through ${dayLabel(f.daily.adsStale.lastSpendDay)}` },
            ]
          : [
              { label: "Ad spend", value: moneyShort(d.totalsW.ad_spend), delta: null, note: `prior ${moneyShort(d.totalsW.prev.ad_spend)}` },
              { label: "Ad revenue", value: moneyShort(d.totalsW.ad_revenue), delta: chg(d.totalsW.ad_revenue, d.totalsW.prev.ad_revenue) },
              { label: "ROAS", value: roas(d.totalsW.ad_roi), delta: chg(d.totalsW.ad_roi, d.totalsW.prev.ad_roi) },
              { label: "Orders, listed campaigns", value: countShort(d.listedOrdersW), delta: chg(d.listedOrdersW, d.listedOrdersP) },
            ],
        campaigns: d.lines.slice(0, 8).map((c) => ({ name: clip(friendlyCampaign(c.name, rc.campaign_names), 40), spend: c.spend, revenue: c.revenue, roi: c.roi, orders: c.orders })),
      }
    : null;

  const fromAds = d?.topBySpend ? [...d.topBySpend, ...(d.topByRoi ?? [])] : null;
  // both paths are the last 30 days (the creatives export window), never "this week"
  const picks = f.creativePicks;
  const adsPicked = picks ? picks[0]?.kind === "ads" : !!fromAds;
  const creativesTitle = adsPicked ? "Top ad creatives, last 30 days" : "Top creatives by GMV, last 30 days";
  const creativesSub = adsPicked ? "Left: top by ad spend, available videos only. Right: by ROI" : "Videos posted in the last 30 days, ranked by GMV to date, available videos only";
  const num = (v: unknown) => (typeof v === "number" ? v : null);
  const creatives: WeeklyExecData["creatives"] = picks
    ? picks.map(({ kind, video: v, meta }) => ({
        handle: clip(at(v.handle), 28),
        figs: clip(kind === "ads" ? `${moneyShort(num(meta.spend) ?? 0)} spend · ${roas(num(meta.roi))} ROI · ${int(num(meta.orders) ?? 0)} orders` : `${moneyShort(v.gmv)} GMV · ${countShort(v.views)} views`, 70),
        hook: clip(v.hook ?? v.product, 110),
        url: v.url,
        ...(coverOf(v.id) ? { cover: coverOf(v.id) } : {}),
      }))
    : fromAds
    ? fromAds.slice(0, 6).map((c) => ({ handle: clip(at(c.handle), 28), figs: clip(`${moneyShort(c.spend)} spend · ${roas(c.roi)} ROI · ${int(c.orders)} orders`, 70), hook: clip(c.hook ?? c.product, 110), url: c.url || null, ...(coverOf(c.id) ? { cover: coverOf(c.id) } : {}) }))
    : [...f.topCreativesL30, ...f.topEfficientL30].slice(0, 6).map((c) => ({ handle: clip(at(c.handle), 28), figs: clip(`${moneyShort(c.gmv)} GMV · ${countShort(c.views)} views`, 70), hook: clip(c.hook ?? c.product, 110), url: c.url || null, ...(coverOf(c.id) ? { cover: coverOf(c.id) } : {}) }));

  const trendingLines: string[] = [];
  if (trending) {
    for (const x of trending.products.filter((y) => !y.isOwn).slice(0, 3)) trendingLines.push(clip(`${x.brand}: ${shortName(x.name)}, ${usd(x.gmv)}`, 160));
    for (const v of (trending.competitorVideos ?? []).slice(0, 2)) trendingLines.push(clip(`${v.brand} ${at(v.handle)}${v.views != null ? `, ${int(v.views)} views` : ""}${v.hook ? `. Hook: ${v.hook}` : ""}`, 160));
  } else trendingLines.push(slot("trending.json missing: run SKILL.md Step 3"));
  // an explicit "unavailable" note (written by the routine when the marketplace pull fails) is shown as is; it is a known gap, not an open slot
  const unavailable = trending?.note?.startsWith("Trending: marketplace data unavailable") ? trending.note : null;
  if (!trendingLines.length) trendingLines.push(unavailable ? clip(unavailable, 160) : "No marketplace results returned this run.");

  const claims = (rc.claims_review ?? []).map((x) => x.toLowerCase());
  const needsReview = (t: string) => claims.some((c) => t.toLowerCase().includes(c));
  const working = (b: PatternBlock | null, lead: string | undefined, kind: string, trend?: WorkingTrend): WeeklyExecData["workingAds"] => {
    if (!b || !b.enough) return null;
    // with a daily chart the slide holds 3 traits, 2 hooks and 2 selling points (kit caps)
    const nT = trend ? 3 : 6, nB = trend ? 2 : 3, cB = trend ? 120 : 150;
    const traits = winningTraits(b).map((t) => ({
      label: clip(t.label, 40),
      value: t.kind === "attr" ? clip(`${t.value} (${pct(t.win! * 100)} of top)`, 40) : t.kind === "flag" ? `${pct(t.win! * 100)} of top performers` : `${t.sec}s at the median`,
    }));
    return {
      coverage: `Top half of ${b.analysed} analysed ${kind} (of ${b.total} ${kind === "ad creatives" ? "with $100+ ad spend" : "with sales"})${b.analysed < 30 ? `; n = ${b.analysed}, a small sample` : ""}. Last 30 days.`,
      lead: lead ?? slot(`${kind}: one or two sentences on what is working and what to brief next`),
      traits: traits.length ? traits.slice(0, nT) : [{ label: "Style", value: "No single trait stands out" }],
      // shorten the quote, never the credit: the handle and score always print whole
      hooks: b.hooks.slice(0, nB).map((h) => { const tail = ` ${at(h.handle)}, ${h.score}/10${needsReview(h.hook) ? ", claims review" : ""}`; return `"${clip(h.hook, cB - tail.length - 2)}"${tail}`; }),
      points: b.points.slice(0, nB).map((x) => { const tail = ` (${at(x.handle)}, ${x.score}/10${needsReview(x.point) ? ", claims review" : ""})`; return `${clip(x.point, cB - tail.length)}${tail}`; }),
      ...(trend ? { trend } : {}),
    };
  };

  // ─── video-led sections (absent in facts written before 2026-11-09) ─── //
  // Cruva's own read of the video: the MCP pull when there is one, else what the engine pulled over REST. Verbatim, clipped to the kit's caps.
  const analysisFor = (v: VideoRef) => {
    const m = inp.analysisOf?.(v.id) ?? null;
    const hook = m?.hook ?? v.hook ?? undefined, overview = m?.overview ?? v.overview ?? undefined;
    const points = (m?.points?.length ? m.points : v.points).slice(0, 2), tags = (m?.tags?.length ? m.tags : v.tags ?? []).slice(0, 3);
    return hook || overview || points.length || tags.length
      ? { ...(hook ? { hook: clip(hook, 100) } : {}), ...(overview ? { overview: clip(overview, 150) } : {}), ...(points.length ? { points: points.map((x) => clip(x, 70)) } : {}), ...(tags.length ? { tags: tags.map((x) => clip(x, 22)) } : {}) }
      : undefined;
  };
  const card = (v: VideoRef, stats: { value: string; label: string }[], extra: { title?: string; caption?: string; second?: boolean; analysis?: boolean } = {}) => ({
    ...(extra.analysis ? { analysis: analysisFor(v) ?? {} } : {}),
    ...(extra.title ? { title: clip(extra.title, 48) } : {}),
    handle: clip(at(v.handle), 30),
    url: v.url,
    ...(coverOf(v.id) ? { cover: coverOf(v.id) } : {}),
    ...(extra.second && coverOf(v.id, 1) ? { cover2: coverOf(v.id, 1) } : {}),
    stats,
    ...(extra.caption ? { caption: clip(extra.caption, 110) } : {}),
  });
  const spotlights = (f.spotlights ?? []).slice(0, 2).map((v, i) => {
    const why = ins?.spotlights?.[i]?.why;
    const brief = ins?.spotlights?.[i]?.brief;
    return {
      ...(brief ? { brief } : {}),
      ...(/30 days/i.test(v.tag) ? { window: "Last 30 days" } : {}),
      tag: v.tag,
      title: clip(v.hook ? `"${v.hook}"` : shortName(v.product), 90),
      video: card(v, [{ value: moneyShort(v.gmv), label: "GMV to date" }, { value: countShort(v.views), label: "Views" }], { second: true }),
      overview: clip(v.overview ?? `No content overview from Cruva for this video. Product: ${shortName(v.product)}.`, 330),
      why: why?.length === 2 ? why : [{ title: "Why it works", body: slot(`spotlights[${i}].why[0]`) }, { title: "Why it works", body: slot(`spotlights[${i}].why[1]`) }],
    };
  });
  const creatorCards = (f.creatorCards ?? []).filter((c) => c.best).map((c) =>
    card(c.best!, [{ value: moneyShort(c.gmv), label: "GMV to date" }, { value: String(c.videos), label: `videos, ${c.earning} earning` }], { analysis: true }),
  );
  const products = (f.productsW ?? []).filter((x) => x.best).map((x) =>
    card(x.best!, [
      { value: moneyShort(x.gmv), label: x.gmvP ? `GMV, ${signed(((x.gmv - x.gmvP) / x.gmvP) * 100)} vs prior` : "GMV this week" },
      ...(x.affiliateShare != null ? [{ value: pct(x.affiliateShare), label: "from affiliates" }] : []),
    ], { title: x.name, analysis: true }),
  );
  const levels = f.levels?.length
    ? { note: "Creators who posted in the last 30 days, ranked by GMV from those posts.", rows: f.levels.map((r) => ({ level: r.level, creators: r.creators, gmvShare: r.gmvShare, gmv: r.gmv, medianVideos: r.medianVideos, activeThisWeek: pct(r.postedInW) })) }
    : null;
  // competitor videos: only the ones the download tool confirmed, and only with a frame (a blank card adds nothing here)
  const compVideos = (f.competitorPicks ?? []).filter((x) => coverOf(x.video.id)).slice(0, 2);
  const trendingVideos = compVideos.length
    ? { items: compVideos.map(({ video: v, meta }) => ({ title: clip(String(meta.brand ?? "Competitor"), 48), handle: clip(at(v.handle), 30), url: v.url, cover: coverOf(v.id), stats: num(meta.views) != null ? [{ value: countShort(num(meta.views)!), label: "views" }] : [] })) }
    : null;

  // ─── daily trend and product board (absent in facts written before 2026-11-10) ─── //
  const dl = f.daily;
  const stale = dl?.adsStale ?? null;
  let daily: WeeklyExecData["daily"] = null;
  if (dl && dl.highlightFrom >= 0 && dl.series.total_gmv && dl.series.affiliate_gmv) {
    const tg = dl.series.total_gmv;
    let best = -1;
    for (let i = dl.highlightFrom; i < tg.length; i++) if (tg[i] != null && (best < 0 || tg[i]! > tg[best]!)) best = i;
    daily = {
      title: best >= 0 ? `${moneyShort(tg[best]!)} shop GMV on ${weekday(dl.dates[best]!)} ${dayLabel(dl.dates[best]!)}, the best day this week` : "Daily shop GMV, last 28 days",
      sub: `Daily, ${dayLabel(dl.dates[0]!)} to ${dayLabel(dl.dates.at(-1)!)}. Shaded = this week`,
      dates: dl.dates,
      highlightFrom: dl.highlightFrom,
      series: [
        { label: "Shop GMV", values: tg },
        { label: "Affiliate GMV", values: dl.series.affiliate_gmv },
      ],
      // creator activity is charted on the affiliates slide and ad spend on the ads slide, so these are shop-wide
      minis: [
        ...(dl.series.total_units_sold ? [{ label: "Units sold", value: countShort(s.total_units_sold.total_count), note: "this week", values: dl.series.total_units_sold }] : []),
        ...(dl.series.video_views ? [{ label: "Video views", value: countShort(s.video_views.total_count), note: "this week", values: dl.series.video_views }] : []),
        ...(dl.series.samples_shipped ? [{ label: "Samples shipped", value: countShort(s.samples_shipped.total_count), note: "this week", values: dl.series.samples_shipped }] : []),
      ],
    };
  }
  const imageOf = inp.productImageOf ?? (() => undefined);
  const bestOf = new Map((f.productsW ?? []).filter((x) => x.best).map((x) => [x.id, x.best!]));
  const board = (f.productBoard ?? []).map((x) => {
    const v = bestOf.get(x.id);
    const img = imageOf(x.id);
    return {
      name: clip(x.name.replace(new RegExp(`^${rc.brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+`, "i"), ""), 48),
      ...(x.price != null ? { sub: x.units ? `List ${usd(x.price)} · avg sold ${usd2(x.gmv / x.units)}` : `List ${usd(x.price)}` } : {}),
      ...(img ? { image: img } : {}),
      cells: [
        { value: moneyShort(x.gmv), delta: x.gmvP != null ? chg(x.gmv, x.gmvP) : null },
        { value: countShort(x.units), delta: x.unitsP != null ? chg(x.units, x.unitsP) : null },
        { value: x.affiliateShare != null ? pct(x.affiliateShare) : "n/a" },
        x.adRoi != null ? { value: `${x.adRoi.toFixed(1)}x`, note: `${moneyShort(x.adSpend ?? 0)} spend` } : { value: "None", note: "no GMV Max spend" },
      ],
      ...(f.daily && x.daily.length === f.daily.dates.length ? { spark: { values: x.daily, highlightFrom: f.daily.highlightFrom } } : {}),
      ...(v ? { video: { url: v.url, handle: clip(at(v.handle), 30), ...(coverOf(v.id) ? { cover: coverOf(v.id) } : {}) } } : {}),
    };
  });
  const boardSum = (f.productBoard ?? []).reduce((a, x) => a + x.gmv, 0);
  const productBoard: WeeklyExecData["productBoard"] = board.length
    ? {
        title: `Top ${board.length} products, ${moneyShort(boardSum)} GMV this week`,
        sub: stale ? `This week vs last. Ad ROI: that product's GMV Max sales, to ${dayLabel(stale.lastSpendDay)}. Line = daily GMV` : "This week vs last. Ad ROI counts only that product's GMV Max sales. Line = daily GMV",
        takeaway: ins?.productTakeaway ?? slot("productTakeaway"),
        columns: ["GMV", "Units", "From affiliates", "Ad ROI, product"],
        sparkLabel: "Daily GMV, 28 days",
        rows: board,
      }
    : null;

  // ─── daily lines on the What is working slides ─── //
  const cut = (vals: Array<number | null> | undefined) => {
    // after a stalled feed the zeros are not real days: leave them out of the line
    if (!vals) return undefined;
    if (!stale || !dl) return vals;
    const last = dl.dates.indexOf(stale.lastSpendDay);
    return vals.map((v, i) => (i > last ? null : v));
  };
  const adsTrend: WorkingTrend | undefined =
    dl && dl.highlightFrom >= 0 && dl.series.ad_spend && dl.adRevenue && f.ads.detail
      ? {
          title: "Daily GMV Max spend and revenue",
          note: stale ? `no spend reported after ${dayLabel(stale.lastSpendDay)}` : `${dayLabel(dl.dates[0]!)} to ${dayLabel(dl.dates.at(-1)!)}`,
          unit: "usd",
          dates: dl.dates,
          highlightFrom: dl.highlightFrom,
          series: [
            { label: "Ad spend", values: cut(dl.series.ad_spend)! },
            { label: "Ad revenue", values: cut(dl.adRevenue)! },
          ],
        }
      : undefined;
  const affTrend: WorkingTrend | undefined =
    dl && dl.highlightFrom >= 0 && dl.series.videos_posted && dl.series.daily_active_affiliates && dl.series.first_time_posters
      ? {
          title: "Daily affiliate activity",
          note: "creators counted on each day they post",
          unit: "count",
          dates: dl.dates,
          highlightFrom: dl.highlightFrom,
          series: [
            { label: "Videos posted", values: dl.series.videos_posted },
            { label: "Creators posting", values: dl.series.daily_active_affiliates },
            { label: "First-time posters", values: dl.series.first_time_posters },
          ],
        }
      : undefined;

  // ─── e.l.f. round 2 (2026-11-12): glance, category, tiers, funnel, ROI ranking, actions ─── //
  const shopSource = inp.pulled ? `TikTok Shop data, pulled ${inp.pulled}` : "TikTok Shop data";
  const glance: WeeklyExecData["glance"] = ins?.glance ?? (inp.competitors || inp.tiers ? { figure: moneyShort(s.total_gmv.total_count), figureLabel: "Shop GMV this week", read: slot("glance.read"), actions: [] } : null);

  const comp = inp.competitors;
  let category: WeeklyExecData["category"] = null;
  if (comp?.brands.length) {
    // GMV per video posted (brand GMV ÷ videos posted in the window) is the conversion read e.l.f. asked to lead with;
    // GMV and video counts stay beside it for scale. Brands under 10 videos are listed muted and left out of the ranking.
    const gpv = (w: { gmv: number; videos: number }) => (w.videos ? w.gmv / w.videos : 0);
    const rows = [...comp.brands].sort((a, b) => gpv(b.week) - gpv(a.week));
    const ranked = rows.filter((r) => r.week.videos >= 10);
    const own = rows.find((r) => r.own);
    const gpvRank = own && ranked.includes(own) ? ranked.indexOf(own) + 1 : null;
    const gmvRank = own ? [...ranked].sort((a, b) => b.week.gmv - a.week.gmv).indexOf(own) + 1 : null;
    const lead = ranked[0];
    const usd = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
    const wk = `${dayLabel(comp.windows.week.from)} to ${dayLabel(comp.windows.week.to)}`;
    const missing = (comp.missing ?? []).map((m) => m.name);
    const pulledComp = inp.competitorsPulled;
    const compSource = `TikTok Shop marketplace estimates${pulledComp ? `, pulled ${pulledComp}` : ""}`;
    const compVids = (f.competitorPicks ?? []).filter((x) => coverOf(x.video.id)).slice(0, 3);
    category = {
      divider: {
        kicker: "Category context",
        title: "How body care moved this week",
        lead: ins?.category?.lead ?? slot("category.lead"),
        source: compSource,
      },
      table: {
        title:
          own && lead && gpvRank
            ? [`${rc.brand}: ${usd(gpv(own.week))} per video, ${gpvRank} of ${ranked.length}.${lead.own ? " Best in the set" : ` ${lead.name} leads, ${usd(gpv(lead.week))}`}`, `${rc.brand}: ${usd(gpv(own.week))} per video, ${gpvRank} of ${ranked.length}.${lead.own ? " Best in the set" : ` ${lead.name} leads`}`, `${rc.brand}: ${usd(gpv(own.week))} per video, ${gpvRank} of ${ranked.length}`].find((x) => x.length <= 56)!
            : "Body care peers this week, by GMV per video",
        sub: clip(`${wk}, estimates. GMV per video = GMV ÷ videos${gmvRank ? `. ${rc.brand} is ${gmvRank} of ${ranked.length} on GMV` : ""}`, 90),
        head: ["Brand", "GMV per video, week", "GMV per video, 30 days", "Videos, week", "GMV, week", "GMV, 30 days"],
        rows: rows.map((r) => ({ cells: [r.name, usd(gpv(r.week)), usd(gpv(r.l30)), int(r.week.videos), moneyShort(r.week.gmv), moneyShort(r.l30.gmv)], ...(r.own ? { own: true } : {}), ...(r.week.videos < 10 ? { muted: true } : {}) })),
        legend: `Marketplace estimates; shop-reported GMV ${moneyShort(s.total_gmv.total_count)}. Under 10 videos: not ranked.${missing.length ? ` ${missing.join(", ")}: no US sales in 180 days.` : ""}`,
        actions: ins?.category?.actions ?? [],
        source: compSource,
      },
      videos: compVids.length
        ? {
            title: `${compVids[0]!.meta.brand}'s top video made ${moneyShort(num(compVids[0]!.meta.gmv) ?? 0)} from ${countShort(num(compVids[0]!.meta.views) ?? 0)} views`,
            sub: `Top peer videos this week, GMV to date, beside ${rc.brand}'s top new videos`,
            items: compVids.map(({ video: v, meta }) => ({
              title: clip(`${meta.brand}: ${meta.product ?? ""}`, 48),
              handle: clip(at(v.handle), 30),
              url: v.url,
              cover: coverOf(v.id),
              stats: [{ value: moneyShort(num(meta.gmv) ?? 0), label: "GMV to date" }, ...(num(meta.views) != null ? [{ value: countShort(num(meta.views)!), label: "views" }] : [])],
              caption: ins?.category?.captions?.[v.id] ?? slot(`category.captions[${v.id}]`),
            })),
            source: compSource,
          }
        : null,
    };
  }

  const t = inp.tiers;
  const asOf = t ? dayLabel(t.funnel.asOf) : "";
  // the pyramid follows e.l.f.'s template slide (2026-11-11): creators, posted, affiliate GMV and samples, all in W
  const tierGmv = (r: { orderGmvW?: number; gmvW: number }) => r.orderGmvW ?? r.gmvW;
  const withOrders = t ? t.total.orderGmvW != null : false;
  const levelsAsOf = t ? dayLabel(t.levelsAsOf ?? t.funnel.asOf) : "";
  const moved = (r: { creators: number; creatorsPrev?: number }) => (r.creatorsPrev == null ? int(r.creators) : `${int(r.creators)} (${r.creators - r.creatorsPrev >= 0 ? "+" : ""}${int(r.creators - r.creatorsPrev)})`);
  const allGmv = t && withOrders ? t.total.orderGmvW + (t.belowL3.orderGmvW ?? 0) : 0;
  const tiers: WeeklyExecData["tiers"] = t
    ? withOrders
      ? {
          title: `L3+ creators drove ${moneyShort(t.total.orderGmvW)} of ${moneyShort(allGmv)} affiliate order GMV (${pct(allGmv ? (t.total.orderGmvW / allGmv) * 100 : null)})`,
          sub: `${span(t.window)} · levels as of ${levelsAsOf}. GMV = affiliate orders placed in the week`,
          bands: t.rows.map((r) => ({ label: r.level, value: `${int(r.creators)} creators` })),
          head: ["Level", "Creators", "Ever posted", `Posted ${span(t.window)}`, "Affiliate GMV", "Samples"],
          rows: [
            ...t.rows.map((r) => [r.level, moved(r), int(r.everPosted), int(r.postedW), moneyShort(tierGmv(r)), int(r.samplesW)]),
            [ "L3+ total", moved(t.total), int(t.total.everPosted), int(t.total.postedW), moneyShort(tierGmv(t.total)), int(t.total.samplesW)],
            ["Below L3", "", "", int(t.belowL3.postedW), moneyShort(t.belowL3.orderGmvW ?? 0), int(t.belowL3.samplesW)],
          ],
          legend: `Level = TikTok affiliate level, 30-day GMV, all shops (L3 from $25K). Creators = L3+ in the CRM. Order GMV nets out ${moneyShort(t.check?.ineligibleGmv ?? 0)} cancelled or refunded. The ${moneyShort(s.affiliate_gmv.total_count)} tile is the shop stat, a separate source.`,
          source: `Cruva: creator levels, affiliate orders and samples, pulled ${levelsAsOf}`,
        }
      : {
          title: `${int(t.total.postedW)} of ${int(t.total.creators)} L3+ creators posted this week, ${moneyShort(t.total.gmvW)} GMV`,
          sub: `${span(t.window)}. GMV to ${asOf} from videos posted in the week`,
          bands: t.rows.map((r) => ({ label: r.level, value: `${int(r.creators)} creators` })),
          head: ["Level", "Creators", "Posted", "GMV", "Samples shipped"],
          rows: [...t.rows, t.total].map((r) => [r.level, int(r.creators), int(r.postedW), moneyShort(r.gmvW), int(r.samplesW)]),
          legend: `Level = TikTok affiliate level by the creator's 30-day GMV across all shops (L3 from $25K). Creators = L3+ in the shop's Cruva CRM, prospects included. Below L3 this week: ${int(t.belowL3.postedW)} posted, ${int(t.belowL3.samplesW)} samples shipped.`,
          source: `Cruva creator levels, pulled ${asOf}`,
        }
    : null;
  const funnel: WeeklyExecData["funnel"] = t
    ? {
        title: `${int(t.funnel.shipped)} samples shipped this week, ${int(t.funnel.earning)} earning so far`,
        steps: [
          { label: "Shipped", value: int(t.funnel.shipped), note: span(t.window) },
          { label: "Posted", value: int(t.funnel.posted), note: t.funnel.shipped ? `${pct((t.funnel.posted / t.funnel.shipped) * 100)} of shipped` : undefined },
          { label: "Earning", value: int(t.funnel.earning), note: t.funnel.posted ? `${pct((t.funnel.earning / t.funnel.posted) * 100)} of posted` : undefined },
        ],
        note: `Status as of ${asOf}. Earning = the creator has a video with GMV posted since the sample shipped. Tracked forward each week.`,
      }
    : null;

  // creatives by return: the whole 30-day ad export re-ranked by ROI (engine roiRanking, spend floor $50 so one-order flukes do not lead)
  const rr = d?.roiRanked;
  const creativesByRoi: WeeklyExecData["creativesByRoi"] = adsPicked && rr?.rows.length
    ? { title: "Ranked by ROI", rows: rr.rows.map((c) => [clip(at(c.handle), 26), roas(c.roi), moneyShort(c.spend), int(c.orders)]), note: `All ad creatives with $50+ spend, last 30 days (${int(rr.qualify)} qualify).` }
    : null;

  const actions: WeeklyExecData["actions"] = ins?.actions?.length ? { title: `${ins.actions.length} actions for next week`, items: ins.actions } : null;

  // no .slice here: a passage over the slide cap must fail the build, not lose a conclusion quietly
  const hookClusters = sentences(ins?.hookClusters);
  const takeaways = sentences(ins?.takeaways);

  return {
    brand: rc.brand,
    period: span(f.W),
    compare: span(f.P),
    verdict,
    kpis,
    // the shop performance score has no tile of its own (the grid holds eight); it is stated under the tiles, with its gap when Cruva returns none
    read: f.sps == null ? "Shop performance score: unavailable this run." : `Shop performance score ${f.sps.toFixed(1)}/5${f.sps < 3.5 ? ", below the 3.5 floor at which TikTok restricts messaging creators" : ""}.`,
    topCreators: f.topCreatorsW.slice(0, 10).map((c) => ({ handle: clip(at(c.handle), 40), gmv: c.gmv, videos: c.videos })),
    retention: {
      label: retentionTitle(rw),
      ...(cohortRead(cohortRows) ? { cohortRead: cohortRead(cohortRows)! } : {}),
      weeks: f.weeks.map((w) => ({ week: w.week.from.slice(5).replace("-", "/"), active: w.active, fresh: w.new, gmv: w.affiliateGmv })),
      window: [
        { label: "Active", value: int(rw.active) },
        { label: "New", value: int(rw.new) },
        { label: "Returning", value: int(rw.returning) },
        { label: "Retained from last week", value: int(rw.retained) },
        { label: "Reactivated", value: int(rw.reactivated) },
        { label: "Churned", value: int(rw.churned) },
      ],
    },
    cohorts: cohortRows.map((c) => ({ cohort: monthName(c.cohort), size: c.size, posted: `${cohortCell(c, "posted", 1)} / ${cohortCell(c, "posted", 2)}`, earned: `${cohortCell(c, "earned", 1)} / ${cohortCell(c, "earned", 2)}` })),
    bottleneck: f.funnel.biggest_bottleneck ? clip(`The sample funnel loses the most creators at the "${f.funnel.biggest_bottleneck.label}" step: ${pct(f.funnel.biggest_bottleneck.conversion_pct)} of creators reaching it get through and ${int(f.funnel.biggest_bottleneck.dropped)} do not.`, 200) : undefined,
    ads,
    creativesTitle,
    creativesSub,
    // beside the ROI table the cards are narrower: the kit caps their captions at 70
    creatives: creativesByRoi ? creatives.map((c) => ({ ...c, hook: clip(c.hook, 70) })) : creatives,
    hookClusters: hookClusters.length ? hookClusters : [slot("hook clusters across the creatives shown")],
    newIn: f.newInW.filter((c) => !(f.media?.excluded ?? []).includes(c.id ?? videoIdOf(c.url) ?? "")).slice(0, 5).map((c) => ({ handle: clip(at(c.handle), 40), gmv: c.gmv })),
    trending: trendingLines.slice(0, 5),
    workingAds: working(f.working.ads, ins?.workingAds, "ad creatives", adsTrend),
    workingAffiliates: working(f.working.affiliates, ins?.workingAffiliates, "affiliate videos", affTrend),
    takeaways: takeaways.length ? takeaways : [slot("3-4 takeaways: what moved most, one budget increase, one cut or review, one retention fact")],
    spotlights: spotlights.length ? { items: spotlights } : null,
    creatorCards: creatorCards.length ? { sub: `Posts from ${span(f.W)}, GMV to date. Available videos only`, items: creatorCards } : null,
    products: products.length ? { sub: "By GMV this week. Cover = best available video, last 30 days", takeaway: ins?.productTakeaway ?? slot("productTakeaway"), items: products } : null,
    levels,
    trendingVideos,
    daily,
    productBoard,
    glance,
    sources: { shop: shopSource },
    category,
    tiers,
    funnel,
    ...(ins?.paidTitle ? { adsTitle: ins.paidTitle } : stale ? { adsTitle: `GMV Max, through ${dayLabel(stale.lastSpendDay)}` } : {}),
    creativesByRoi,
    actions,
  };
}

/** A GMV Max campaign name without the product-id list and date suffix TikTok appends ("Glow All Out_1729…_20260301" → "Glow All Out"). */
export function friendlyCampaign(name: string, names?: Record<string, string>): string {
  const short = shortName(name.replace(/_\d{6,}.*$/, "").trim()) || name;
  if (names) {
    const hit = Object.entries(names).find(([k]) => k.toLowerCase() === name.toLowerCase() || k.toLowerCase() === short.toLowerCase());
    if (hit) return hit[1];
  }
  return short;
}
function usd2(n: number): string { return "$" + n.toFixed(2); }

const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml" };
/** The client's logo as an inline data URI (the deck is one self-contained file), or undefined when none is configured. */
export function logoFromConfig(rc: ReportConfig, root = ROOT): string | undefined {
  if (!rc.logo) return undefined;
  const file = resolve(root, rc.logo);
  const mime = MIME[extname(file).toLowerCase()];
  if (!mime) throw new Error(`logo ${rc.logo}: use a png, jpg or svg`);
  if (!existsSync(file)) throw new Error(`logo not found: ${file}`);
  return `data:${mime};base64,${readFileSync(file).toString("base64")}`;
}

/** The photo cover from config `cover_image` / `cover_mark`, as an inline data URI. */
export function coverFromConfig(rc: ReportConfig, root = ROOT): { image: string; mark?: string } | undefined {
  if (!rc.cover_image) return undefined;
  const file = resolve(root, rc.cover_image);
  const mime = MIME[extname(file).toLowerCase()] ?? (extname(file).toLowerCase() === ".webp" ? "image/webp" : undefined);
  if (!mime || mime === "image/svg+xml") throw new Error(`cover_image ${rc.cover_image}: use a jpg, png or webp`);
  if (!existsSync(file)) throw new Error(`cover_image not found: ${file}`);
  return { image: `data:${mime};base64,${readFileSync(file).toString("base64")}`, ...(rc.cover_mark ? { mark: rc.cover_mark.trim() } : {}) };
}

const FACE_FORMAT: Record<string, "woff2" | "woff" | "truetype" | "opentype"> = { ".woff2": "woff2", ".woff": "woff", ".ttf": "truetype", ".otf": "opentype" };

/** Brand font files from config `fonts`, base64-embedded (decks never link a webfont). */
export function facesFromConfig(rc: ReportConfig, root = ROOT): Array<{ family: string; base64: string; format: "woff2" | "woff" | "truetype" | "opentype"; weight?: string }> {
  return (rc.fonts ?? []).map((f) => {
    const file = resolve(root, f.file);
    if (!existsSync(file)) throw new Error(`font not found: ${file}`);
    return { family: f.family, base64: readFileSync(file).toString("base64"), format: FACE_FORMAT[extname(file).toLowerCase()]!, ...(f.weight ? { weight: f.weight } : {}) };
  });
}

/** The Slack root message that carries the PDF. No em-dashes, under 600 characters. */
export function headlineText(f: Facts, data: WeeklyExecData, rc: ReportConfig): string {
  const s = f.statsW;
  const lines = [
    `*${rc.brand_short} TikTok Shop weekly report, week of ${data.period}, ${f.W.to.slice(0, 4)}*`,
    data.verdict,
    `- Shop GMV ${usd(s.total_gmv.total_count)} (${signed(s.total_gmv.percent_change)})`,
    `- Active creators ${int(s.distinct_creators.total_count)} (${signed(s.distinct_creators.percent_change)})`,
    ...(f.ads.detail
      ? [f.daily?.adsStale
          ? `- No GMV Max spend reported after ${dayLabel(f.daily.adsStale.lastSpendDay)}`
          : `- Ad ROAS ${f.ads.detail.totalsW.ad_roi == null ? "n/a" : f.ads.detail.totalsW.ad_roi.toFixed(2) + "x"}`]
      : []),
    `Full deck below.`,
  ];
  return lines.join("\n");
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const arg = (k: string) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : undefined);
  const rc = loadReportConfig(configPathFromArgs(argv), ROOT);
  const dirArg = arg("dir");
  const end = arg("end");
  const base = argv.includes("--client") ? `clients/${arg("client")}/` : "";
  const dataDir = dirArg ? resolve(dirArg) : resolve(ROOT, `${base}data/weekly-exec-report/${end ?? ""}`);
  if (!dirArg && !end) throw new Error("pass --end YYYY-MM-DD or --dir <folder with facts.json>");
  const read = <T>(file: string): T | null => (existsSync(resolve(dataDir, file)) ? (JSON.parse(readFileSync(resolve(dataDir, file), "utf8")) as T) : null);
  const facts = read<Facts>("facts.json");
  if (!facts) throw new Error(`no facts.json in ${dataDir}; run weekly-exec-report.ts (or compute.py) first`);
  const outDir = dirArg ? dataDir : resolve(ROOT, `${base}deliverables/weekly-exec-report-${facts.W.to}`);
  mkdirSync(outDir, { recursive: true });

  const slots: string[] = [];
  const coverMime: Record<string, string> = { ".jpg": "image/jpeg", ".webp": "image/webp", ".png": "image/png" };
  const coverOf = (id: string | undefined, which: 0 | 1 = 0) => {
    const file = id ? facts.media?.frames?.[id]?.[which] : undefined;
    const path = file ? resolve(dataDir, file) : null;
    return path && existsSync(path) ? `data:${coverMime[extname(path)] ?? "image/jpeg"};base64,${readFileSync(path).toString("base64")}` : undefined;
  };
  const imgDir = rc.product_images ? resolve(ROOT, rc.product_images) : null;
  const productImageOf = (id: string) => productImageUri(imgDir, id);
  const noPhoto = (facts.productBoard ?? []).filter((x) => !productImageOf(x.id)).map((x) => x.id);
  if (facts.productBoard?.length && noPhoto.length) console.log(`product board: no saved photo for ${noPhoto.join(", ")}${imgDir ? "" : " (config product_images is not set)"}. Run product-images.ts to fetch them; the slide says "Photo unavailable" meanwhile.`);
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: rc.timezone ?? "UTC" });
  const compFile = read<CompetitorBrands & { _pulled?: string }>("competitor-brands.json");
  // video-analysis.json: Cruva search_videos rows (MCP) for the videos on the slides, written by the routine
  const vaRows = read<Array<Record<string, any>> | { rows: Array<Record<string, any>> }>("video-analysis.json");
  const vaById = new Map((Array.isArray(vaRows) ? vaRows : vaRows?.rows ?? []).map((r) => [String(r.video_id), analysisFromRow(r)] as const));
  const analysisOf = (id: string) => vaById.get(id) ?? null;
  const data = toDeckData({ config: rc, facts, trending: read<Trending>("trending.json"), insights: read<Insights>("insights.json"), coverOf, analysisOf, productImageOf, competitors: compFile, competitorsPulled: compFile?._pulled ? dayLabel(compFile._pulled) : undefined, tiers: read<TiersFile>("tiers.json"), pulled: facts.generatedAt ? day(facts.generatedAt) : undefined }, slots);
  const dataUri = logoFromConfig(rc);
  const cover = coverFromConfig(rc);
  if (cover) data.coverPhoto = cover;
  const { html, slides } = renderDeck(deck, data, {
    brand: { accent: rc.brand_color, accent2: rc.brand_color_deep ?? rc.brand_color, ...(rc.heading_font ? { heading_font: rc.heading_font } : {}), ...(rc.body_font ? { body_font: rc.body_font } : {}) },
    faces: facesFromConfig(rc),
    logo: dataUri ? { dataUri, height: 22 } : undefined,
    brandName: rc.brand,
    theme: rc.deck_theme ?? "house",
  });
  writeFileSync(resolve(outDir, "deck.html"), html);
  const headline = headlineText(facts, data, rc);
  writeFileSync(resolve(outDir, "headline.txt"), headline);
  // Step 6b: every number traced, every headline agrees with its data (check-numbers.ts)
  const today = new Date().toLocaleDateString("en-CA", { timeZone: rc.timezone ?? "UTC" });
  const checks = checkNumbers({ facts, data, insights: read<Insights>("insights.json"), tiers: read<TiersFile>("tiers.json"), competitors: compFile, extra: [read("competitor-videos.json"), read("trending.json")], headline, today });
  writeFileSync(resolve(outDir, "checks.json"), JSON.stringify(checks, null, 1));
  writeFileSync(resolve(outDir, "checks.md"), checksMarkdown(checks, `${rc.brand}, ${data.period}`));
  const failed = checks.filter((c) => c.status === "fail");
  const warned = checks.filter((c) => c.status === "warn");
  console.log(`checks: ${checks.length - failed.length - warned.length} pass, ${warned.length} warn, ${failed.length} fail → ${outDir}/checks.md`);
  for (const c of [...failed, ...warned]) console.log(`  ${c.status.toUpperCase()} ${c.group} · ${c.check}: ${c.detail}`);
  // an open marker can come from a slot() or from text the agent wrote into insights.json
  const markers = (html.match(/\[\[AGENT/g) ?? []).length;
  const open = Math.max(slots.length, markers);
  if (argv.includes("--final")) {
    if (facts.media?.checkedAvailability && facts.media.unresolved > 0) {
      console.error(`--final: ${facts.media.unresolved} video(s) the slides need were never checked. Run media.ts next, check them with get_video_download_url, then weekly-exec-report.ts --render-only.`);
      process.exit(1);
    }
    if (failed.length) {
      console.error(`--final: ${failed.length} numbers check(s) failed (checks.md). Fix the copy or the data before this deck goes out.`);
      process.exit(1);
    }
    if (open) {
      console.error(`--final: ${open} [[AGENT: …]] marker(s) still open. Fill trending.json / insights.json first.`);
      process.exit(1);
    }
    if (!assertDeckFits(html, "weekly-exec-deck", slides)) {
      console.error("--final: no Chrome found to measure the slides, so the fit cannot be proven. Install Chromium (bunx playwright install chromium).");
      process.exit(1);
    }
  }
  let pdfNote = "";
  if (argv.includes("--pdf")) {
    const r = printPdf(html, resolve(outDir, "deck.pdf"), { expectPages: slides });
    pdfNote = `, deck.pdf (${r.pages} pages, ${r.kb} KB)`;
  }
  console.log(`${slides} slides → ${outDir}/deck.html${pdfNote}, headline.txt${open ? `  DRAFT: ${open} agent slot(s) open` : ""}`);
}
