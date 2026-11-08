/**
 * Gets every billed call into the database's spend ledger, and keeps the run lock alive, without
 * either job able to break the other, and without letting the run carry on blind when either fails
 * for good.
 *
 *  - Each charge gets a unique id the moment it is billed. The database keeps one row per id and
 *    ignores a repeat, so a write that is retried (a timeout after the server already stored it, a
 *    failure on a later step) can never be counted twice against the weekly cap.
 *  - Writing the charges and renewing the lock are separate steps. A failed lock renewal does not
 *    put charges that were saved back in the queue, and a failed write does not skip the renewal.
 *  - `flush` never throws. One bookkeeping failure must not strand videos already paid for; the
 *    charges stay queued for the next flush and the final one.
 *  - It does not stay quiet about a lasting failure. After `MAX_WRITE_FAILURES` flushes in a row
 *    that could not reach the ledger, or as soon as the lock turns out to belong to another run,
 *    `haltReason()` says so and the run stops starting new videos. Spend nobody recorded would be
 *    forgotten by the next cloud clone, and a second run working alongside would spend the same budget.
 */

import { randomUUID } from "node:crypto";
import type { LedgerEntry, SpendLedger } from "./spend.ts";
import type { RunLock, Store } from "./store.ts";

/** Consecutive flushes that may fail to reach the ledger before the run stops. */
export const MAX_WRITE_FAILURES = 3;

export interface SpendRecorder {
  /** Wrap-around ledger: every append is stored by `base` and queued for the database. */
  ledger: SpendLedger;
  /** Write queued charges, then renew the lock. Safe to call concurrently and repeatedly. */
  flush(): Promise<void>;
  /** Charges still waiting for the database (for the final write on exit). */
  pending(): LedgerEntry[];
  /** Why the run must stop now, or null. */
  haltReason(): string | null;
}

export function spendRecorder(
  base: SpendLedger,
  store: Pick<Store, "recordSpend">,
  lock: () => RunLock | null,
  log: (line: string) => void,
  newId: () => string = randomUUID,
): SpendRecorder {
  let queue: LedgerEntry[] = [];
  let writeFailures = 0;
  let lockLost = false;
  return {
    ledger: {
      since: (iso) => base.since(iso),
      append(entry) {
        const withId = { ...entry, id: entry.id ?? newId() };
        base.append(withId);
        queue.push(withId);
      },
    },
    async flush() {
      const batch = queue;
      queue = [];
      if (batch.length) {
        try {
          await store.recordSpend(batch);
          writeFailures = 0;
        } catch (e) {
          // Not saved (or not known to be): keep them, same ids, for the next attempt.
          queue = [...batch, ...queue];
          writeFailures++;
          log(`WARNING could not write ${batch.length} charge(s) to the spend ledger (${writeFailures} in a row), will retry: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      try {
        if ((await lock()?.renew()) === false) {
          lockLost = true;
          log("WARNING the run lock now belongs to another run.");
        }
      } catch (e) {
        // The charges above are already saved and stay saved.
        log(`WARNING could not renew the run lock: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
    pending: () => queue,
    haltReason() {
      if (lockLost) return "the run lock was taken over by another run; stopping so two runs do not spend the same budget";
      if (writeFailures >= MAX_WRITE_FAILURES) return `the spend ledger could not be written ${writeFailures} times in a row; stopping so spend is not left unrecorded`;
      return null;
    },
  };
}
