/**
 * Cruva GMV Max surface — POST /ads/campaigns and POST /ads/creatives.
 *
 * The two endpoints have DIFFERENT time semantics, and every consumer must
 * respect the difference:
 *
 *   /ads/campaigns  WINDOWED. `date_range: {from, to}` is required, and every
 *                   metric (ad_spend, ad_revenue, orders, cost_per_order) is
 *                   inside that window. `totals.prev` is the prior equal window.
 *   /ads/creatives  LIFETIME per creative. Its optional date filter narrows by
 *                   the video's POST date, not by a performance window
 *                   [VERIFY on a shop with GMV Max rows — the reference shop returned 0 on 2026-09-24].
 *                   So a per-creative window has to be built by differencing two
 *                   lifetime snapshots taken on different days. That is what
 *                   skills/creative-fatigue does; this file only fetches.
 *
 * Per-shop quirks to expect when rows appear (re-probe, then pin here):
 *   - the benched status may be the misspelled `NOT_DELIVERYING`; treat both spellings as benched.
 *   - rate fields may arrive as ratios (0-1) on one shop and percents (0-100) on another.
 *   - creative-level `gross_revenue` / `roi` can be capped on some shops; `cost_per_order`
 *     and raw counts are the safer efficiency basis there.
 *
 * On the reference shop both endpoints returned rows from 2026-09-25. Listed
 * campaign rows fall short of the campaign totals; see spendLayers() below.
 * Read-only.
 */

import { post, type CruvaConfig } from "./client.ts";
import { requireKeys, requireRowKeys } from "./guard.ts";
import { readFileSync } from "node:fs";
import { parseCsv } from "./csv.ts";

export const BENCHED_STATUSES = ["NOT_DELIVERING", "NOT_DELIVERYING"] as const;
export const isBenched = (status: string): boolean => (BENCHED_STATUSES as readonly string[]).includes(status);

export interface DateRange {
  from: string;
  to: string;
}

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v.length ? v : null);

// ─── campaigns (windowed) ─────────────────────────────────────────────────── //

export interface GmvMaxCampaign {
  campaign_id: string;
  campaign_name: string;
  /** ENABLE | DISABLE */
  operation_status: string;
  /** DAILY budget cap. */
  budget: number | null;
  /** Min-ROAS target; null/0 when the campaign has none. */
  roas_target: number | null;
  /** Product (item group) ids this campaign promotes. Arrives comma-joined; split here. */
  item_group_ids: string[];
  ad_spend: number;
  ad_revenue: number;
  ad_roi: number;
  orders: number;
  cost_per_order: number;
  currency: string;
}

export interface ShopAdTotals {
  ad_spend: number;
  ad_revenue: number;
  ad_roi: number;
  prev: { ad_spend: number; ad_revenue: number; ad_roi: number };
}

export interface CampaignsResult {
  window: DateRange;
  totals: ShopAdTotals;
  campaigns: GmvMaxCampaign[];
  total_count: number;
}

const splitIds = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(String).filter(Boolean) : str(v).split(",").map((s) => s.trim()).filter(Boolean);

export function normCampaign(r: Record<string, unknown>): GmvMaxCampaign {
  return {
    campaign_id: str(r.campaign_id),
    campaign_name: str(r.campaign_name),
    operation_status: str(r.operation_status),
    budget: numOrNull(r.budget),
    roas_target: numOrNull(r.roas_target),
    item_group_ids: splitIds(r.item_group_ids),
    ad_spend: num(r.ad_spend),
    ad_revenue: num(r.ad_revenue),
    ad_roi: num(r.ad_roi),
    orders: num(r.orders),
    cost_per_order: num(r.cost_per_order),
    currency: strOrNull(r.currency) ?? "USD",
  };
}

/** Every GMV Max campaign with its metrics inside `window`. Pages until short. */
export async function fetchCampaigns(cfg: CruvaConfig, window: DateRange): Promise<CampaignsResult> {
  const pageSize = 100;
  const campaigns: GmvMaxCampaign[] = [];
  let totals: ShopAdTotals | null = null;
  let totalCount = 0;
  for (let page = 1; page <= 50; page++) {
    const json = await post<{ data: Record<string, any> }>(cfg, "/ads/campaigns", {
      date_range: window,
      page,
      page_size: pageSize,
      sort_by: "ad_spend",
      sort_direction: "DESC",
    });
    // `campaigns: []` is legitimate. `campaigns` or `totals` ABSENT is drift.
    const d = requireKeys(json.data, ["campaigns", "totals", "total_count"], "POST /ads/campaigns data");
    const rows = requireRowKeys(d.campaigns as Record<string, unknown>[], ["campaign_id", "ad_spend", "orders"], "POST /ads/campaigns row");
    if (!totals) {
      // never zero-fill: a renamed or missing figure is drift, and a zero would publish an invented spend or ROAS
      const t = requireKeys(d.totals, ["ad_spend", "ad_revenue", "ad_roi", "prev"], "POST /ads/campaigns data.totals");
      const p = requireKeys(t.prev, ["ad_spend", "ad_revenue", "ad_roi"], "POST /ads/campaigns data.totals.prev");
      totals = {
        ad_spend: num(t.ad_spend), ad_revenue: num(t.ad_revenue), ad_roi: num(t.ad_roi),
        prev: { ad_spend: num(p.ad_spend), ad_revenue: num(p.ad_revenue), ad_roi: num(p.ad_roi) },
      };
      totalCount = num(d.total_count);
    }
    campaigns.push(...rows.map(normCampaign));
    if (rows.length < pageSize || campaigns.length >= totalCount) break;
  }
  return { window, totals: totals!, campaigns, total_count: totalCount };
}

/**
 * GMV Max spend and revenue for each day, one /ads/campaigns call per day (a one-day date_range
 * is honoured: Oct 20 2026 on Naturium matched /shop/stats ad_spend to the cent). Days in `skip`
 * are not requested and come back null, so the caller can leave out days with no spend.
 */
export async function adTotalsByDay(cfg: CruvaConfig, dates: string[], skip: (i: number) => boolean = () => false): Promise<Array<{ spend: number; revenue: number } | null>> {
  const out: Array<{ spend: number; revenue: number } | null> = [];
  for (let i = 0; i < dates.length; i++) {
    if (skip(i)) { out.push(null); continue; }
    const json = await post<{ data: Record<string, any> }>(cfg, "/ads/campaigns", { date_range: { from: dates[i], to: dates[i] }, page: 1, page_size: 1 });
    const t = requireKeys(requireKeys(json.data, ["totals"], "POST /ads/campaigns (one day) data").totals, ["ad_spend", "ad_revenue"], "POST /ads/campaigns (one day) data.totals");
    out.push({ spend: num(t.ad_spend), revenue: num(t.ad_revenue) });
  }
  return out;
}

// ─── creatives (lifetime) ─────────────────────────────────────────────────── //

export interface GmvMaxCreative {
  video_id: string;
  product_id: string | null;
  status: string;
  date_posted: string | null;
  /** LIFETIME counters. */
  ad_spend: number;
  gross_revenue: number;
  orders: number;
  impressions: number;
  clicks: number;
  cost_per_order: number | null;
  roi: number | null;
  /** Rates as returned — scale (ratio vs percent) is decided per dataset by the consumer. */
  click_rate: number | null;
  ad_click_rate: number | null;
  conversion_rate: number | null;
  view_rate_2s: number | null;
  view_rate_6s: number | null;
  handle: string;
  title: string | null;
  video_link: string | null;
}

export function normCreative(r: Record<string, unknown>): GmvMaxCreative {
  return {
    video_id: str(r.video_id),
    product_id: strOrNull(r.product_id),
    status: str(r.status),
    date_posted: strOrNull(r.date_posted),
    ad_spend: num(r.ad_spend),
    gross_revenue: num(r.gross_revenue),
    orders: num(r.orders),
    impressions: num(r.impressions),
    clicks: num(r.clicks),
    cost_per_order: numOrNull(r.cost_per_order),
    roi: numOrNull(r.roi),
    click_rate: numOrNull(r.click_rate),
    ad_click_rate: numOrNull(r.ad_click_rate),
    conversion_rate: numOrNull(r.conversion_rate),
    view_rate_2s: numOrNull(r.view_rate_2s),
    view_rate_6s: numOrNull(r.view_rate_6s),
    handle: str(r.handle),
    title: strOrNull(r.title),
    video_link: strOrNull(r.video_link) ?? strOrNull(r.url),
  };
}

export interface CreativesResult {
  creatives: GmvMaxCreative[];
  total_count: number;
  available_statuses: string[];
  /** True if the page walk stopped at `cap` before total_count. */
  truncated: boolean;
}

/**
 * The whole creative roster, lifetime counters, every status. No date filter
 * (it would narrow by post date and silently drop older creatives still spending).
 */
export async function fetchAllCreatives(cfg: CruvaConfig, opts: { pageSize?: number; cap?: number } = {}): Promise<CreativesResult> {
  const pageSize = opts.pageSize ?? 500;
  const cap = opts.cap ?? 100_000;
  const out: GmvMaxCreative[] = [];
  let total = 0;
  let available: string[] = [];
  for (let page = 1; page <= 1000; page++) {
    const json = await post<{ data: Record<string, any> }>(cfg, "/ads/creatives", {
      page,
      page_size: pageSize,
      sort_by: "ad_spend",
      sort_direction: "DESC",
    });
    const d = requireKeys(json.data, ["creatives", "total_count", "available_statuses"], "POST /ads/creatives data");
    const rows = requireRowKeys(d.creatives as Record<string, unknown>[], ["video_id", "ad_spend", "orders"], "POST /ads/creatives row");
    if (page === 1) {
      total = num(d.total_count);
      available = Array.isArray(d.available_statuses) ? d.available_statuses.map(String) : [];
    }
    out.push(...rows.map(normCreative));
    if (rows.length < pageSize || out.length >= total || out.length >= cap) break;
    await new Promise((r) => setTimeout(r, 350));
  }
  return { creatives: out.slice(0, cap), total_count: total, available_statuses: available, truncated: out.length < total };
}

// ─── creatives over a METRICS window (MCP CSV export) ─────────────────────── //
//
// REST /ads/creatives returns lifetime counters and ignores every metrics-window
// parameter tried. The Cruva MCP tool `list_gmv_max_creatives` takes
// `performance_from` / `performance_to` and sums ad metrics over exactly those
// days (m14): the top creative read $1,353 for 2026-09-18..24 against $15,317
// lifetime. MCP tools cannot be called from Bun, so the agent exports the tool's
// CSV (`as_csv: true`) into data/ and engines read it here. Rates in this CSV
// (click_rate, conversion_rate, view_rate_2s/6s) are PERCENTS, 0-100.

const CSV_NUMERIC = new Set([
  "ad_spend", "gross_revenue", "orders", "impressions", "clicks", "cost_per_order", "cpa", "roi",
  "click_rate", "ad_click_rate", "conversion_rate", "view_rate_2s", "view_rate_6s", "view_count",
]);

/** Parse a `list_gmv_max_creatives` CSV export into creatives. Empty numeric cells become null/0 as in `normCreative`. */
export function readCreativesCsv(path: string): GmvMaxCreative[] {
  const rows = parseCsv(readFileSync(path, "utf8"));
  if (rows.length) requireKeys(rows[0]!, ["video_id", "ad_spend"], `${path} (list_gmv_max_creatives CSV)`);
  return rows.map((r) => {
    const typed: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(r)) typed[k] = CSV_NUMERIC.has(k) && v !== "" ? Number(v) : v === "" ? null : v;
    return normCreative(typed);
  });
}

// ─── the three spend layers ────────────────────────────────────────────────── //
//
// On the reference shop they did not reconcile (2026-09-24): shop totals (== /shop/stats ad_spend) run
// ~$5,400/week above the sum of listed campaign rows, which in turn run above
// the sum of per-video creatives. Every report states all three, unlabelled,
// rather than presenting any one as "total ads".

export interface SpendLayers {
  /** /ads/campaigns totals.ad_spend — equals /shop/stats ad_spend. */
  totals: number;
  /** Sum of listed campaign rows. */
  listedCampaigns: number;
  /** totals − listedCampaigns: spend Cruva attributes to no listed campaign. */
  unlisted: number;
  /** Sum of per-video creative spend over the same window, when a CSV was supplied. */
  creatives: number | null;
}

export function spendLayers(res: Pick<CampaignsResult, "totals" | "campaigns">, creatives?: readonly GmvMaxCreative[] | null): SpendLayers {
  const listed = res.campaigns.reduce((a, c) => a + c.ad_spend, 0);
  return {
    totals: res.totals.ad_spend,
    listedCampaigns: listed,
    unlisted: Math.max(0, res.totals.ad_spend - listed),
    creatives: creatives ? creatives.reduce((a, c) => a + c.ad_spend, 0) : null,
  };
}
