/**
 * Client-facing run message via an incoming webhook (SLACK_WEBHOOK_URL), which
 * posts to the client's channel. One line: how many samples were approved.
 * Failures are never posted there; a failed scheduled run emails the repo owner
 * (GitHub default) and leaves a -FAILED.md report. A failed post never fails the run.
 */

import type { WriteResult } from "./render.ts";
import type { Config, Plan } from "./types.ts";

function dayLabel(today: string): string {
  return new Date(`${today}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

const samples = (n: number) => `${n} sample${n === 1 ? "" : "s"}`;

/** The one line for the channel, or null when nothing should be posted (a failed run). */
export function countText(
  plan: Plan,
  cfg: Config,
  mode: "dry-run" | "applied",
  opts: { result?: WriteResult; error?: Error },
): string | null {
  if (opts.error) return null;
  const head = `${cfg.brand} sample approvals, ${dayLabel(plan.today)}`;
  if (mode === "applied") return `${head}: ${samples(opts.result?.approved ?? 0)} approved.`;
  return `${head} (dry run, nothing approved): ${samples(plan.approveIds.length)} would be approved.`;
}

export async function postSlack(
  webhookUrl: string | undefined,
  text: string | null,
  fetcher: (url: string, init: RequestInit) => Promise<Response> = (u, i) => fetch(u, i),
): Promise<boolean> {
  if (!webhookUrl || !text) return false;
  try {
    const res = await fetcher(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) console.error(`Slack post failed: HTTP ${res.status}`);
    return res.ok;
  } catch (e) {
    console.error(`Slack post failed: ${e instanceof Error ? e.message : e}`);
    return false;
  }
}
