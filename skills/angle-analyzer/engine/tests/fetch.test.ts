import { describe, expect, test } from "bun:test";
import { backoffOn429, monthsSpanned } from "../lib/fetch.ts";

const res = (status: number) => new Response("x", { status });

describe("backoffOn429", () => {
  test("waits and retries on 429, then returns the success", async () => {
    const seq = [429, 429, 200];
    const waits: number[] = [];
    const f = backoffOn429((async () => res(seq.shift()!)) as unknown as typeof fetch, [10, 20, 30], async (ms) => { waits.push(ms); });
    expect((await f("https://x")).status).toBe(200);
    expect(waits).toEqual([10, 20]);
  });

  test("gives the 429 back once the waits run out", async () => {
    const f = backoffOn429((async () => res(429)) as unknown as typeof fetch, [1, 1], async () => {});
    expect((await f("https://x")).status).toBe(429);
  });

  test("every attempt gets a fresh, unexpired timeout even when the caller's signal has already run out", async () => {
    const seen: AbortSignal[] = [];
    const seq = [429, 429, 429, 200];
    const base = (async (_u: unknown, init?: RequestInit) => {
      seen.push(init!.signal!);
      return res(seq.shift()!);
    }) as unknown as typeof fetch;
    const f = backoffOn429(base, [1, 1, 1], async () => {});
    const expired = AbortSignal.abort(); // the 90 s request timer, long gone by the fourth attempt
    expect((await f("https://x", { signal: expired })).status).toBe(200);
    expect(seen).toHaveLength(4);
    expect(seen.every((s) => !s.aborted)).toBe(true);
    expect(new Set(seen).size).toBe(4);
  });

  test("an explicit overall deadline still bounds the whole sequence", async () => {
    let last: AbortSignal | undefined;
    const base = (async (_u: unknown, init?: RequestInit) => { last = init!.signal!; return res(429); }) as unknown as typeof fetch;
    const f = backoffOn429(base, [1], async () => { await new Promise((r) => setTimeout(r, 30)); }, undefined, { attemptMs: 10_000, overallMs: 5 });
    await f("https://x");
    expect(last!.aborted).toBe(true); // the overall deadline passed during the wait, so the second attempt cannot outlive it
  });

  test("other statuses are not retried", async () => {
    let calls = 0;
    const f = backoffOn429((async () => { calls++; return res(500); }) as unknown as typeof fetch, [1], async () => {});
    expect((await f("https://x")).status).toBe(500);
    expect(calls).toBe(1);
  });
});

describe("monthsSpanned", () => {
  test("counts every tracked month, at least one", () => {
    expect(monthsSpanned("2026-10-01", "2026-10-06")).toBe(1);
    expect(monthsSpanned("2026-10-01", "2026-11-01")).toBe(2);
    expect(monthsSpanned("2026-10-01", "2027-01-15")).toBe(4);
  });
});

import { cruvaFetcher, paced, type CruvaStats } from "../lib/fetch.ts";

/** A fake clock whose sleepers all wake in time order, so concurrent sleeps overlap like real ones. */
function fakeTime() {
  let clock = 0;
  const queue: { at: number; wake: () => void }[] = [];
  return {
    now: () => clock,
    sleep: (ms: number) => new Promise<void>((wake) => queue.push({ at: clock + ms, wake })),
    advance(ms: number) { clock += ms; },
    async drain() {
      await new Promise((r) => setTimeout(r, 0));
      while (queue.length) {
        queue.sort((a, b) => a.at - b.at);
        const next = queue.shift()!;
        clock = Math.max(clock, next.at);
        next.wake();
        await new Promise((r) => setTimeout(r, 0));
      }
    },
  };
}

describe("paced", () => {
  test("spaces requests at least 1/maxPerSecond apart and never exceeds the ceiling in any second", async () => {
    const time = fakeTime();
    const starts: number[] = [];
    const stats: CruvaStats = { requests: 0, retried429: 0, peakPerSecond: 0 };
    const f = paced((async () => { starts.push(time.now()); return res(200); }) as unknown as typeof fetch, 5, stats, time.now, time.sleep);
    const all = Promise.all(Array.from({ length: 23 }, () => f("https://x"))); // 23 callers at once
    await time.drain();
    await all;
    expect(stats.requests).toBe(23);
    for (let i = 1; i < starts.length; i++) expect(starts[i]! - starts[i - 1]!).toBeGreaterThanOrEqual(200);
    expect(stats.peakPerSecond).toBeLessThanOrEqual(5);
    expect(starts[22]! - starts[0]!).toBeGreaterThanOrEqual(22 * 200);
  });

  test("an idle gap does not bank credit: a later burst is still spaced", async () => {
    const time = fakeTime();
    const starts: number[] = [];
    const stats: CruvaStats = { requests: 0, retried429: 0, peakPerSecond: 0 };
    const f = paced((async () => { starts.push(time.now()); return res(200); }) as unknown as typeof fetch, 5, stats, time.now, time.sleep);
    await f("https://x");
    time.advance(60_000);
    const burst = Promise.all([f("https://x"), f("https://x"), f("https://x")]);
    await time.drain();
    await burst;
    expect(starts[2]! - starts[1]!).toBeGreaterThanOrEqual(200);
    expect(starts[3]! - starts[2]!).toBeGreaterThanOrEqual(200);
    expect(stats.peakPerSecond).toBeLessThanOrEqual(5);
  });
});

describe("cruvaFetcher", () => {
  test("exposes the counters it fills", () => {
    const { stats } = cruvaFetcher(5);
    expect(stats).toEqual({ requests: 0, retried429: 0, peakPerSecond: 0 });
  });
});
