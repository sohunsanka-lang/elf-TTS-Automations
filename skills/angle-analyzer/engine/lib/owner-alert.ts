/**
 * The note the owner gets when a run stopped at the weekly spend cap with videos still waiting.
 *
 * A cap stop is a normal pause (exit 3), so the routine carries on and posts its usual line. Until
 * 2026-11-30 that was the only signal: at Clean Skin Club (the angle tracker this was ported from) the cap was spent by Wednesday, the daily runs
 * analysed nothing for five days (11/25 to 11/29), every run counted as a success, and the owner found
 * out from a stale dashboard. The engine now writes this text to `owner-alert.txt` beside run.json and
 * the routine DMs it. It is for the owner only: it names cost, so it never goes to a client channel.
 *
 * Pure: the run's result in, the text (or null) out. Keyed on `stopKind`, never on the wording of
 * `stopReason`.
 */

import type { RunResult } from "./run.ts";

export interface OwnerAlertInput {
  result: Pick<RunResult, "stopKind" | "pending" | "done" | "restricted" | "weekCostUsd">;
  brand: string;
  client: string;
  capUsd: number;
}

const int = (x: number): string => Math.round(x).toLocaleString("en-US");

export function ownerAlert(i: OwnerAlertInput): string | null {
  const r = i.result;
  if (r.stopKind !== "spend-cap" || r.pending <= 0) return null;
  const analysed = r.done + r.restricted;
  return [
    `Angle analyzer for ${i.brand} is paused at its weekly spend cap: $${r.weekCostUsd.toFixed(2)} of $${i.capUsd.toFixed(2)} spent this week.`,
    `${int(r.pending)} videos are waiting. This run analysed ${int(analysed)}. Nothing more is analysed until the cap resets on Monday (UTC), so the dashboard stays behind until then.`,
    `To clear them sooner, raise spend.maxUsdPerWeek in clients/${i.client}/configs/angle-analyzer.json and merge; the next run picks them up.`,
  ].join("\n");
}
