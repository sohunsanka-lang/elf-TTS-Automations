import { describe, expect, test } from "bun:test";
import { costOf, fileLedger, isoWeekStart, memoryLedger, seededLedger, SpendCapError, SpendGuard } from "../lib/spend.ts";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { config, LITE } from "./helpers.ts";

const prices = config().spend.pricesPerMTok;
const NOW = () => new Date("2026-10-06T12:00:00Z");
const usage = (promptTokens: number, outputTokens = 0, thoughtTokens = 0) => ({ promptTokens, outputTokens, thoughtTokens });

describe("spend", () => {
  test("cost: input at the input price, output plus thinking at the output price", () => {
    expect(costOf(LITE, usage(4_000_000, 100_000, 50_000), prices)).toBeCloseTo(4 * 0.3 + 0.15 * 2.5, 6);
  });

  test("unpriced model is an error, not zero (and the larger Flash model is not priced at all)", () => {
    expect(() => costOf("gemini-9", usage(1), prices)).toThrow(/no price configured/);
    expect(() => costOf("gemini-3.5-flash", usage(1), prices)).toThrow(/no price configured/);
  });

  test("a call that would cross the cap is refused before it is made", () => {
    const ledger = memoryLedger();
    ledger.append({ at: "2026-10-06T00:00:00.000Z", video_id: "x", model: LITE, cost_usd: 7.999 });
    expect(() => new SpendGuard(ledger, 8, prices, NOW).reserve(LITE, "video")).toThrow(SpendCapError);
  });

  test("workers side by side cannot all pass on the same remaining budget", () => {
    const one = new SpendGuard(memoryLedger(), 8, prices, NOW).estimate(LITE, "video");
    const tight = new SpendGuard(memoryLedger(), one * 1.5, prices, NOW); // room for one call, not two
    tight.reserve(LITE, "video");
    expect(() => tight.reserve(LITE, "video")).toThrow(SpendCapError);
  });

  test("settling frees the reservation and writes the real cost; releasing writes nothing", () => {
    const ledger = memoryLedger();
    const g = new SpendGuard(ledger, 8, prices, NOW);
    const r1 = g.reserve(LITE, "video");
    const cost = g.settle(r1, LITE, usage(1_000_000), "v1");
    expect(cost).toBeCloseTo(0.3, 6);
    expect(ledger.entries).toEqual([{ at: "2026-10-06T12:00:00.000Z", video_id: "v1", model: LITE, cost_usd: cost }]);
    const r2 = g.reserve(LITE, "video");
    g.release(r2);
    expect(ledger.entries).toHaveLength(1);
    expect(g.total).toBeCloseTo(0.3, 6);
  });

  test("only this ISO week counts, and a new week starts at zero", () => {
    const ledger = memoryLedger();
    ledger.append({ at: "2026-10-04T23:59:59.000Z", video_id: "old", model: LITE, cost_usd: 5 }); // Sunday, last week
    ledger.append({ at: "2026-10-05T00:00:00.000Z", video_id: "new", model: LITE, cost_usd: 1 });
    expect(new SpendGuard(ledger, 8, prices, NOW).total).toBe(1);
    expect(new SpendGuard(ledger, 8, prices, () => new Date("2026-10-12T00:00:00Z")).total).toBe(0);
  });

  test("week starts Monday 00:00 UTC", () => {
    expect(isoWeekStart(new Date("2026-10-06T15:00:00Z")).toISOString()).toBe("2026-10-05T00:00:00.000Z");
    expect(isoWeekStart(new Date("2026-10-11T23:59:00Z")).toISOString()).toBe("2026-10-05T00:00:00.000Z");
    expect(isoWeekStart(new Date("2026-10-12T00:00:00Z")).toISOString()).toBe("2026-10-12T00:00:00.000Z");
  });

  test("file ledger persists across instances and reads another process's writes", () => {
    const path = join(mkdtempSync(join(tmpdir(), "ledger-")), "spend.jsonl");
    const a = fileLedger(path);
    expect(a.since("2026-10-05T00:00:00.000Z")).toBe(0);
    a.append({ at: "2026-10-06T00:00:00.000Z", video_id: "1", model: LITE, cost_usd: 0.25 });
    fileLedger(path).append({ at: "2026-10-06T01:00:00.000Z", video_id: "2", model: LITE, cost_usd: 0.5 });
    expect(a.since("2026-10-05T00:00:00.000Z")).toBeCloseTo(0.75, 9);
    expect(a.since("2026-10-06T00:30:00.000Z")).toBeCloseTo(0.5, 9);
  });

  test("seeded ledger counts the week's database spend once: a fresh clone keeps the cap, a local run is not double-counted", () => {
    const week = "2026-10-05T00:00:00.000Z";
    const fresh = seededLedger(memoryLedger(), week, 6);
    expect(fresh.since(week)).toBe(6);
    fresh.append({ at: "2026-10-06T00:00:00.000Z", video_id: "1", model: LITE, cost_usd: 1 });
    expect(fresh.since(week)).toBe(7);
    expect(new SpendGuard(fresh, 8, prices, NOW).total).toBe(7);

    const local = memoryLedger();
    local.append({ at: "2026-10-06T00:00:00.000Z", video_id: "1", model: LITE, cost_usd: 4 });
    expect(seededLedger(local, week, 6).since(week)).toBe(6);
    expect(seededLedger(local, week, 3).since(week)).toBe(4);
  });
});
