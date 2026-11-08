import { describe, expect, test } from "bun:test";
import { memoryLedger, type LedgerEntry } from "../lib/spend.ts";
import { spendRecorder } from "../lib/spend-recorder.ts";
import { memoryStore, type RunLock } from "../lib/store.ts";

const entry = (video_id: string, cost_usd = 0.01): LedgerEntry => ({ at: "2026-10-12T14:00:00.000Z", video_id, model: "m", cost_usd });
const WEEK = "2026-10-12T00:00:00.000Z";
const ids = () => { let n = 0; return () => `id-${++n}`; };
const lockWith = (renew: () => Promise<boolean | void>): RunLock => ({ renew: async () => (await renew()) !== false, release: async () => {} });

describe("spendRecorder", () => {
  test("a charge gets a unique id when it is billed, and is stored locally and queued", () => {
    const base = memoryLedger();
    const r = spendRecorder(base, memoryStore(), () => null, () => {}, ids());
    r.ledger.append(entry("1"));
    r.ledger.append(entry("2"));
    expect(r.pending().map((e) => e.id)).toEqual(["id-1", "id-2"]);
    expect(base.entries.map((e) => e.id)).toEqual(["id-1", "id-2"]);
    expect(r.ledger.since(WEEK)).toBeCloseTo(0.02, 9);
  });

  test("lock renewal fails after the charges were saved: they are NOT queued again, so they are counted once", async () => {
    const store = memoryStore();
    const logs: string[] = [];
    const r = spendRecorder(memoryLedger(), store, () => lockWith(async () => { throw new Error("503 renewing"); }), (l) => logs.push(l), ids());
    r.ledger.append(entry("1", 0.25));
    await r.flush();
    expect(r.pending()).toEqual([]);
    await r.flush(); // the next flush has nothing to write
    expect(store.spend.map((e) => e.id)).toEqual(["id-1"]);
    expect(await store.costSince(WEEK)).toBe(0.25);
    expect(logs.join("\n")).toMatch(/could not renew the run lock/);
  });

  test("the ledger write fails: charges stay queued with the same ids, the lock is still renewed, and the retry stores them once", async () => {
    const store = memoryStore();
    let failWrites = true;
    let renewals = 0;
    const flaky = { recordSpend: async (e: LedgerEntry[]) => { if (failWrites) throw new Error("timeout"); await store.recordSpend(e); } };
    const r = spendRecorder(memoryLedger(), flaky, () => lockWith(async () => { renewals++; }), () => {}, ids());
    r.ledger.append(entry("1", 1));
    await r.flush();
    expect(r.pending().map((e) => e.id)).toEqual(["id-1"]);
    expect(renewals).toBe(1);
    failWrites = false;
    r.ledger.append(entry("2", 2));
    await r.flush();
    expect(r.pending()).toEqual([]);
    expect(store.spend.map((e) => e.id)).toEqual(["id-1", "id-2"]);
    expect(await store.costSince(WEEK)).toBe(3);
  });

  test("the server stored the batch but the client saw an error: the retry repeats the same ids and the ledger ignores them", async () => {
    const store = memoryStore();
    let first = true;
    const lossy = { recordSpend: async (e: LedgerEntry[]) => { await store.recordSpend(e); if (first) { first = false; throw new Error("connection reset after commit"); } } };
    const r = spendRecorder(memoryLedger(), lossy, () => null, () => {}, ids());
    r.ledger.append(entry("1", 4));
    await r.flush();
    expect(r.pending()).toHaveLength(1); // not known to be saved, so kept
    await r.flush();
    expect(r.pending()).toEqual([]);
    expect(store.spend).toHaveLength(1);
    expect(await store.costSince(WEEK)).toBe(4); // counted once, not twice
  });

  test("flush never throws, even when both steps fail", async () => {
    const r = spendRecorder(memoryLedger(), { recordSpend: async () => { throw new Error("db down"); } }, () => lockWith(async () => { throw new Error("db down"); }), () => {}, ids());
    r.ledger.append(entry("1"));
    await expect(r.flush()).resolves.toBeUndefined();
    expect(r.pending()).toHaveLength(1);
  });

  test("the ledger being unreachable for three flushes in a row halts the run; one success clears the count", async () => {
    const store = memoryStore();
    let down = true;
    const flaky = { recordSpend: async (e: LedgerEntry[]) => { if (down) throw new Error("db down"); await store.recordSpend(e); } };
    const r = spendRecorder(memoryLedger(), flaky, () => null, () => {}, ids());
    for (let i = 1; i <= 2; i++) {
      r.ledger.append(entry(String(i)));
      await r.flush();
      expect(r.haltReason()).toBeNull();
    }
    down = false;
    await r.flush(); // the backlog goes through: the count resets
    expect(r.pending()).toEqual([]);
    down = true;
    for (let i = 3; i <= 5; i++) {
      r.ledger.append(entry(String(i)));
      await r.flush();
    }
    expect(r.haltReason()).toMatch(/ledger could not be written 3 times in a row/);
    expect(r.pending()).toHaveLength(3); // nothing is dropped: they stay queued, same ids
  });

  test("a lock that now belongs to another run halts the run at once; a renewal that merely errors does not", async () => {
    const lost = spendRecorder(memoryLedger(), memoryStore(), () => lockWith(async () => false), () => {}, ids());
    expect(lost.haltReason()).toBeNull();
    await lost.flush();
    expect(lost.haltReason()).toMatch(/lock was taken over by another run/);
    const flaky = spendRecorder(memoryLedger(), memoryStore(), () => lockWith(async () => { throw new Error("503"); }), () => {}, ids());
    await flaky.flush();
    expect(flaky.haltReason()).toBeNull();
  });

  test("charges appended while a write is in flight are not lost", async () => {
    const store = memoryStore();
    let release!: () => void;
    const slow = { recordSpend: (e: LedgerEntry[]) => new Promise<void>((res) => { release = () => store.recordSpend(e).then(res); }) };
    const r = spendRecorder(memoryLedger(), slow, () => null, () => {}, ids());
    r.ledger.append(entry("1"));
    const flushing = r.flush();
    r.ledger.append(entry("2")); // billed while the first batch is being written
    release();
    await flushing;
    expect(r.pending().map((e) => e.id)).toEqual(["id-2"]);
  });
});
