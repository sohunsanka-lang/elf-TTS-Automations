/**
 * The run record: markdown, committed to clients/<client>/reports/ One table
 * per decision so a reviewer can check every approval against the rules.
 */

import type { Config, DecidedRow, Plan } from "./types.ts";

export type Mode = "dry-run" | "applied";

export interface WriteResult {
  approved: number;
  ignored: number;
}

const usd = (n: number | null) => (n == null ? "n/a (not returned)" : `$${Math.round(n).toLocaleString("en-US")}`);
const cell = (s: string | null | undefined) => (s ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();

function product(d: DecidedRow): string {
  const name = d.row.product_info?.product_name ?? d.row.sampled_product;
  const short = name.length > 48 ? `${name.slice(0, 45)}...` : name;
  return cell(d.row.sku_desc ? `${short} (${d.row.sku_desc})` : short);
}

function last(d: DecidedRow): string {
  if (!d.lastApproval) return "none";
  return `${d.lastApproval.date}${d.lastApproval.approximate ? " (est.)" : ""} ${d.lastApproval.status}`;
}

function table(rows: DecidedRow[], withLast: boolean): string[] {
  const head = withLast
    ? ["| handle | L30 GMV | source | product | last approval | apply_id |", "|---|---:|---|---|---|---|"]
    : ["| handle | L30 GMV | source | product | apply_id |", "|---|---:|---|---|---|"];
  const body = rows.map((d) =>
    withLast
      ? `| @${cell(d.row.handle)} | ${usd(d.row.med_gmv_revenue)} | ${cell(d.row.source) || "n/a"} | ${product(d)} | ${last(d)} | ${d.row.apply_id} |`
      : `| @${cell(d.row.handle)} | ${usd(d.row.med_gmv_revenue)} | ${cell(d.row.source) || "n/a"} | ${product(d)} | ${d.row.apply_id} |`,
  );
  return [...head, ...body];
}

const SKIP_WHY: Record<string, string> = {
  exempt: "on the exempt list",
  gmv_missing: "L30 GMV not returned",
  history_too_large: "handle matches too many sample rows to check the 6-month history; check by hand",
  handle_missing: "no handle returned, so the 6-month history can't be checked; check by hand",
};

const byGmv = (a: DecidedRow, b: DecidedRow) => (b.row.med_gmv_revenue ?? -1) - (a.row.med_gmv_revenue ?? -1);

export function render(plan: Plan, cfg: Config, mode: Mode, opts: { alreadyIgnored: number; result?: WriteResult; truncated?: { total: number | null; fetched: number } | null }): string {
  const pick = (reason: DecidedRow["reason"]) => plan.rows.filter((d) => d.reason === reason).sort(byGmv);
  const approve = plan.rows.filter((d) => d.decision === "approve").sort(byGmv);
  const cooldown = pick("cooldown");
  const onePer = pick("one_per_creator");
  const under = pick("under_threshold");
  const skipped = plan.rows.filter((d) => d.decision === "skip").sort(byGmv);
  const tc = under.filter((d) => d.row.source === "TC").length;

  const verb = mode === "applied" ? "" : " (planned, nothing written)";
  const out: string[] = [
    `# ${cfg.brand} sample approval, ${plan.today}`,
    "",
    `Mode: **${mode}**. Rules: approve one request per creator at ${usd(cfg.threshold_l30_gmv)}+ L30 GMV (platform-wide, the tier basis) with no approval since ${plan.cutoff} (${cfg.cooldown_days} days); ignore the rest. Ignore is reversible and sends nothing to the creator.`,
    "",
    `- Queue: ${plan.rows.length} To Review requests${opts.alreadyIgnored ? ` (+${opts.alreadyIgnored} already ignored, untouched)` : ""}`,
    `- Approve${verb}: **${approve.length}**`,
    `- Ignore${verb}: **${plan.ignoreIds.length}** (${under.length} under ${usd(cfg.threshold_l30_gmv)}, of which ${tc} came from a target collab invite; ${cooldown.length} in cooldown; ${onePer.length} extra requests from approved creators)`,
    `- Left for a human: ${skipped.length}`,
  ];
  if (opts.truncated) {
    out.push(`- Queue over 1,000 (${opts.truncated.total ?? "unknown"} total): this run decided ${opts.truncated.fetched}, covering every request at or over ${usd(cfg.threshold_l30_gmv)} plus the first 1,000. The rest are handled on the next runs.`);
  }
  if (opts.result) {
    out.push(`- Cruva confirmed: ${opts.result.approved} approved, ${opts.result.ignored} ignored`);
  }
  out.push("", `## Approve (${approve.length})`, "", ...(approve.length ? table(approve, true) : ["None."]));
  const neverPosted = approve.filter((d) => d.lastApproval?.status.trim().toLowerCase() === "overdue");
  if (neverPosted.length) {
    out.push(
      "",
      `Prior sample never posted (last request Overdue), approved because it is outside the ${cfg.cooldown_days}-day window: ${neverPosted.map((d) => `@${cell(d.row.handle)}`).join(", ")}. Add to exempt_handles to hold them back.`,
    );
  }
  out.push("", `## Ignore: cooldown (${cooldown.length})`, "", ...(cooldown.length ? table(cooldown, true) : ["None."]));
  if (cooldown.some((d) => d.lastApproval?.approximate)) {
    out.push("", "(est.) = the history row has no approval date (imported from before the shop's tracking began); the date shown is the latest it could have been.");
  }
  out.push("", `## Ignore: extra requests from approved creators (${onePer.length})`, "", ...(onePer.length ? table(onePer, false) : ["None."]));
  out.push("", `## Left for a human (${skipped.length})`, "");
  out.push(...(skipped.length ? skipped.map((d) => `- @${cell(d.row.handle)}: ${SKIP_WHY[d.reason] ?? d.reason} (${d.row.apply_id})`) : ["None."]));
  out.push("", `## Ignore: under ${usd(cfg.threshold_l30_gmv)} L30 (${under.length})`, "", ...(under.length ? table(under, false) : ["None."]));
  out.push("");
  return out.join("\n");
}
