#!/usr/bin/env bun
/**
 * /sample-approval engine: entrypoint.
 *
 * Usage (from the repo root, or anywhere; paths derive from --config):
 *   bun <engine>/sample-approval.ts --config clients/<client>/configs/sample-approval.json            # dry run
 *   bun <engine>/sample-approval.ts --config clients/<client>/configs/sample-approval.json --apply    # writes, only if config apply:true
 *
 * Flags: --config <path> (required) · --api-key-env <VAR> (default CRUVA_API_KEY) ·
 *        --today YYYY-MM-DD (default: today in the config's timezone) · --apply.
 *
 * Pull the To Review queue → for every creator at/over the GMV threshold, sweep dated approvals in
 * the cooldown window + the handle history → decide() → (apply) approve, then ignore → write:
 *   clients/<client>/reports/sample-approval-<date>[-dryrun|-FAILED].md   committed run record
 *   clients/<client>/deliverables/sample-approval-<date>-<mode>.inputs.json  raw pulled rows
 *   clients/<client>/deliverables/sample-approval-<date>-<mode>.run.json     run record (lib/run-record.ts)
 * and, when SLACK_WEBHOOK_URL is set, one line with the approved count.
 *
 * Dependency policy (SKILL.md "Dependencies"), enforced before any pull: --config and the API key
 * are required and stop the run by name; SLACK_WEBHOOK_URL is optional (absent = no post).
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { approve, fetchApprovalsBetween, fetchHistory, fetchPending, ignore, PartialWriteError, type Client } from "./lib/cruva.ts";
import { addDays, candidateCreators, decide } from "./lib/decide.ts";
import { render, type WriteResult } from "./lib/render.ts";
import { countText, postSlack } from "./lib/slack.ts";
import { buildRunRecord, engineCommit, writeInputsSnapshot, writeRunRecord, type Degraded } from "./lib/run-record.ts";
import type { PendingQueue } from "./lib/cruva.ts";
import type { Config, Plan, SampleRow } from "./lib/types.ts";

/** Link back to the GitHub Actions run when there is one. */
const RUN_URL = process.env.GITHUB_RUN_ID
  ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
  : undefined;
const GAP_MS = 400;

export function loadConfig(path: string): Config {
  const c = JSON.parse(readFileSync(path, "utf8"));
  const need: [keyof Config, string][] = [
    ["brand", "string"],
    ["cruva_shop_id", "string"],
    ["threshold_l30_gmv", "number"],
    ["cooldown_days", "number"],
    ["max_approves_per_run", "number"],
    ["apply", "boolean"],
    ["timezone", "string"],
  ];
  for (const [k, t] of need) {
    if (typeof c[k] !== t) throw new Error(`${path}: "${k}" must be a ${t}`);
  }
  if (!Array.isArray(c.exempt_handles)) throw new Error(`${path}: "exempt_handles" must be an array`);
  if (!Number.isFinite(c.threshold_l30_gmv) || c.threshold_l30_gmv <= 0) {
    throw new Error(`${path}: "threshold_l30_gmv" must be a finite number > 0`);
  }
  if (!Number.isInteger(c.cooldown_days) || c.cooldown_days <= 0) {
    throw new Error(`${path}: "cooldown_days" must be a whole number > 0`);
  }
  if (!Number.isInteger(c.max_approves_per_run) || c.max_approves_per_run < 0) {
    throw new Error(`${path}: "max_approves_per_run" must be a whole number >= 0`);
  }
  if (!c.exempt_handles.every((h: unknown) => typeof h === "string")) {
    throw new Error(`${path}: "exempt_handles" must be a list of handles`);
  }
  if (!/^[0-9a-f]{24}$/.test(c.cruva_shop_id)) {
    throw new Error(`${path}: "cruva_shop_id" must be Cruva's 24-hex internal shop id (dashboard → shop → View Info), got "${c.cruva_shop_id}"`);
  }
  todayIn(c.timezone); // throws RangeError on an unknown IANA zone
  return c as Config;
}

/** Today's date (YYYY-MM-DD) in an IANA timezone, e.g. "America/Los_Angeles". */
export function todayIn(timezone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(now);
}

export interface RunResult {
  plan: Plan;
  alreadyIgnored: number;
  wrote: boolean;
  /** True once a Cruva write call was actually sent (false for an apply run with nothing to do). */
  attempted?: boolean;
  result?: WriteResult;
  error?: Error;
  /** Set when the queue passed the 1,000-row paging cap (see fetchPending). */
  truncated: PendingQueue["truncated"];
  /** The raw rows the decisions were made from, for the inputs snapshot. */
  inputs: { pulledAt: string; pending: SampleRow[]; history: Record<string, SampleRow[] | null> };
}

/** Everything except file output; `client` is injectable so tests run with no network. */
export async function runOnce(
  client: Client,
  cfg: Config,
  today: string,
  wantApply: boolean,
): Promise<RunResult> {
  const sleep = client.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const pulledAt = new Date().toISOString();
  const { pending, alreadyIgnored, truncated } = await fetchPending(client, cfg.threshold_l30_gmv);

  const candidates = candidateCreators(pending, cfg);
  const history = new Map<string, SampleRow[] | null>();
  if (candidates.size) {
    // Dated approvals in the window, found by creator_id whatever their handle is now.
    const swept = await fetchApprovalsBetween(client, addDays(today, -cfg.cooldown_days), today);
    for (const [creatorId, handle] of candidates) {
      // The handle query adds undated (pre-Cruva) approvals the sweep cannot see.
      const byHandle = await fetchHistory(client, handle, creatorId);
      await sleep(GAP_MS);
      if (byHandle === null) {
        history.set(creatorId, null); // undated history unknowable → left for a human
        continue;
      }
      const merged = new Map<string, SampleRow>();
      for (const r of [...byHandle, ...swept.filter((x) => x.creator_id === creatorId)]) merged.set(r.apply_id, r);
      history.set(creatorId, [...merged.values()]);
    }
  }

  const plan = decide(pending, history, cfg, today);
  const inputs = { pulledAt, pending, history: Object.fromEntries(history) };
  const wrote = wantApply && cfg.apply;
  if (!wrote) return { plan, alreadyIgnored, wrote: false, truncated, inputs };

  const result: WriteResult = { approved: 0, ignored: 0 };
  const attempted = plan.approveIds.length + plan.ignoreIds.length > 0;
  const fail = (e: unknown, step: keyof WriteResult): RunResult => {
    if (e instanceof PartialWriteError) result[step] = e.confirmed;
    return { plan, alreadyIgnored, wrote: true, attempted, result, truncated, inputs, error: e instanceof Error ? e : new Error(String(e)) };
  };
  // Approve first: if it fails part-way, nothing is ignored and the queue stays as it was for a human.
  try {
    if (plan.approveIds.length) result.approved = await approve(client, plan.approveIds);
  } catch (e) {
    return fail(e, "approved");
  }
  try {
    if (plan.ignoreIds.length) result.ignored = await ignore(client, plan.ignoreIds);
  } catch (e) {
    return fail(e, "ignored");
  }
  return { plan, alreadyIgnored, wrote: true, attempted, result, truncated, inputs };
}

/** Set once runOnce returns, so a later crash still knows whether Cruva was written to. */
let lastRun: RunResult | undefined;

/**
 * Fallback record for a crash outside the normal report path. If the writes
 * already happened, it says so with Cruva's confirmed counts; it only claims
 * "nothing written" when no write was attempted.
 */
export function crashReport(today: string, message: string, run: RunResult | undefined, runUrl?: string): string {
  const wrote = run?.attempted === true;
  const body = wrote
    ? [
        `# Sample approval, ${today}: FAILED after writing to Cruva`,
        "",
        `> ${message.replace(/\n/g, " ")}`,
        "",
        `Cruva confirmed ${run!.result?.approved ?? 0} approved and ${run!.result?.ignored ?? 0} ignored before the failure${run!.error ? ` (write error: ${run!.error.message})` : ""}. These are the PLANNED requests; only the confirmed counts above are known to have reached Cruva (approvals go first, in this order, then ignores). Check the queue in Cruva before re-running.`,
        "",
        `## Planned for approval (${run!.plan.approveIds.length})`,
        "",
        ...run!.plan.rows.filter((d) => d.decision === "approve").map((d) => `- @${d.row.handle} ${d.row.apply_id}`),
        "",
        `## Planned for ignore (${run!.plan.ignoreIds.length})`,
        "",
        ...run!.plan.rows.filter((d) => d.decision === "ignore").map((d) => `- @${d.row.handle} ${d.row.apply_id} (${d.reason})`),
      ]
    : [
        `# Sample approval, ${today}: FAILED before any write`,
        "",
        `> ${message.replace(/\n/g, " ")}`,
        "",
        "Nothing was approved or ignored. Fix the cause and re-run; the queue is unchanged.",
      ];
  return [...body, ...(runUrl ? ["", `Run: ${runUrl}`] : []), ""].join("\n");
}


function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function uniquePath(p: string): string {
  if (!existsSync(p)) return p;
  const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, "");
  for (let n = 0; ; n++) {
    const q = p.replace(/\.md$/, `-${stamp}${n ? `-${n}` : ""}.md`);
    if (!existsSync(q)) return q;
  }
}

/**
 * One name for this run's report and its JSON files, never reusing an earlier run's: the report
 * name decides, and the JSON base follows it, so a second run the same day keeps both runs'
 * provenance side by side.
 */
export function runPaths(clientDir: string, today: string, suffix: string, mode: string): { report: string; base: string } {
  const report = uniquePath(join(clientDir, "reports", `sample-approval-${today}${suffix}.md`));
  const stem = report.slice(report.lastIndexOf("/") + 1).replace(/\.md$/, "");
  return { report, base: join(clientDir, "deliverables", `${stem}-${mode}`) };
}

/** What the run set aside or could not fully see, for the run record. */
export function degradedOf(res: Pick<RunResult, "plan" | "truncated">): Degraded[] {
  const out: Degraded[] = [];
  if (res.truncated) {
    out.push({
      step: "pending queue",
      reason: `queue over 1,000 rows (${res.truncated.total ?? "unknown"} total)`,
      fallback: `decided ${res.truncated.fetched} requests: every request at or over the threshold plus the first 1,000; the rest wait for the next run`,
    });
  }
  for (const d of res.plan.rows.filter((x) => x.decision === "skip")) {
    out.push({ step: `decide @${d.row.handle} ${d.row.apply_id}`, reason: d.reason, fallback: "left in To Review for a human" });
  }
  return out;
}

async function main() {
  const cfgArg = arg("--config");
  if (!cfgArg) throw new Error("--config <clients/<client>/configs/sample-approval.json> is required");
  const cfgPath = resolve(cfgArg);
  const cfg = loadConfig(cfgPath);
  const today = arg("--today") ?? todayIn(cfg.timezone);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new Error(`--today must be YYYY-MM-DD, got ${today}`);
  const wantApply = process.argv.includes("--apply");
  if (wantApply && !cfg.apply) {
    console.error(`--apply passed but ${cfgPath} has "apply": false. Running as a dry run.`);
  }

  const keyEnv = arg("--api-key-env") ?? "CRUVA_API_KEY";
  const apiKey = process.env[keyEnv];
  if (!apiKey) throw new Error(`${keyEnv} is not set (put it in .env and run with --env-file, or pass --api-key-env <VAR>)`);

  const clientDir = dirname(dirname(cfgPath)); // clients/<client>
  const res = await runOnce({ apiKey, shopId: cfg.cruva_shop_id }, cfg, today, wantApply);
  lastRun = res;
  const mode = res.wrote ? "applied" : "dry-run";

  const suffix = res.error ? "-FAILED" : mode === "dry-run" ? "-dryrun" : "";
  mkdirSync(join(clientDir, "reports"), { recursive: true });
  const { report, base } = runPaths(clientDir, today, suffix, mode);

  // Inputs snapshot + run record first, and independently: a failed save must not stop the report.
  let planSaveError: string | undefined;
  try {
    mkdirSync(dirname(base), { recursive: true });
    const inputsPath = `${base}.inputs.json`;
    writeInputsSnapshot(inputsPath, res.inputs);
    writeRunRecord(
      `${base}.run.json`,
      buildRunRecord({
        skill: "sample-approval",
        client: cfg.brand,
        config: { ...cfg, mode, today, cutoff: res.plan.cutoff },
        pulledAt: res.inputs.pulledAt,
        engineCommit: engineCommit(),
        fixtureReplay: false,
        degraded: degradedOf(res),
        files: { inputs: inputsPath, deliverables: [report] },
      }),
    );
    writeFileSync(
      `${base}.plan.json`,
      JSON.stringify({ mode, plan: res.plan, result: res.result, alreadyIgnored: res.alreadyIgnored, error: res.error?.message }, null, 2),
    );
  } catch (e) {
    planSaveError = e instanceof Error ? e.message : String(e);
    console.error(`could not save the inputs/run record (the markdown report still follows): ${planSaveError}`);
  }

  let md = render(res.plan, cfg, mode, { alreadyIgnored: res.alreadyIgnored, result: res.result, truncated: res.truncated });
  if (planSaveError) {
    md = `> **Run record not saved** (${planSaveError}). There is no inputs snapshot or plan file; this report is the only record of the decisions.\n\n${md}`;
  }
  if (res.error) {
    md = `> **FAILED during writes:** ${res.error.message}\n> Confirmed before the failure: ${res.result?.approved ?? 0} approved, ${res.result?.ignored ?? 0} ignored. Check the queue in Cruva before re-running.\n\n${md}`;
  }
  writeFileSync(report, md);

  console.log(
    `${mode}: ${res.plan.approveIds.length} approve, ${res.plan.ignoreIds.length} ignore, ` +
      `${res.plan.rows.filter((d) => d.decision === "skip").length} skip → ${report}`,
  );
  // The client channel gets one line: the approved count. Failures are not posted there.
  await postSlack(process.env.SLACK_WEBHOOK_URL, countText(res.plan, cfg, mode, { result: res.result, error: res.error }));
  if (res.error) {
    console.error(res.error.message);
    process.exit(1);
  }
}

if (import.meta.main) {
  main().catch(async (e) => {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(msg);
    try {
      const cfgArg = arg("--config");
      if (!cfgArg) return process.exit(1); // no client dir to write into
      const cfgPath = resolve(cfgArg);
      let tz = "UTC";
      try {
        tz = JSON.parse(readFileSync(cfgPath, "utf8")).timezone ?? "UTC";
        todayIn(tz);
      } catch {
        tz = "UTC";
      }
      const today = arg("--today") ?? todayIn(tz);
      const reports = join(dirname(dirname(cfgPath)), "reports");
      mkdirSync(reports, { recursive: true });
      const path = uniquePath(join(reports, `sample-approval-${today}-FAILED.md`));
      writeFileSync(path, crashReport(today, msg, lastRun, RUN_URL));
      console.error(`→ ${path}`);
    } catch (w) {
      console.error(`could not write the FAILED report: ${w instanceof Error ? w.message : w}`);
    }
    process.exit(1);
  });
}
