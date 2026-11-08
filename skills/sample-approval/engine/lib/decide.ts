/**
 * The approval rules, as one pure function. No I/O: the caller hands in the
 * pending queue and each candidate creator's sample history.
 *
 * Rules (the client's agreed guardrails; defaults from the first deployment, 2026-10-03), in order, per request:
 *   1. exempt handle                                → skip    (a human handles it)
 *   2. L30 GMV missing                              → skip    (never read missing as $0)
 *   2b. history could not be fetched (handle too short) → skip
 *   3. L30 GMV < threshold                          → ignore  (under_threshold)
 *   4. an approval inside the cooldown window       → ignore  (cooldown)
 *   5. otherwise one request per creator is approved (highest-selling product);
 *      that creator's other requests               → ignore  (one_per_creator)
 * Then: more approvals than max_approves_per_run → throw before anything is written.
 *
 * "Ignore" is Cruva's reversible Ignore (nothing reaches the creator), never a
 * TikTok rejection.
 */

import type { Config, DecidedRow, LastApproval, Plan, SampleRow } from "./types.ts";

/** Statuses a request only reaches after it was approved (title case on the wire). */
export const APPROVED_STATUSES = new Set(
  ["ready to ship", "shipped", "content pending", "posted", "overdue", "delivered", "approved"],
);

/** A dateless approval is assumed to have happened at most this long after the
 *  request. Approval is only possible while a request is To Review, and every
 *  To Review request expires 7 days after it is made (all 106 on 2026-10-03);
 *  the slowest of 316 dated approvals (Sep 2026) came 6.9 days after its
 *  request. 14 days is twice that bound. */
export const UNDATED_APPROVAL_MARGIN_DAYS = 14;

const DAY_MS = 86_400_000;

export function isoDay(ts: string): string {
  const d = new Date(ts.endsWith("Z") || /[+-]\d\d:?\d\d$/.test(ts) ? ts : `${ts}Z`);
  if (Number.isNaN(d.getTime())) throw new Error(`sample-approval: unparseable date "${ts}"`);
  return d.toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/**
 * When was this history row approved, if ever?
 *
 * The STATUS decides whether a row was approved; `sample_approved` is never trusted on its own
 * (defensive: on the first production shop it only appeared on post-approval statuses and some
 * Canceled rows, measured 2026-10-03). A row counts when its status is post-approval, or when it
 * is Canceled after the product actually went out (shipped or received; on that shop 161 of 174
 * stamped Canceled rows had shipped, measured 2026-10-03).
 * A cancel before shipping is not a sample given. Rows imported from before a shop joined Cruva can carry a post-approval
 * status with no `sample_approved`; for those the estimate is the LATEST the approval could have
 * been (the earliest later milestone, else request + margin), so the cooldown errs toward ignoring
 * rather than double-sampling.
 */
export function approvalOf(row: SampleRow): LastApproval | null {
  const status = row.status.trim().toLowerCase();
  if (status === "canceled" || status === "cancelled") {
    const out = [row.sample_shipped, row.sample_received].filter((v): v is string => !!v).map(isoDay).sort();
    if (!out.length) return null;
    return row.sample_approved
      ? { date: isoDay(row.sample_approved), approximate: false, status: row.status }
      : { date: out[0]!, approximate: true, status: row.status };
  }
  if (!APPROVED_STATUSES.has(status)) return null;
  if (row.sample_approved) {
    return { date: isoDay(row.sample_approved), approximate: false, status: row.status };
  }
  const later = [row.sample_shipped, row.sample_received, row.sample_posted]
    .filter((v): v is string => !!v)
    .map(isoDay)
    .sort();
  const date = later[0] ?? addDays(isoDay(row.timestamp), UNDATED_APPROVAL_MARGIN_DAYS);
  return { date, approximate: true, status: row.status };
}

/** Latest approval among a creator's history rows (exact creator_id match only). */
export function lastApprovalFor(creatorId: string, history: SampleRow[]): LastApproval | null {
  let best: LastApproval | null = null;
  for (const h of history) {
    if (h.creator_id !== creatorId) continue;
    const a = approvalOf(h);
    if (a && (!best || a.date > best.date)) best = a;
  }
  return best;
}

function hasGmv(row: SampleRow): row is SampleRow & { med_gmv_revenue: number } {
  return typeof row.med_gmv_revenue === "number" && Number.isFinite(row.med_gmv_revenue);
}

/** Creators whose history the caller must fetch before calling decide(). */
export function candidateCreators(pending: SampleRow[], cfg: Config): Map<string, string> {
  const exempt = new Set(cfg.exempt_handles.map((h) => h.toLowerCase().replace(/^@/, "")));
  const out = new Map<string, string>(); // creator_id → handle
  for (const r of pending) {
    if (exempt.has(r.handle.toLowerCase())) continue;
    if (!r.handle) continue; // no handle → no history query; decide() leaves it for a human
    if (hasGmv(r) && r.med_gmv_revenue >= cfg.threshold_l30_gmv) out.set(r.creator_id, r.handle);
  }
  return out;
}

/** Sort key for "which request wins": best seller, then oldest request, then id. */
function preferred(a: SampleRow, b: SampleRow): number {
  const ua = a.product_info?.units_sold ?? -1;
  const ub = b.product_info?.units_sold ?? -1;
  if (ua !== ub) return ub - ua;
  if (a.timestamp !== b.timestamp) return a.timestamp < b.timestamp ? -1 : 1;
  return a.apply_id < b.apply_id ? -1 : a.apply_id > b.apply_id ? 1 : 0;
}

export function decide(
  pending: SampleRow[],
  history: Map<string, SampleRow[] | null>,
  cfg: Config,
  today: string,
): Plan {
  const cutoff = addDays(today, -cfg.cooldown_days);
  const exempt = new Set(cfg.exempt_handles.map((h) => h.toLowerCase().replace(/^@/, "")));

  const seen = new Set<string>();
  for (const r of pending) {
    if (seen.has(r.apply_id)) throw new Error(`sample-approval: duplicate apply_id ${r.apply_id} in the queue`);
    seen.add(r.apply_id);
  }

  const out: DecidedRow[] = [];
  const eligibleByCreator = new Map<string, SampleRow[]>();
  const lastByCreator = new Map<string, LastApproval | null>();

  for (const row of pending) {
    if (exempt.has(row.handle.toLowerCase())) {
      out.push({ row, decision: "skip", reason: "exempt", lastApproval: null });
      continue;
    }
    if (!hasGmv(row)) {
      out.push({ row, decision: "skip", reason: "gmv_missing", lastApproval: null });
      continue;
    }
    if (history.has(row.creator_id) && history.get(row.creator_id) === null) {
      // History could not be checked for this creator: every request of theirs waits for a human.
      out.push({ row, decision: "skip", reason: "history_too_large", lastApproval: null });
      continue;
    }
    if (row.med_gmv_revenue < cfg.threshold_l30_gmv) {
      out.push({ row, decision: "ignore", reason: "under_threshold", lastApproval: null });
      continue;
    }
    if (!row.handle && !history.has(row.creator_id)) {
      out.push({ row, decision: "skip", reason: "handle_missing", lastApproval: null });
      continue;
    }
    if (!history.has(row.creator_id)) throw new Error(`sample-approval: no history fetched for candidate @${row.handle} (${row.creator_id})`);
    const hist = history.get(row.creator_id) ?? null;
    if (hist === null) {
      out.push({ row, decision: "skip", reason: "history_too_large", lastApproval: null });
      continue;
    }
    if (!lastByCreator.has(row.creator_id)) lastByCreator.set(row.creator_id, lastApprovalFor(row.creator_id, hist));
    const last = lastByCreator.get(row.creator_id) ?? null;
    if (last && last.date >= cutoff) {
      out.push({ row, decision: "ignore", reason: "cooldown", lastApproval: last });
      continue;
    }
    const list = eligibleByCreator.get(row.creator_id) ?? [];
    list.push(row);
    eligibleByCreator.set(row.creator_id, list);
  }

  for (const [creatorId, rows] of eligibleByCreator) {
    const last = lastByCreator.get(creatorId) ?? null;
    const [winner, ...rest] = [...rows].sort(preferred);
    out.push({ row: winner!, decision: "approve", reason: "eligible", lastApproval: last });
    for (const r of rest) out.push({ row: r, decision: "ignore", reason: "one_per_creator", lastApproval: last });
  }

  const approveIds = out.filter((d) => d.decision === "approve").map((d) => d.row.apply_id);
  const ignoreIds = out.filter((d) => d.decision === "ignore").map((d) => d.row.apply_id);

  if (approveIds.length > cfg.max_approves_per_run) {
    throw new Error(
      `sample-approval: ${approveIds.length} approvals planned, over max_approves_per_run=${cfg.max_approves_per_run}. Nothing was written. Review the queue by hand or raise the cap.`,
    );
  }
  if (out.length !== pending.length) throw new Error("sample-approval: internal error, a request was dropped");

  return { today, cutoff, rows: out, approveIds, ignoreIds };
}
