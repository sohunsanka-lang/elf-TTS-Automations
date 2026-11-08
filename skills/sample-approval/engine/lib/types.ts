/**
 * Shapes for /sample-approval. `SampleRow` is the subset of a
 * `POST /affiliate/samples/list` row the rules read (probed 2026-10-03 on a
 * production shop; see reference/cruva/CHANGELOG.md).
 */

export interface SampleRow {
  apply_id: string;
  creator_id: string;
  handle: string;
  status: string;
  /** Request time, ISO without zone (UTC). */
  timestamp: string;
  /** Platform-wide affiliate GMV over the last 30 days (the tier basis). NOT this shop's GMV. */
  med_gmv_revenue: number | null;
  sampled_product: string;
  source: string | null;
  sample_approved: string | null;
  sample_shipped: string | null;
  sample_received: string | null;
  sample_posted: string | null;
  ignore?: boolean;
  hidden?: boolean;
  expire_date?: string | null;
  sku_desc?: string | null;
  shop_gmv?: number | null;
  product_info?: { product_id?: string; product_name?: string; units_sold?: number } | null;
}

export interface Config {
  brand: string;
  cruva_shop_id: string;
  /** Approve only creators at or above this platform-wide L30 GMV (USD). */
  threshold_l30_gmv: number;
  /** No second approval inside this many days of the creator's last one. */
  cooldown_days: number;
  /** Abort the whole run, before any write, if more approvals than this are planned. */
  max_approves_per_run: number;
  /** Handles the automation never touches (left in the queue for a human). */
  exempt_handles: string[];
  /** Master switch. Writes need this true AND the --apply flag. */
  apply: boolean;
  /** IANA timezone that defines "today" and the cooldown cutoff, e.g. "America/Los_Angeles". */
  timezone: string;
}

export type Decision = "approve" | "ignore" | "skip";

export type Reason =
  | "eligible"
  | "under_threshold"
  | "cooldown"
  | "one_per_creator"
  | "exempt"
  | "gmv_missing"
  | "history_too_large"
  | "handle_missing";

export interface LastApproval {
  /** YYYY-MM-DD */
  date: string;
  /** True when the row had no sample_approved and the date is an upper-bound estimate. */
  approximate: boolean;
  status: string;
}

export interface DecidedRow {
  row: SampleRow;
  decision: Decision;
  reason: Reason;
  lastApproval: LastApproval | null;
}

export interface Plan {
  today: string;
  cutoff: string;
  rows: DecidedRow[];
  approveIds: string[];
  ignoreIds: string[];
}
