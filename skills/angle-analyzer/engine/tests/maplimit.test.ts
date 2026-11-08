import { describe, expect, test } from "bun:test";
import { mapLimit } from "../lib/cruva/client.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("mapLimit", () => {
  test("returns results in input order and never exceeds the concurrency cap", async () => {
    let running = 0;
    let peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5, 6], 2, async (n) => {
      running++;
      peak = Math.max(peak, running);
      await sleep(5);
      running--;
      return n * 10;
    });
    expect(out).toEqual([10, 20, 30, 40, 50, 60]);
    expect(peak).toBe(2);
  });

  test("after a task throws, nothing new starts, and the caller hears about it only once every running task has finished", async () => {
    const started: number[] = [];
    const finished: number[] = [];
    const t0 = Date.now();
    const err = await mapLimit([1, 2, 3, 4, 5], 2, async (n) => {
      started.push(n);
      if (n === 1) {
        await sleep(5);
        throw new Error("write failed");
      }
      await sleep(120); // task 2 is still mid-flight when task 1 throws
      finished.push(n);
      return n;
    }).catch((e) => e);
    expect((err as Error).message).toBe("write failed");
    expect(finished).toEqual([2]); // the in-flight task completed before the rejection was delivered
    expect(Date.now() - t0).toBeGreaterThanOrEqual(110);
    expect(started).toEqual([1, 2]); // 3, 4 and 5 never started
  });

  test("the first error wins when several tasks throw", async () => {
    const err = await mapLimit([1, 2, 3], 3, async (n) => {
      await sleep(n * 10);
      throw new Error(`boom ${n}`);
    }).catch((e) => e);
    expect((err as Error).message).toBe("boom 1");
  });
});
