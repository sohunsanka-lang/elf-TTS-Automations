/**
 * Cruva REST client — GMV Max ad audit surface (brand-agnostic).
 *
 * Wraps the two GMV Max endpoints (no MCP equivalent used here):
 *   - POST /v1/ads/campaigns  — a shop's GMV Max campaigns over a window, with a
 *     shop-level `totals.prev` prior-period comparison. Per-campaign rows carry
 *     NO prior fields, so per-campaign WoW requires two pulls joined by id.
 *   - POST /v1/ads/creatives  — per-video ad performance + status + view rates.
 *
 * Auth: x-api-key + x-shop-id (the Cruva internal shop id, NOT the TikTok shop
 * code). The shop id is required and comes from the brand config — there is no
 * default baked in.
 *
 * PER-SHOP DATA QUIRKS — RE-PROBE EVERY BRAND (these vary shop to shop; the
 * values below were confirmed live on a reference shop 2026-07-05 and
 * are the reason `normalizeRatePct` and the dual benched spelling exist):
 *   1. Benched status may be the MISSPELLED `NOT_DELIVERYING` (the correct
 *      `NOT_DELIVERING` returns 0 rows on some shops). We treat BOTH as benched
 *      so nothing silently drops the day Cruva fixes the typo. See BENCHED_STATUSES.
 *   2. Rate fields (`click_rate`, `ad_click_rate`, `conversion_rate`) come back
 *      as RATIOS (0–1) on some shops and PERCENTS (0–100) on others. We normalize
 *      to percent at ingestion in normCreative() via normalizeRatePct so the
 *      audit body can stay percent-scale. (view_rate_2s/6s are left raw — they
 *      only feed holdRatio, which is scale-invariant.)
 *   3. `gross_revenue` / `roi` can be CAPPED/unreliable at the CREATIVE level on
 *      demo shops (e.g. 2 orders → $1.2k revenue → CPO $463). Where that happens,
 *      rank creatives on `cost_per_order` + real count funnels, not revenue/ROI.
 *      CAMPAIGN-level revenue is typically sane → windowed campaign ROAS/spend/WoW
 *      are used as-is. The audit's `rankBasis` config picks which basis to trust.
 *   4. Campaign budgets may be REAL small per-day caps that bind, or $100k
 *      "never binds" ceilings. When they bind, utilization (weekly spend/7 vs
 *      daily budget) is a live lever; when they don't, the ROAS target is.
 *   5. Paths use the /v1 prefix.
 *   6. On /ads/creatives, `date_range` filters `date_posted`, NOT a perf window —
 *      pass it only for the "new supply this week" view; omit it for the roster.
 *
 * Read-only.
 */

export const CRUVA_BASE_URL = "https://api.cruva.com/v1";
export const CRUVA_TIMEOUT_MS = 30_000;
/** Gap between serialized roster-count calls — keeps the burst under ~3 r/s. */
export const ROSTER_COUNT_GAP_MS = 400;

export type Fetcher = typeof fetch;

/** Both the correct and the (live) misspelled benched status → treat as benched. */
export const BENCHED_STATUSES = ["NOT_DELIVERING", "NOT_DELIVERYING"] as const;

// --------------------------------------------------------------------------- //
// Types
// --------------------------------------------------------------------------- //

export interface DateRange {
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
}

/** Shop-level GMV Max totals for the window, with the prior equal-length window. */
export interface ShopAdTotals {
  ad_spend: number;
  ad_revenue: number;
  ad_roi: number;
  prev: { ad_spend: number; ad_revenue: number; ad_roi: number };
}

export interface GmvMaxCampaign {
  campaign_id: string;
  campaign_name: string;
  operation_status: string; // ENABLE | DISABLE
  budget: number | null; // daily budget ($/day) — may or may not bind (re-probe)
  roas_target: number | null;
  schedule_start_time: string | null;
  schedule_end_time: string | null;
  item_group_ids: string; // comma-joined product ids this campaign targets
  ad_spend: number;
  ad_revenue: number;
  ad_roi: number;
  orders: number;
  cost_per_order: number;
}

export interface CampaignsResult {
  totals: ShopAdTotals;
  campaigns: GmvMaxCampaign[];
  total_count: number;
}

export interface GmvMaxCreative {
  video_id: string;
  product_id: string | null;
  status: string;
  date_posted: string | null;
  ad_spend: number;
  gross_revenue: number; // may be capped at creative level — see quirk #3
  roi: number; // may be unreliable at creative level — see quirk #3
  cpa: number | null;
  cost_per_order: number | null; // the clean efficiency metric when revenue is capped
  orders: number;
  impressions: number;
  clicks: number;
  click_rate: number | null; // normalized to percent at ingestion
  ad_click_rate: number | null; // normalized to percent at ingestion
  conversion_rate: number | null; // normalized to percent at ingestion
  view_rate_2s: number | null; // raw ratio — hook survival (feeds holdRatio only)
  view_rate_6s: number | null; // raw ratio — hold survival (feeds holdRatio only)
  view_count: number;
  handle: string;
  title: string | null;
  url: string | null;
  video_link: string | null;
}

export interface CreativesResult {
  creatives: GmvMaxCreative[];
  total_count: number;
  available_statuses: string[];
}

/** One campaign's week-over-week deltas (current window joined to prior). */
export interface CampaignWoW {
  campaign: GmvMaxCampaign;
  prev: GmvMaxCampaign | null;
  dSpend: number | null;
  dRevenue: number | null;
  dOrders: number | null;
  dCpo: number | null;
  /** Share of the shop-wide spend change attributable to this campaign, 0–1. */
  spendChangeShare: number | null;
}

// --------------------------------------------------------------------------- //
// HTTP
// --------------------------------------------------------------------------- //

export interface ClientConfig {
  apiKey: string;
  /** Cruva internal shop id (NOT the TikTok shop code). Required. */
  shopId: string;
  fetcher?: Fetcher;
}

/** LOCAL PATCH (2026-09-03) — backport candidate. Cruva enforces a
 *  per-second burst limit (~3 r/s); a 429 here is transient, not fatal. The
 *  upstream engine had no retry, so a burst of roster-count calls aborted the
 *  whole run on a live `scale`-plan shop. Honors Retry-After, else 1s/2s/4s. */
const RATE_LIMIT_BACKOFF_MS = [1_000, 2_000, 4_000];

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function post(cfg: ClientConfig, path: string, body: unknown): Promise<any> {
  if (!cfg.shopId) throw new Error("cruva-gmvmax: shopId is required (cruva_shop_id in configs/gmv-max-weekly-audit.json)");
  const fetcher = cfg.fetcher ?? fetch;
  let res!: Awaited<ReturnType<Fetcher>>;
  let text = "";
  for (let attempt = 0; ; attempt++) {
    res = await fetcher(`${CRUVA_BASE_URL}${path}`, {
      method: "POST",
      headers: {
        "x-api-key": cfg.apiKey,
        "x-shop-id": cfg.shopId,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(CRUVA_TIMEOUT_MS),
    });
    text = await res.text();
    if (res.status !== 429 || attempt >= RATE_LIMIT_BACKOFF_MS.length) break;
    const retryAfter = Number(res.headers?.get?.("retry-after"));
    await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1_000 : RATE_LIMIT_BACKOFF_MS[attempt] ?? 4_000);
  }
  if (!res.ok) {
    throw new Error(`Cruva ${path} HTTP ${res.status} ${res.statusText}: ${text.slice(0, 400)}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Cruva ${path} returned non-JSON: ${text.slice(0, 200)}`);
  }
}

// --------------------------------------------------------------------------- //
// Endpoints
// --------------------------------------------------------------------------- //

import { requireKeys } from "./api-guard.ts";

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

// The CPO ranker (the pause/scale/replace matrix) lives or dies on these three
// fields — a rename doesn't error, it silently misclassifies every creative.
// Check the raw row shape once per response, not per-row (cheap, catches a
// full-response rename without penalizing legitimate per-row nulls).
const CREATIVE_RANKER_KEYS = ["ad_spend", "orders", "cost_per_order"] as const;
const numOrNull = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v.length ? v : null);

function normCampaign(r: any): GmvMaxCampaign {
  return {
    campaign_id: str(r.campaign_id),
    campaign_name: str(r.campaign_name),
    operation_status: str(r.operation_status),
    budget: numOrNull(r.budget),
    roas_target: numOrNull(r.roas_target),
    schedule_start_time: strOrNull(r.schedule_start_time),
    schedule_end_time: strOrNull(r.schedule_end_time),
    item_group_ids: str(r.item_group_ids),
    ad_spend: num(r.ad_spend),
    ad_revenue: num(r.ad_revenue),
    ad_roi: num(r.ad_roi),
    orders: num(r.orders),
    cost_per_order: num(r.cost_per_order),
  };
}

/** Pull all GMV Max campaigns for a window (single page — most shops have <100). */
export async function fetchCampaigns(cfg: ClientConfig, window: DateRange): Promise<CampaignsResult> {
  const json = await post(cfg, "/ads/campaigns", {
    date_range: window,
    page: 1,
    page_size: 100,
    sort_by: "ad_spend",
    sort_direction: "DESC",
  });
  // `campaigns: []` is legitimate (a shop running no GMV Max). `data` or
  // `campaigns` ABSENT is drift — `?? {}`/`?? []` would report zero spend for a
  // shop that may be spending heavily.
  requireKeys(json && typeof json === "object" ? json : {}, ["data"], "POST /ads/campaigns envelope");
  const d = requireKeys(json.data ?? {}, ["campaigns"], "POST /ads/campaigns data");
  const t = d.totals ?? {};
  const prev = t.prev ?? {};
  const rawCampaigns: any[] = Array.isArray(d.campaigns) ? d.campaigns : [];
  if (rawCampaigns.length) {
    requireKeys(rawCampaigns[0], CREATIVE_RANKER_KEYS, "POST /ads/campaigns (spend/orders/CPO fields)");
  }
  return {
    totals: {
      ad_spend: num(t.ad_spend),
      ad_revenue: num(t.ad_revenue),
      ad_roi: num(t.ad_roi),
      prev: { ad_spend: num(prev.ad_spend), ad_revenue: num(prev.ad_revenue), ad_roi: num(prev.ad_roi) },
    },
    campaigns: rawCampaigns.map(normCampaign),
    total_count: num(d.total_count),
  };
}

/**
 * Per-campaign WoW: pull current + prior windows, join by campaign_id.
 * The shop-wide spend change is used to attribute each campaign's share of it —
 * this is the "which campaign moved" spine of the report.
 */
export async function fetchCampaignsWoW(
  cfg: ClientConfig,
  cur: DateRange,
  prev: DateRange,
): Promise<{ current: CampaignsResult; prior: CampaignsResult; rows: CampaignWoW[] }> {
  const [current, prior] = await Promise.all([fetchCampaigns(cfg, cur), fetchCampaigns(cfg, prev)]);
  const priorById = new Map(prior.campaigns.map((c) => [c.campaign_id, c]));
  const shopSpendChange = current.totals.ad_spend - current.totals.prev.ad_spend;
  const rows: CampaignWoW[] = current.campaigns.map((c) => {
    const p = priorById.get(c.campaign_id) ?? null;
    const dSpend = p ? c.ad_spend - p.ad_spend : null;
    return {
      campaign: c,
      prev: p,
      dSpend,
      dRevenue: p ? c.ad_revenue - p.ad_revenue : null,
      dOrders: p ? c.orders - p.orders : null,
      dCpo: p ? c.cost_per_order - p.cost_per_order : null,
      spendChangeShare: dSpend !== null && shopSpendChange !== 0 ? dSpend / shopSpendChange : null,
    };
  });
  rows.sort((a, b) => Math.abs(b.dSpend ?? 0) - Math.abs(a.dSpend ?? 0));
  return { current, prior, rows };
}

function normCreative(r: any): GmvMaxCreative {
  return {
    video_id: str(r.video_id),
    product_id: strOrNull(r.product_id),
    status: str(r.status),
    date_posted: strOrNull(r.date_posted),
    ad_spend: num(r.ad_spend),
    gross_revenue: num(r.gross_revenue),
    roi: num(r.roi),
    cpa: numOrNull(r.cpa),
    cost_per_order: numOrNull(r.cost_per_order),
    orders: num(r.orders),
    impressions: num(r.impressions),
    clicks: num(r.clicks),
    // Normalize ratios (0–1) to percent at ingestion; percents pass through.
    click_rate: normalizeRatePct(numOrNull(r.click_rate)),
    ad_click_rate: normalizeRatePct(numOrNull(r.ad_click_rate)),
    conversion_rate: normalizeRatePct(numOrNull(r.conversion_rate)),
    view_rate_2s: numOrNull(r.view_rate_2s),
    view_rate_6s: numOrNull(r.view_rate_6s),
    view_count: num(r.view_count),
    handle: str(r.handle),
    title: strOrNull(r.title),
    url: strOrNull(r.url),
    video_link: strOrNull(r.video_link),
  };
}

export interface CreativesQuery {
  statuses?: string[];
  dateRange?: DateRange; // filters date_posted — supply view only
  productIds?: string[];
  videoIds?: string[];
  sortBy?: string; // ad_spend | gross_revenue | roi | cpa | orders | cost_per_order | ...
  sortDirection?: "ASC" | "DESC";
  page?: number;
  pageSize?: number; // max 1000
}

export async function fetchCreatives(cfg: ClientConfig, q: CreativesQuery = {}): Promise<CreativesResult> {
  const body: Record<string, unknown> = {
    // paging-ok: one fixed page. No caller passes `page`; each asks for the top 1 to 50 creatives of one sort.
    page: q.page ?? 1,
    page_size: q.pageSize ?? 50,
    sort_by: q.sortBy ?? "ad_spend",
    sort_direction: q.sortDirection ?? "DESC",
  };
  if (q.dateRange) body.date_range = q.dateRange;
  if (q.statuses) body.statuses = q.statuses;
  if (q.productIds) body.product_ids = q.productIds;
  if (q.videoIds) body.video_ids = q.videoIds;
  const json = await post(cfg, "/ads/creatives", body);
  // `creatives: []` is legitimate (an empty status bucket — fetchRosterCounts
  // relies on exactly that). Absent keys are drift.
  //
  // `total_count` and `available_statuses` are asserted on the ENVELOPE, not
  // via the row guard below: fetchRosterCounts calls this with page_size 1 and
  // reads only those two fields, so on an empty bucket the row guard never
  // fires and a renamed `total_count` would silently zero every roster count.
  requireKeys(json && typeof json === "object" ? json : {}, ["data"], "POST /ads/creatives envelope");
  const d = requireKeys(
    json.data ?? {},
    ["creatives", "total_count", "available_statuses"],
    "POST /ads/creatives data"
  );
  const rawCreatives: any[] = Array.isArray(d.creatives) ? d.creatives : [];
  if (rawCreatives.length) {
    requireKeys(rawCreatives[0], CREATIVE_RANKER_KEYS, "POST /ads/creatives (CPO ranker fields)");
  }
  return {
    creatives: rawCreatives.map(normCreative),
    total_count: num(d.total_count),
    available_statuses: Array.isArray(d.available_statuses) ? d.available_statuses : [],
  };
}

/**
 * Roster-wide count per status (no date_range → whole active roster, not just
 * this week's posts). One page_size=1 call per status. Returns counts keyed by
 * status plus the API's echoed available_statuses.
 */
export async function fetchRosterCounts(
  cfg: ClientConfig,
  statuses: string[],
): Promise<{ counts: Record<string, number>; available: string[]; total: number }> {
  // LOCAL PATCH (2026-09-03) — backport candidate. Was Promise.all over
  // every status, which bursts past Cruva's ~3 r/s limit and 429s the whole run.
  // These are page_size=1 count calls, so serializing costs seconds, not minutes.
  const results: (readonly [string, Awaited<ReturnType<typeof fetchCreatives>>])[] = [];
  for (const st of statuses) {
    results.push([st, await fetchCreatives(cfg, { statuses: [st], pageSize: 1 })] as const);
    await sleep(ROSTER_COUNT_GAP_MS);
  }
  const all = await fetchCreatives(cfg, { pageSize: 1 });
  const counts: Record<string, number> = {};
  let available: string[] = all.available_statuses;
  for (const [st, r] of results) {
    counts[st] = r.total_count;
    if (r.available_statuses.length) available = r.available_statuses;
  }
  return { counts, available, total: all.total_count };
}

// --------------------------------------------------------------------------- //
// Helpers
// --------------------------------------------------------------------------- //

/** True if a status string represents a benched creative (either spelling). */
export function isBenched(status: string): boolean {
  return (BENCHED_STATUSES as readonly string[]).includes(status);
}

/**
 * Normalize a rate that may be a percent (0–100) or a ratio (0–1) to a percent.
 * Heuristic: values in (0,1] are treated as ratios and scaled ×100. (A genuine
 * 1% arrives as 0.01 on ratio shops and as 1 on percent shops — both → ~1.)
 */
export function normalizeRatePct(v: number | null): number | null {
  if (v === null) return null;
  return v > 0 && v <= 1 ? v * 100 : v;
}

/** Retention past the hook: view_rate_6s ÷ view_rate_2s (both same scale). */
export function holdRatio(c: GmvMaxCreative): number | null {
  const v2 = c.view_rate_2s;
  const v6 = c.view_rate_6s;
  if (v2 === null || v6 === null || v2 <= 0) return null;
  return v6 / v2;
}

/**
 * Anchor to the last COMPLETE Sun–Sat week and the prior week.
 * Never hardcode the year. `now` injectable for tests.
 */
export function anchorWeek(now: Date = new Date()): { current: DateRange; prior: DateRange } {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dow = d.getUTCDay(); // 0=Sun … 6=Sat
  const lastSat = new Date(d);
  lastSat.setUTCDate(d.getUTCDate() - ((dow + 1) % 7));
  if (dow === 6) lastSat.setUTCDate(d.getUTCDate() - 7);
  const curFrom = new Date(lastSat);
  curFrom.setUTCDate(lastSat.getUTCDate() - 6);
  const priorTo = new Date(curFrom);
  priorTo.setUTCDate(curFrom.getUTCDate() - 1);
  const priorFrom = new Date(priorTo);
  priorFrom.setUTCDate(priorTo.getUTCDate() - 6);
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  return {
    current: { from: iso(curFrom), to: iso(lastSat) },
    prior: { from: iso(priorFrom), to: iso(priorTo) },
  };
}

/**
 * Load the Cruva API key from env. Defaults to the repo-standard CRUVA_API_KEY;
 * pass a namespaced var (e.g. <CLIENT>_CRUVA_API_KEY) to run against a specific
 * client's key without exporting it globally.
 */
export function loadApiKey(envVar = "CRUVA_API_KEY"): string {
  const v = (globalThis as any).Bun?.env?.[envVar] ?? process.env[envVar];
  if (!v) throw new Error(`${envVar} not set (put it in .env or pass --api-key-env <VAR>)`);
  return v;
}
