import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../angle-analyzer.ts";
import type { HistVideo } from "../lib/cruva/video-history.ts";
import { ownerAlert } from "../lib/owner-alert.ts";
import { ANALYSE_SHARE, DEFAULT_MAX_RUN_MINUTES, run, type Deps, type Opts } from "../lib/run.ts";
import { memoryLedger } from "../lib/spend.ts";
import { memoryStore } from "../lib/store.ts";
import { config, fakeGemini, full, NO_BRIEFS, passthrough, themeOnly } from "./helpers.ts";

const OPTS: Opts = { dryRun: false, limit: null, since: null, metricsOnly: false, rejudge: false };
const hv = (id: string): HistVideo => ({ id, handle: `h${id}`, posted: "2026-10-02", gmv: 0, units: 0, views: 10, product: "p1", url: `https://tiktok.com/@h${id}/video/${id}`, title: `caption ${id}` });
const ids = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1).padStart(3, "0"));
const MIN = 60_000;

/** A run whose clock moves only when a video is downloaded: `perVideoMs` each. */
function setup(n: number, o: { perVideoMs?: number; cfg?: Partial<ReturnType<typeof config>>; clock?: () => number } = {}) {
  const store = memoryStore(() => new Date("2026-10-06T12:00:00Z"));
  let t = 0;
  const deps: Deps = {
    config: { ...config(), concurrency: 1, ...o.cfg },
    store,
    ledger: memoryLedger(),
    briefsDir: NO_BRIEFS,
    sources: { history: async () => ids(n).map(hv), productNames: async () => new Map(), cruvaRows: async () => new Map() },
    download: async () => {
      t += o.perVideoMs ?? 0;
      return new Uint8Array([1]);
    },
    geminiKey: "K",
    geminiFetcher: fakeGemini((_m, c) => (c.body.contents[0].parts.length > 1 ? full() : themeOnly())).fetcher,
    retry: passthrough,
    now: () => new Date("2026-10-06T12:00:00Z"),
    elapsedMs: o.clock ?? (() => t),
    log: () => {},
  };
  return { deps, store };
}

describe("run time budget", () => {
  test("the default leaves room under the cloud's 30-minute background limit", () => {
    expect(DEFAULT_MAX_RUN_MINUTES).toBeLessThanOrEqual(25);
    expect(ANALYSE_SHARE).toBeLessThan(1);
  });

  test("no new video starts once the analysis share is used; the rest stay pending with attempts untouched", async () => {
    // 10 minutes of budget, 8 for analysis, 3 minutes a video: videos 1-3 start (at 0, 3 and 6 min), the 4th does not.
    const s = setup(6, { perVideoMs: 3 * MIN, cfg: { maxRunMinutes: 10 } });
    const r = await run(s.deps, OPTS);
    expect(r).toMatchObject({ done: 3, pending: 3, exitCode: 3, stopKind: "time" });
    expect(r.stopReason).toContain("3 video(s) left for the next run");
    expect(r.stopReason).not.toMatch(/quota|credits|402|spend cap|weekly cap|free[- _]tier|blocked/i);
    expect(s.store.videos.get("004")).toMatchObject({ status: "pending", attempts: 0 });
    expect(s.store.videos.get("003")!.status).toBe("done");
  });

  test("a run that finishes its batch in time exits 0 with no stop", async () => {
    const r = await run(setup(4, { perVideoMs: MIN, cfg: { maxRunMinutes: 25 } }).deps, OPTS);
    expect(r).toMatchObject({ exitCode: 0, stopKind: null, stopReason: null, done: 4, pending: 0 });
  });

  test("a run that used its time on its very last video is not reported as stopped", async () => {
    const r = await run(setup(2, { perVideoMs: 6 * MIN, cfg: { maxRunMinutes: 10 } }).deps, OPTS);
    expect(r).toMatchObject({ exitCode: 0, stopKind: null, done: 2, pending: 0 });
  });

  test("the history pull counts against the budget: a run that starts late analyses nothing and says so", async () => {
    const r = await run(setup(3, { clock: () => 24 * MIN, cfg: { maxRunMinutes: 25 } }).deps, OPTS);
    expect(r).toMatchObject({ done: 0, pending: 3, exitCode: 3, stopKind: "time" });
  });

  test("with no elapsedMs injected the run measures from its own start, and a short batch is unaffected", async () => {
    const s = setup(2);
    delete (s.deps as Partial<Deps>).elapsedMs;
    expect(await run(s.deps, OPTS)).toMatchObject({ exitCode: 0, done: 2 });
  });

  test("maxRunMinutes is optional, and refused outside 1 to 25", () => {
    const dir = mkdtempSync(join(tmpdir(), "aa-cfg-"));
    const load = (over: Record<string, unknown>) => {
      const p = join(dir, "c.json");
      writeFileSync(p, JSON.stringify({ ...config(), ...over }));
      return loadConfig(p);
    };
    expect(load({}).maxRunMinutes).toBeUndefined();
    expect(load({ maxRunMinutes: 20 }).maxRunMinutes).toBe(20);
    expect(() => load({ maxRunMinutes: 26 })).toThrow(/maxRunMinutes/);
    expect(() => load({ maxRunMinutes: "20" })).toThrow(/maxRunMinutes/);
  });
});

describe("pending counts everything still waiting", () => {
  test("eligible videos outside the batch are counted, live and dry run", async () => {
    const live = await run(setup(5, { cfg: { maxNewPerRun: 2 } }).deps, OPTS);
    expect(live).toMatchObject({ selected: 2, done: 2, pending: 3, exitCode: 0 });
    const dry = await run(setup(5, { cfg: { maxNewPerRun: 2 } }).deps, { ...OPTS, dryRun: true });
    expect(dry).toMatchObject({ selected: 2, pending: 5 });
  });
});

describe("spend-cap stall alert", () => {
  const tiny = { spend: { maxUsdPerWeek: 0.0001, pricesPerMTok: config().spend.pricesPerMTok } };

  test("cap already spent at the start: exit 3, kind spend-cap, everything waiting, and the owner gets a note", async () => {
    const r = await run(setup(4, { cfg: { ...tiny, maxNewPerRun: 2 } }).deps, OPTS);
    expect(r).toMatchObject({ exitCode: 3, stopKind: "spend-cap", done: 0, pending: 4 });
    const text = ownerAlert({ result: r, brand: "Acme", client: "acme", capUsd: 0.0001 })!;
    expect(text.split("\n")).toHaveLength(3);
    expect(text).toContain("Angle analyzer for Acme is paused at its weekly spend cap");
    expect(text).toContain("4 videos are waiting. This run analysed 0.");
    expect(text).toContain("clients/acme/configs/angle-analyzer.json");
    expect(text).not.toContain("—");
  });

  test("no alert for a finished run, a time stop, a quota stop, a fault, or a cap stop with nothing waiting", () => {
    const base = { pending: 5, done: 1, restricted: 0, weekCostUsd: 8 };
    const a = (over: Partial<Parameters<typeof ownerAlert>[0]["result"]>) => ownerAlert({ result: { ...base, stopKind: null, ...over }, brand: "Acme", client: "acme", capUsd: 8 });
    expect(a({})).toBeNull();
    expect(a({ stopKind: "time" })).toBeNull();
    expect(a({ stopKind: "gemini-quota" })).toBeNull();
    expect(a({ stopKind: "fault" })).toBeNull();
    expect(a({ stopKind: "spend-cap", pending: 0 })).toBeNull();
    expect(a({ stopKind: "spend-cap" })).toContain("$8.00 of $8.00");
  });
});
