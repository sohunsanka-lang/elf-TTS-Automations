/**
 * Weekly spend guard and ledger. Ported unchanged from CSC's angle-tracker `spend.ts`.
 *
 * Every model call is appended to a local ledger the moment its usage is known, whether or not
 * the answer later passes validation, so money spent on a failed video still counts toward the
 * week. Each call reserves its estimated cost before it is made, so workers running side by side
 * cannot all pass the check on the same remaining budget. The week is an ISO week (Monday 00:00
 * UTC). A call that would cross the cap is not made and its video stays pending.
 *
 * The cap can still be passed by the amount a finished call exceeds its estimate. The estimates are
 * set above the largest video measured on 2026-10-06 (9,639 prompt tokens) to keep that small.
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import type { GeminiUsage } from "./media/gemini.ts";
import type { AnalyzerConfig } from "./types.ts";

export class SpendCapError extends Error {
  constructor(spent: number, cap: number) {
    super(`weekly spend cap reached: $${spent.toFixed(4)} of $${cap.toFixed(2)}. Remaining videos stay pending.`);
    this.name = "SpendCapError";
  }
}

export function isoWeekStart(d: Date): Date {
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day));
}

export function costOf(model: string, usage: GeminiUsage, prices: AnalyzerConfig["spend"]["pricesPerMTok"]): number {
  const p = prices[model];
  if (!p) throw new Error(`no price configured for model "${model}" (the client's configs/angle-analyzer.json spend.pricesPerMTok)`);
  // Thinking tokens are billed as output.
  return (usage.promptTokens * p.in + (usage.outputTokens + usage.thoughtTokens) * p.out) / 1_000_000;
}

export interface LedgerEntry {
  at: string;
  video_id: string;
  model: string;
  cost_usd: number;
  /** Set by the spend recorder: the database ledger keeps one row per id, so a write that is retried never counts twice. */
  id?: string;
}

export interface SpendLedger {
  /** Total cost of entries written at or after `isoFrom`. */
  since(isoFrom: string): number;
  append(entry: LedgerEntry): void;
}

/** Append-only JSON lines. Read fresh on every call, so a second process's spending is seen. */
export function fileLedger(path: string): SpendLedger {
  return {
    since(isoFrom) {
      if (!existsSync(path)) return 0;
      let total = 0;
      for (const line of readFileSync(path, "utf8").split("\n")) {
        if (!line.trim()) continue;
        const e = JSON.parse(line) as LedgerEntry;
        if (e.at >= isoFrom) total += e.cost_usd;
      }
      return total;
    },
    append(entry) {
      mkdirSync(dirname(path), { recursive: true });
      appendFileSync(path, JSON.stringify(entry) + "\n");
    },
  };
}

/**
 * A ledger that also counts spend recorded elsewhere this week. A cloud run starts from a fresh
 * clone with an empty local file, so without this the weekly cap would reset on every run.
 * `recordedThisWeek` is the week's cost already stored in Supabase; whatever part of it the local
 * file does not already hold is added on top, so a local run is not counted twice.
 */
export function seededLedger(base: SpendLedger, weekStartIso: string, recordedThisWeek: number): SpendLedger {
  const missing = Math.max(0, recordedThisWeek - base.since(weekStartIso));
  return {
    since: (isoFrom) => base.since(isoFrom) + (isoFrom <= weekStartIso ? missing : 0),
    append: (e) => base.append(e),
  };
}

export function memoryLedger(): SpendLedger & { entries: LedgerEntry[] } {
  const entries: LedgerEntry[] = [];
  return {
    entries,
    since: (isoFrom) => entries.filter((e) => e.at >= isoFrom).reduce((s, e) => s + e.cost_usd, 0),
    append: (e) => void entries.push(e),
  };
}

/** Sized above the largest CSC video measured (9,639 prompt tokens), used only to decide before a call. */
const ESTIMATE = { video: { prompt: 12_000, output: 1_500 }, text: { prompt: 3_500, output: 700 } } as const;

export class SpendGuard {
  private reserved = 0;
  private readonly weekStart: string;

  constructor(
    private readonly ledger: SpendLedger,
    private readonly cap: number,
    private readonly prices: AnalyzerConfig["spend"]["pricesPerMTok"],
    now: () => Date = () => new Date(),
  ) {
    this.weekStart = isoWeekStart(now()).toISOString();
    this.now = now;
  }
  private readonly now: () => Date;

  /** Spent this ISO week according to the ledger, not counting calls still in flight. */
  get total(): number {
    return this.ledger.since(this.weekStart);
  }

  estimate(model: string, mode: "video" | "text"): number {
    const e = ESTIMATE[mode];
    return costOf(model, { promptTokens: e.prompt, outputTokens: e.output, thoughtTokens: 0 }, this.prices);
  }

  /** Set aside the estimated cost of one call, or throw SpendCapError. Pair with settle or release. */
  reserve(model: string, mode: "video" | "text"): number {
    const est = this.estimate(model, mode);
    if (this.total + this.reserved + est > this.cap) throw new SpendCapError(this.total + this.reserved, this.cap);
    this.reserved += est;
    return est;
  }

  /** The call finished: free its reservation and write what it really cost. */
  settle(reservation: number, model: string, usage: GeminiUsage, videoId: string): number {
    this.reserved -= reservation;
    const cost = costOf(model, usage, this.prices);
    this.ledger.append({ at: this.now().toISOString(), video_id: videoId, model, cost_usd: cost });
    return cost;
  }

  /** The call failed before any usage was reported: free its reservation. */
  release(reservation: number): void {
    this.reserved -= reservation;
  }
}
