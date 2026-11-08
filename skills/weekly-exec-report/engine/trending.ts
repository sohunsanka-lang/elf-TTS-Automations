/**
 * trending.json from the two MCP pulls (SKILL.md Step 3): trending-products.csv
 * (search_marketplace_products as_csv) and the agent's competitor-videos.json.
 * The TypeScript twin of build_trending() in routine/compute.py, so a REST-path run
 * needs no hand-written JSON. The brand comes from the row's brand_id compared with the
 * config, never from a product title. An existing trending.json is never overwritten.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseCsv } from "./lib/cruva/csv.ts";
import type { ReportConfig } from "./config.ts";
import type { Trending } from "./format.ts";

const num = (v: string | undefined) => {
  const n = Number(String(v ?? "").trim());
  return Number.isFinite(n) ? n : 0;
};
const shift = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Writes trending.json beside the CSV and returns true, or returns false when there is nothing to build from. */
export function buildTrending(dir: string, end: string, rc: ReportConfig): boolean {
  const src = resolve(dir, "trending-products.csv");
  const out = resolve(dir, "trending.json");
  if (existsSync(out) || !existsSync(src)) return false;
  const cv = resolve(dir, "competitor-videos.json");
  const t: Trending = {
    query: rc.trending_query,
    window: { from: shift(end, -6), to: end },
    products: parseCsv(readFileSync(src, "utf8")).map((r) => ({
      name: r.product_name ?? "",
      brand: r.shop_name ?? "",
      gmv: Math.round(num(r.gmv) * 100) / 100,
      units: Math.trunc(num(r.units_sold)),
      videos: Math.trunc(num(r.video_count)),
      isOwn: r.brand_id === rc.tiktok_brand_id,
    })),
    competitorVideos: existsSync(cv) ? JSON.parse(readFileSync(cv, "utf8")) : [],
    note: `The ranking is a product-name text match on "${rc.trending_query}", so it can include products that are not ${rc.trending_kind}.`,
  };
  writeFileSync(out, JSON.stringify(t, null, 1));
  return true;
}
