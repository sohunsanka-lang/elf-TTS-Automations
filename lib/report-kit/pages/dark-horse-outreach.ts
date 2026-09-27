/**
 * Page: dark-horse outreach, the competitor creator poach list. Skin B.
 *
 * Creators ramping on competitor products who are not yet established: hero,
 * four tiles, signals, tiers, one section per competitor, the narrowing funnel.
 * DM drafts ship as a separate file and are not on the page. Ported from the
 * Employee-Sandbox renderer (2026-09-24).
 */
import type { Page } from "../kit/page.ts";
import { banner, basisTag, esc, hero, houseDocument, kpiRow, kpiTile, numberedH2, tableWrap } from "../kit/index.ts";
import { compact, fmt, money } from "../kit/format.ts";

export interface DarkHorseRow {
  handle: string;
  tier: "micro" | "mid" | "big";
  followers: number;
  week1: number;
  week2: number;
  /** Growth as a fraction: 2.83 = +283%. */
  growth: number;
  allProductsL30d: number;
  categories: string[];
}

export interface TierRow {
  label: string;
  creators: number;
  medianGrowth: number | null;
  medianWeek2: number | null;
  fastest: string | null;
}

export interface CompetitorSection {
  brand: string;
  productName: string;
  productSales: number;
  rows: DarkHorseRow[];
  funnel: { week1: number; week2: number; both: number; belowFloor: number; grew: number; excludedBig: number; kept: number };
}

export interface DarkHorseData {
  brand: string;
  searchTerm: string;
  weekEnding: string;
  week1: string;
  week2: string;
  /** Number-led title, e.g. "2 dark horses on 3 competitor products". */
  title: string;
  kpis: { products: number; scanned: number; darkHorses: number; rows: number; fastest: { handle: string; week1: number; week2: number } | null };
  signals: string[];
  uniqueCreators: number;
  tiers: TierRow[];
  competitors: CompetitorSection[];
  thresholds: { minWeek1: number; minGrowth: number; minWeek2: number; maxWeek2: number };
  unmatched: string[];
}

const pct = (f: number): string => `${Math.round(f * 100)}%`;

const page: Page<DarkHorseData> = {
  name: "dark-horse-outreach",
  description: "Competitor creator poach list: creators ramping fast on competitor products but not yet established, by tier and by competitor, with the narrowing funnel.",
  skin: "B",
  shape: {
    brand: "string",
    searchTerm: "string",
    weekEnding: "string",
    week1: "string",
    week2: "string",
    title: "string",
    kpis: { products: "number", scanned: "number", darkHorses: "number", rows: "number", fastest: { "?": "string", handle: "string", week1: "number", week2: "number" } },
    signals: ["string"],
    uniqueCreators: "number",
    tiers: [{ label: "string", creators: "number", medianGrowth: "number?", medianWeek2: "number?", fastest: "string?" }],
    competitors: [{
      brand: "string",
      productName: "string",
      productSales: "number",
      rows: [{ handle: "string", tier: "string", followers: "number", week1: "number", week2: "number", growth: "number", allProductsL30d: "number", categories: ["string"] }],
      funnel: { week1: "number", week2: "number", both: "number", belowFloor: "number", grew: "number", excludedBig: "number", kept: "number" },
    }],
    thresholds: { minWeek1: "number", minGrowth: "number", minWeek2: "number", maxWeek2: "number" },
    unmatched: ["string"],
  },
  example: {
    brand: "Example Brand",
    searchTerm: "protein",
    weekEnding: "Sep 19, 2026",
    week1: "Sep 6-12",
    week2: "Sep 13-19",
    title: "2 dark horses on 3 competitor products",
    kpis: { products: 3, scanned: 439, darkHorses: 2, rows: 2, fastest: { handle: "creator_a", week1: 247, week2: 945 } },
    signals: [
      "1 micro, 1 mid and 0 big creators; median 7,688 followers.",
      "Top creator categories: Beauty & Personal Care (1), Health (1), Home Supplies (1), Kitchenware (1).",
      "Median week-over-week growth 206%; 1 creator more than tripled.",
    ],
    uniqueCreators: 2,
    tiers: [
      { label: "Micro (under 10K followers)", creators: 1, medianGrowth: 2.83, medianWeek2: 945, fastest: "creator_a" },
      { label: "Mid (10K to 100K followers)", creators: 1, medianGrowth: 1.29, medianWeek2: 517, fastest: "creator_b" },
      { label: "Big (100K+ followers)", creators: 0, medianGrowth: null, medianWeek2: null, fastest: null },
    ],
    competitors: [
      { brand: "Competitor One", productName: "Whey Isolate Protein Water, 12 cans", productSales: 29032, rows: [], funnel: { week1: 96, week2: 93, both: 80, belowFloor: 51, grew: 0, excludedBig: 0, kept: 0 } },
      {
        brand: "Competitor Two",
        productName: "Ready-to-Drink Protein Soda, 12 cans",
        productSales: 19058,
        rows: [
          { handle: "creator_a", tier: "micro", followers: 4400, week1: 247, week2: 945, growth: 2.83, allProductsL30d: 19729, categories: ["Menswear & Underwear", "Phones & Electronics"] },
          { handle: "creator_b", tier: "mid", followers: 11000, week1: 226, week2: 517, growth: 1.29, allProductsL30d: 16407, categories: ["Home Supplies", "Beauty & Personal Care"] },
        ],
        funnel: { week1: 71, week2: 100, both: 59, belowFloor: 40, grew: 2, excludedBig: 0, kept: 2 },
      },
      { brand: "Competitor Three", productName: "Clear Whey + Collagen Protein Blend", productSales: 101189, rows: [], funnel: { week1: 220, week2: 173, both: 159, belowFloor: 65, grew: 0, excludedBig: 0, kept: 0 } },
    ],
    thresholds: { minWeek1: 50, minGrowth: 0.5, minWeek2: 500, maxWeek2: 10000 },
    unmatched: [],
  },
  render(d, doc) {
    const plural = (n: number, one: string, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;
    const th = d.thresholds;
    const sections: string[] = [];
    let n = 1;

    sections.push(numberedH2(n++, `${plural(d.signals.length, "signal")} across these creators`));
    sections.push(`<div class="card"><ul>${d.signals.map((s) => `<li>${esc(s)}</li>`).join("")}</ul></div>`);

    sections.push(numberedH2(n++, `${plural(d.uniqueCreators, "creator")} across 3 tiers`));
    sections.push(`<p class="sub">Each tier gets its own 2 or 3 DM drafts. A creator ramping on two competitors is counted once.</p>`);
    const tierRows = d.tiers
      .map((t) => `<tr><td class="strong">${esc(t.label)}</td><td class="num">${fmt(t.creators)}</td><td class="num">${t.medianGrowth == null ? "n/a" : "+" + pct(t.medianGrowth)}</td><td class="num">${t.medianWeek2 == null ? "n/a" : money(t.medianWeek2)}</td><td>${t.fastest ? "@" + esc(t.fastest) : "n/a"}</td></tr>`)
      .join("");
    sections.push(tableWrap(`<table><thead><tr><th>Tier</th><th class="num">Creators</th><th class="num">Median growth</th><th class="num">Median wk 2 sales</th><th>Fastest</th></tr></thead><tbody>${tierRows}</tbody></table>`, { fit: true }));

    for (const c of d.competitors) {
      sections.push(numberedH2(n++, `${fmt(c.rows.length)} ramping on ${c.brand}`));
      sections.push(`<p class="sub">Product: <b>${esc(c.productName)}</b>. ${money(c.productSales)} in sales across both weeks.</p>`);
      const body = c.rows.length
        ? c.rows
            .slice()
            .sort((a, b) => b.growth - a.growth)
            .map((r) => `<tr><td class="strong">@${esc(r.handle)}</td><td><span class="tag">${esc(r.tier.toUpperCase())}</span></td><td class="num">${compact(r.followers)}</td><td class="num">${money(r.week1)}</td><td class="num">${money(r.week2)}</td><td class="num"><span class="delta-pos">+${pct(r.growth)}</span></td><td class="num">${money(r.allProductsL30d)}</td><td class="text">${esc(r.categories.slice(0, 2).join(", "))}</td></tr>`)
            .join("")
        : `<tr><td colspan="8">0 creators cleared the band on this product this week.</td></tr>`;
      sections.push(tableWrap(`<table><thead><tr><th>Handle</th><th>Tier</th><th class="num">Followers</th><th class="num">Wk 1 sales</th><th class="num">Wk 2 sales</th><th class="num">Growth</th><th class="num">All products ${basisTag("L30D")}</th><th class="text">Category</th></tr></thead><tbody>${body}</tbody></table>`, { fit: true }));
    }

    const scanned = d.competitors.reduce((a, c) => a + c.funnel.week1 + c.funnel.week2, 0);
    sections.push(numberedH2(n++, `${fmt(scanned)} creator rows narrowed to ${fmt(d.kpis.rows)}`));
    sections.push(`<p class="sub">A dark horse sold the product in both weeks, did at least ${money(th.minWeek1)} in week 1, grew at least ${pct(th.minGrowth)}, and landed between ${money(th.minWeek2)} and ${money(th.maxWeek2)} in week 2. Above that ceiling a creator is already established.</p>`);
    const fRows = d.competitors
      .map((c) => `<tr><td class="strong">${esc(c.brand)}</td><td class="num">${fmt(c.funnel.week1)}</td><td class="num">${fmt(c.funnel.week2)}</td><td class="num">${fmt(c.funnel.both)}</td><td class="num">${fmt(c.funnel.belowFloor)}</td><td class="num">${fmt(c.funnel.grew)}</td><td class="num">${fmt(c.funnel.excludedBig)}</td><td class="num strong">${fmt(c.funnel.kept)}</td></tr>`)
      .join("");
    sections.push(tableWrap(`<table><thead><tr><th>Competitor</th><th class="num">Wk 1 creators</th><th class="num">Wk 2 creators</th><th class="num">In both</th><th class="num">Wk 1 under ${money(th.minWeek1)}</th><th class="num">Grew ${pct(th.minGrowth)}+</th><th class="num">Over ${money(th.maxWeek2)}</th><th class="num">Kept</th></tr></thead><tbody>${fRows}</tbody></table>`, { fit: true }));
    if (d.unmatched.length) sections.push(banner(`<span class="bh">${plural(d.unmatched.length, "competitor")} not found</span>No product matched ${esc(d.unmatched.join(", "))} in the top 50 "${esc(d.searchTerm)}" results for these weeks, so they are not in this list.`, "warn"));

    const f = d.kpis.fastest;
    const body =
      hero({
        eyebrow: `Dark horse outreach · week ending ${d.weekEnding}`,
        title: d.title,
        dek: `Creators growing fast on competitor ${esc(d.searchTerm)} products who are not yet established. Recruit them before they break out. DM drafts per tier ship alongside this list; nothing has been sent.`,
        metaline: `Week 1 <b>${esc(d.week1)}</b> vs week 2 <b>${esc(d.week2)}</b> · ${esc(d.competitors.map((c) => c.brand).join(", "))}`,
      }) +
      kpiRow([
        kpiTile({ label: "Competitor products", value: fmt(d.kpis.products), note: `top seller per brand for "${d.searchTerm}"` }),
        kpiTile({ label: "Creators scanned", value: fmt(d.kpis.scanned), note: "unique handles, both weeks" }),
        kpiTile({ label: "Dark horses", value: fmt(d.kpis.darkHorses), note: `${fmt(d.kpis.rows)} creator-product rows` }),
        kpiTile({ label: "Fastest riser", value: f ? money(f.week2) : "n/a", note: f ? `@${f.handle}, up from ${money(f.week1)} in week 1` : "none this week" }),
      ]) +
      sections.join("\n");

    return houseDocument({
      title: `${d.brand}: ${d.title}`,
      body,
      skin: doc.skin,
      brand: doc.brand,
      extraCss: `.card ul{margin:0;padding-left:20px;font-size:13.5px;line-height:1.6}`,
      footer: { label: "Dark horse outreach", basis: `Competitor product sales by creator, ${d.week1} vs ${d.week2}. Draft only: nothing sent.` },
    });
  },
};

export default page;
