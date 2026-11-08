import { describe, expect, test } from "bun:test";
import type { HistVideo } from "../lib/cruva/video-history.ts";
import { DownloadError } from "../lib/media/video-download.ts";
import { promptVersion } from "../lib/prompt.ts";
import { run, type Deps, type Opts } from "../lib/run.ts";
import { memoryLedger } from "../lib/spend.ts";
import { memoryStore } from "../lib/store.ts";
import { BRIEFS, config, FLASH, fakeGemini, full, LITE, NO_BRIEFS, passthrough, themeOnly, verdict } from "./helpers.ts";

const hv = (id: string, posted: string, over: Partial<HistVideo> = {}): HistVideo => ({ id, handle: `h${id}`, posted, gmv: 10, units: 1, views: 100, product: "p1", url: `https://tiktok.com/@h${id}/video/${id}`, title: `caption ${id}`, ...over });
const cruvaRow = (id: string) => ({
  video_id: id, handle: `h${id}`, transcript: "this tape held through a whole wedding", on_screen_text: "BACKLESS DRESS", analysis_time: "2026-10-05T00:00:00Z",
  hooks: [{ hook: "cruva hook", explanation: "", score: 9 }], top_selling_points: [{ selling_point: "all-day hold", explanation: "", score: 8 }],
  content_overview: "cruva overview", tone: "excited", language: "en",
});
const OPTS: Opts = { dryRun: false, limit: null, since: null, metricsOnly: false, rejudge: false };

function setup(videos: HistVideo[], opts: { cruva?: string[]; restricted?: string[]; tooLarge?: string[]; transient?: string[]; blocked?: string[]; cfg?: Partial<ReturnType<typeof config>>; answer?: Parameters<typeof fakeGemini>[0]; names?: () => Promise<Map<string, string>>; briefsDir?: string } = {}) {
  const store = memoryStore(() => new Date("2026-10-06T12:00:00Z"));
  const ledger = memoryLedger();
  const downloads: string[] = [];
  const gem = fakeGemini(opts.answer ?? ((_m, c) => (c.body.contents[0].parts.length > 1 ? full() : themeOnly())));
  const logs: string[] = [];
  let current = videos;
  const deps: Deps = {
    config: { ...config(), ...opts.cfg },
    store,
    ledger,
    briefsDir: opts.briefsDir ?? NO_BRIEFS,
    sources: {
      history: async () => current,
      productNames: opts.names ?? (async () => new Map([["p1", "Glow Serum"]])),
      cruvaRows: async (ids) => new Map(ids.filter((i) => opts.cruva?.includes(i)).map((i) => [i, cruvaRow(i)])),
    },
    download: async ({ id }) => {
      downloads.push(id);
      if (opts.restricted?.includes(id)) throw new DownloadError("age gate", "restricted");
      if (opts.tooLarge?.includes(id)) throw new DownloadError("over cap", "too_large");
      if (opts.transient?.includes(id)) throw new DownloadError("ECONNRESET", "transient");
      if (opts.blocked?.includes(id)) throw new DownloadError("Your IP address is blocked from accessing this post", "blocked");
      return new Uint8Array([1]);
    },
    geminiKey: "K",
    geminiFetcher: gem.fetcher,
    retry: passthrough,
    now: () => new Date("2026-10-06T12:00:00Z"),
    log: (l) => logs.push(l),
  };
  return { deps, store, ledger, downloads, gem, logs, setVideos: (v: HistVideo[]) => (current = v) };
}

describe("run", () => {
  test("Cruva-analysed video is never downloaded; its components are Cruva's, the theme is the model's", async () => {
    const s = setup([hv("1", "2026-10-02")], { cruva: ["1"], answer: () => themeOnly("routine") });
    const r = await run(s.deps, OPTS);
    expect(s.downloads).toEqual([]);
    const a = s.store.analyses.get("1")!;
    expect(a).toMatchObject({ source: "cruva", hook: "cruva hook", content_angle: "cruva overview", theme: "routine", content_type: null });
    expect(a.transcript).toBe("this tape held through a whole wedding");
    expect(s.gem.calls.every((c) => c.body.generationConfig.mediaResolution === undefined)).toBe(true);
    expect(r.source).toEqual({ cruva: 1, gemini: 0, caption: 0 });
  });

  test("video path: one Flash Lite call at low resolution, stored with every component, status done", async () => {
    const s = setup([hv("2", "2026-10-02")]);
    const r = await run(s.deps, OPTS);
    expect(s.downloads).toEqual(["2"]);
    expect(s.gem.calls.map((c) => c.model)).toEqual([LITE]);
    expect(s.gem.calls[0]!.body.generationConfig.mediaResolution).toBe("MEDIA_RESOLUTION_LOW");
    expect(s.gem.calls[0]!.body.generationConfig.thinkingConfig).toBeUndefined();
    expect(s.store.videos.get("2")!.status).toBe("done");
    const a = s.store.analyses.get("2")!;
    expect(a).toMatchObject({ source: "gemini", model: LITE, transcript: "t", content_type: "talking head", theme: "product_demo", prompt_version: promptVersion(config(), null) });
    expect(s.store.videos.get("2")!.product_name).toBe("Glow Serum");
    expect(r.done).toBe(1);
  });

  test("a month with no brief stores null verdict columns", async () => {
    const s = setup([hv("3", "2026-10-02")]);
    await run(s.deps, OPTS);
    expect(s.store.analyses.get("3")!).toMatchObject({ brief_month: null, brief_angle: null, brief_match: null, confidence: null, evidence: null });
  });

  test("restricted post: theme from the caption, status restricted, never retried", async () => {
    const s = setup([hv("4", "2026-10-02", { title: "strapless dress hack" })], { restricted: ["4"], answer: () => themeOnly("routine") });
    await run(s.deps, OPTS);
    expect(s.store.videos.get("4")!.status).toBe("restricted");
    expect(s.store.analyses.get("4")).toMatchObject({ source: "caption", theme: "routine", transcript: null });
    s.downloads.length = 0;
    await run(s.deps, OPTS);
    expect(s.downloads).toEqual([]);
  });

  test("an oversized file is classified from its caption and never retried, like a restricted post", async () => {
    const s = setup([hv("20", "2026-10-02", { title: "wear test" })], { tooLarge: ["20"], answer: () => themeOnly("problem_solution") });
    await run(s.deps, OPTS);
    expect(s.store.videos.get("20")!.status).toBe("restricted");
    expect(s.store.analyses.get("20")!.source).toBe("caption");
    s.downloads.length = 0;
    await run(s.deps, OPTS);
    expect(s.downloads).toEqual([]);
  });

  test("a restricted post with no caption is stored with no model call", async () => {
    const s = setup([hv("21", "2026-10-02", { title: "  " })], { restricted: ["21"] });
    await run(s.deps, OPTS);
    expect(s.gem.calls).toHaveLength(0);
    expect(s.store.analyses.get("21")).toMatchObject({ source: "caption", model: "none", theme: null, cost_usd: 0 });
  });

  test("download failure leaves the video failed and retried until maxAttempts", async () => {
    const s = setup([hv("5", "2026-10-02")], { transient: ["5"], cfg: { maxAttempts: 2 } });
    await run(s.deps, OPTS);
    expect(s.store.videos.get("5")).toMatchObject({ status: "failed", attempts: 1 });
    await run(s.deps, OPTS);
    expect(s.store.videos.get("5")).toMatchObject({ status: "failed", attempts: 2 });
    s.downloads.length = 0;
    await run(s.deps, OPTS);
    expect(s.downloads).toEqual([]);
  });

  test("an answer with a theme outside the list fails the video; its call is still billed", async () => {
    const s = setup([hv("31", "2026-10-02")], { answer: () => full("tiktok-dance") });
    await run(s.deps, OPTS);
    expect(s.store.videos.get("31")).toMatchObject({ status: "failed", attempts: 1 });
    expect(s.store.analyses.has("31")).toBe(false);
    expect(s.ledger.entries).toHaveLength(1);
  });

  test("rerun analyses nothing already done but refreshes metrics without touching status", async () => {
    const s = setup([hv("6", "2026-10-02", { views: 100 })]);
    await run(s.deps, OPTS);
    const callsAfterFirst = s.gem.calls.length;
    s.setVideos([hv("6", "2026-10-02", { views: 5000, gmv: 99 })]);
    const r = await run(s.deps, OPTS);
    expect(s.gem.calls.length).toBe(callsAfterFirst);
    expect(r.selected).toBe(0);
    expect(s.store.videos.get("6")).toMatchObject({ views: 5000, gmv: 99, status: "done" });
  });

  test("videos posted before the 2026-10-01 start date are ignored", async () => {
    const s = setup([hv("7", "2026-09-30"), hv("8", "2026-10-01")]);
    const r = await run(s.deps, OPTS);
    expect(r.scanned).toBe(1);
    expect(s.store.videos.has("7")).toBe(false);
  });

  test("spend cap: stops with exit 3, leaves videos pending with attempts untouched", async () => {
    const s = setup([hv("9", "2026-10-02"), hv("10", "2026-10-03")], { cfg: { spend: { maxUsdPerWeek: 0.0001, pricesPerMTok: config().spend.pricesPerMTok } } });
    const r = await run(s.deps, OPTS);
    expect(r.exitCode).toBe(3);
    expect(s.gem.calls).toHaveLength(0);
    expect(s.store.videos.get("9")).toMatchObject({ status: "pending", attempts: 0 });
    expect(r.pending).toBe(2);
  });

  test("Gemini quota exhausted: exit 3, the rest stay pending", async () => {
    const s = setup([hv("40", "2026-10-02")]);
    s.deps.retry = undefined;
    s.deps.geminiFetcher = (async () => new Response("429 You exceeded your current quota", { status: 429 })) as unknown as typeof fetch;
    const r = await run(s.deps, OPTS);
    expect(r.exitCode).toBe(3);
    expect(r.stopReason).toMatch(/quota/);
    expect(s.store.videos.get("40")).toMatchObject({ status: "pending", attempts: 0 });
  });

  test("dry run: no writes, no downloads, no model calls, an estimate and the Cruva split", async () => {
    const s = setup([hv("11", "2026-10-02"), hv("12", "2026-10-02")], { cruva: ["11"] });
    const r = await run(s.deps, { ...OPTS, dryRun: true });
    expect(s.store.videos.size).toBe(0);
    expect(s.downloads).toEqual([]);
    expect(s.gem.calls).toHaveLength(0);
    expect(r.source).toMatchObject({ cruva: 1, gemini: 1 });
    expect(r.dryRunEstimateUsd).toBeGreaterThan(0);
  });

  test("metrics-only refreshes every video and analyses none", async () => {
    const s = setup([hv("13", "2026-10-02")]);
    await run(s.deps, { ...OPTS, metricsOnly: true });
    expect(s.store.videos.get("13")!.status).toBe("pending");
    expect(s.gem.calls).toHaveLength(0);
  });

  test("rejudge sends a video back to pending when its prompt version is stale, and only then", async () => {
    const s = setup([hv("15", "2026-10-02")]);
    await run(s.deps, OPTS);
    const before = s.gem.calls.length;
    await run(s.deps, { ...OPTS, rejudge: true });
    expect(s.gem.calls.length).toBe(before); // current version: untouched
    s.store.analyses.get("15")!.prompt_version = "old";
    await run(s.deps, { ...OPTS, rejudge: true });
    expect(s.gem.calls.length).toBeGreaterThan(before);
    expect(s.store.analyses.get("15")!.prompt_version).toBe(promptVersion(config(), null));
  });

  test("rejudge of a video Gemini already watched reads its stored text and does not download it; --rewatch downloads it", async () => {
    const s = setup([hv("16", "2026-10-02")]);
    await run(s.deps, OPTS);
    expect(s.downloads).toEqual(["16"]);
    const stored = s.store.analyses.get("16")!;
    stored.prompt_version = "old";
    s.downloads.length = 0;
    await run(s.deps, { ...OPTS, rejudge: true });
    expect(s.downloads).toEqual([]);
    const again = s.store.analyses.get("16")!;
    expect(again).toMatchObject({ source: "gemini", transcript: stored.transcript, hook: stored.hook, content_angle: stored.content_angle, content_type: stored.content_type });
    again.prompt_version = "old";
    await run(s.deps, { ...OPTS, rejudge: true, rewatch: true });
    expect(s.downloads).toEqual(["16"]);
  });

  test("a failed product-name lookup keeps the names already stored instead of blanking them", async () => {
    let up = true;
    const s = setup([hv("50", "2026-10-02")], { names: async () => { if (!up) throw new Error("503 from Cruva"); return new Map([["p1", "Glow Serum"]]); } });
    await run(s.deps, OPTS);
    expect(s.store.videos.get("50")!.product_name).toBe("Glow Serum");
    up = false;
    s.setVideos([hv("50", "2026-10-02", { views: 777 })]);
    const r = await run(s.deps, OPTS);
    expect(s.store.videos.get("50")).toMatchObject({ product_name: "Glow Serum", views: 777 });
    expect(r.degraded.join(" ")).toMatch(/product names unavailable, stored names kept/);
  });

  test("metrics Cruva did not return are stored as null, not zero", async () => {
    const s = setup([hv("51", "2026-10-02", { views: null, gmv: null, units: null }), hv("52", "2026-10-02", { views: 0, gmv: 0, units: 0 })]);
    await run(s.deps, OPTS);
    expect(s.store.videos.get("51")).toMatchObject({ views: null, gmv: null, units: null });
    expect(s.store.videos.get("52")).toMatchObject({ views: 0, gmv: 0, units: 0 });
  });

  test("a long caption reaches the model whole when a restricted post is classified from it", async () => {
    const caption = "wore the tape to a wedding and it held all night ".repeat(8).trim();
    expect(caption.length).toBeGreaterThan(200);
    const s = setup([hv("53", "2026-10-02", { title: caption })], { restricted: ["53"], answer: () => themeOnly("routine") });
    await run(s.deps, OPTS);
    expect(JSON.stringify(s.gem.calls[0]!.body.contents)).toContain(caption);
    expect(s.store.videos.get("53")!.caption).toBe(caption);
  });

  test("the run cost comes from the ledger, so a billed answer that was rejected still counts", async () => {
    const s = setup([hv("54", "2026-10-02")], { answer: () => full("tiktok-dance") });
    const r = await run(s.deps, OPTS);
    expect(r.failed).toBe(1);
    expect(s.store.analyses.size).toBe(0);
    expect(r.costUsd).toBeGreaterThan(0);
    expect(r.costUsd).toBeCloseTo(s.ledger.entries.reduce((n, e) => n + e.cost_usd, 0), 9);
    expect(r.weekCostUsd).toBeCloseTo(r.costUsd, 9);
  });

  test("the week's total includes spend recorded before this run, and --metrics-only reports it", async () => {
    const s = setup([hv("55", "2026-10-02")]);
    s.ledger.append({ at: "2026-10-06T00:00:00.000Z", video_id: "old", model: LITE, cost_usd: 2.5 });
    const m = await run(s.deps, { ...OPTS, metricsOnly: true });
    expect(m.weekCostUsd).toBe(2.5);
    expect(m.costUsd).toBe(0);
    const r = await run(s.deps, OPTS);
    expect(r.weekCostUsd).toBeCloseTo(2.5 + r.costUsd, 9);
    expect(r.costUsd).toBeGreaterThan(0);
  });

  test("--dry-run --rejudge previews the stale videos and changes nothing", async () => {
    const s = setup([hv("56", "2026-10-02"), hv("57", "2026-10-02")]);
    await run(s.deps, OPTS);
    const calls = s.gem.calls.length;
    s.store.analyses.get("56")!.prompt_version = "old";
    const r = await run(s.deps, { ...OPTS, dryRun: true, rejudge: true });
    expect(r.selected).toBe(1);
    expect(r.dryRunEstimateUsd).toBeGreaterThan(0);
    expect(s.gem.calls.length).toBe(calls);
    expect(s.store.videos.get("56")!.status).toBe("done");
    expect(s.store.analyses.get("56")!.prompt_version).toBe("old");
    // The same flags without --dry-run really do the work.
    const live = await run(s.deps, { ...OPTS, rejudge: true });
    expect(live.selected).toBe(1);
    expect(s.store.analyses.get("56")!.prompt_version).not.toBe("old");
  });

  test("onVideoDone fires once per video, whether it passed, failed or hit the spend cap", async () => {
    let done = 0;
    const s = setup([hv("60", "2026-10-02"), hv("61", "2026-10-03")], { transient: ["61"] });
    s.deps.onVideoDone = async () => { done++; };
    await run(s.deps, OPTS);
    expect(done).toBe(2);
    const capped = setup([hv("62", "2026-10-02")], { cfg: { spend: { maxUsdPerWeek: 0.0001, pricesPerMTok: config().spend.pricesPerMTok } } });
    let capDone = 0;
    capped.deps.onVideoDone = async () => { capDone++; };
    await run(capped.deps, OPTS);
    expect(capDone).toBe(1);
  });

  test("a fault the run cannot work through (halt) stops it with exit 1, spends nothing more and leaves the rest pending", async () => {
    const s = setup([hv("70", "2026-10-02"), hv("71", "2026-10-03"), hv("72", "2026-10-04")], { cfg: { concurrency: 1 } });
    let done = 0;
    s.deps.onVideoDone = async () => { done++; };
    s.deps.halt = () => (done >= 1 ? "the spend ledger could not be written 3 times in a row; stopping so spend is not left unrecorded" : null);
    const r = await run(s.deps, OPTS);
    expect(r.exitCode).toBe(1);
    expect(r.stopReason).toMatch(/spend ledger could not be written/);
    expect(r.done).toBe(1);
    expect(r.pending).toBe(2);
    expect(s.gem.calls).toHaveLength(1);
    expect(s.store.videos.get("71")).toMatchObject({ status: "pending", attempts: 0 });
  });

  test("a fault raised by the LAST video's bookkeeping is still reported: exit 1, not a clean 0", async () => {
    const s = setup([hv("76", "2026-10-02"), hv("77", "2026-10-03")], { cfg: { concurrency: 1 } });
    let done = 0;
    s.deps.onVideoDone = async () => { done++; };
    s.deps.halt = () => (done >= 2 ? "the spend ledger could not be written 3 times in a row; stopping so spend is not left unrecorded" : null);
    const r = await run(s.deps, OPTS);
    expect(r.done).toBe(2); // both videos were analysed before the fault showed
    expect(r.exitCode).toBe(1);
    expect(r.stopReason).toMatch(/spend ledger could not be written/);
  });

  test("a billed answer nobody can read counts toward the run's cost and the week's total", async () => {
    const s = setup([hv("78", "2026-10-02")], { answer: () => "this is not json" });
    const r = await run(s.deps, OPTS);
    expect(r.failed).toBe(1);
    expect(s.store.analyses.size).toBe(0);
    expect(s.ledger.entries).toHaveLength(1);
    expect(r.costUsd).toBeGreaterThan(0);
    expect(r.weekCostUsd).toBeCloseTo(r.costUsd, 9);
  });

  test("an address block is retried on later runs and only falls back to the caption on the last allowed attempt", async () => {
    const s = setup([hv("80", "2026-10-02", { title: "wedding dress hack" })], { blocked: ["80"], answer: () => themeOnly("routine") }); // maxAttempts 3
    await run(s.deps, OPTS);
    expect(s.store.videos.get("80")).toMatchObject({ status: "failed", attempts: 1 });
    expect(s.store.analyses.has("80")).toBe(false);
    await run(s.deps, OPTS);
    expect(s.store.videos.get("80")).toMatchObject({ status: "failed", attempts: 2 });
    await run(s.deps, OPTS); // third and last attempt
    expect(s.store.videos.get("80")!.status).toBe("restricted");
    expect(s.store.analyses.get("80")).toMatchObject({ source: "caption", theme: "routine" });
    s.downloads.length = 0;
    await run(s.deps, OPTS);
    expect(s.downloads).toEqual([]); // settled: never tried again
  });

  test("a post-level restriction is still settled on the first attempt, not retried", async () => {
    const s = setup([hv("81", "2026-10-02", { title: "x" })], { restricted: ["81"] });
    await run(s.deps, OPTS);
    expect(s.store.videos.get("81")!.status).toBe("restricted");
  });

  test("a failed rejudge keeps its attempts: repeating --rejudge cannot keep re-buying a video that fails", async () => {
    let failRejudge = false;
    const s = setup([hv("82", "2026-10-02")], { answer: (_m, c) => (failRejudge && c.body.contents[0].parts.length === 1 ? full("not-a-theme") : c.body.contents[0].parts.length > 1 ? full() : themeOnly()) });
    await run(s.deps, OPTS);
    expect(s.store.videos.get("82")!.status).toBe("done");
    s.store.analyses.get("82")!.prompt_version = "old";
    failRejudge = true;
    const calls = () => s.gem.calls.length;
    const before = calls();
    for (const expected of [1, 2, 3]) {
      await run(s.deps, { ...OPTS, rejudge: true });
      expect(s.store.videos.get("82")).toMatchObject({ status: "failed", attempts: expected });
    }
    expect(calls() - before).toBe(3);
    await run(s.deps, { ...OPTS, rejudge: true }); // out of attempts: no further paid call
    await run(s.deps, { ...OPTS, rejudge: true });
    expect(calls() - before).toBe(3);
    expect(s.store.videos.get("82")).toMatchObject({ status: "failed", attempts: 3 });
    expect(s.store.analyses.get("82")!.prompt_version).toBe("old"); // the old, working analysis is still there
  });

  test("a rejudge of a DONE video starts fresh, and a dry run counts it without changing it", async () => {
    const s = setup([hv("83", "2026-10-02")]);
    await run(s.deps, OPTS);
    s.store.analyses.get("83")!.prompt_version = "old";
    const dry = await run(s.deps, { ...OPTS, dryRun: true, rejudge: true });
    expect(dry.selected).toBe(1);
    expect(s.store.videos.get("83")).toMatchObject({ status: "done", attempts: 0 });
    const live = await run(s.deps, { ...OPTS, rejudge: true });
    expect(live.done).toBe(1);
    expect(s.store.analyses.get("83")!.prompt_version).not.toBe("old");
  });

  test("a bookkeeping write that fails stops new work, but every call already started finishes and is charged before run() rejects", async () => {
    const s = setup([hv("84", "2026-10-02"), hv("85", "2026-10-03"), hv("86", "2026-10-04")], { cfg: { concurrency: 2 } });
    const realSave = s.store.saveAnalysis.bind(s.store);
    let slowSaved = false;
    s.store.saveAnalysis = async (row) => {
      if (row.video_id === "84") throw new Error("database write failed");
      await new Promise((r) => setTimeout(r, 60)); // 85 is still mid-flight when 84 fails
      await realSave(row);
      slowSaved = true;
    };
    s.store.setStatus = async () => { throw new Error("database write failed"); }; // the cleanup write fails too
    await expect(run(s.deps, OPTS)).rejects.toThrow(/database write failed/);
    expect(slowSaved).toBe(true); // run() did not reject until 85 had finished
    expect(s.ledger.entries.map((e) => e.video_id).sort()).toEqual(["84", "85"]); // both started calls are charged; 86 never started
  });

  test("a spend-cap stop is still exit 3, not a fault", async () => {
    const s = setup([hv("73", "2026-10-02")], { cfg: { spend: { maxUsdPerWeek: 0.0001, pricesPerMTok: config().spend.pricesPerMTok } } });
    s.deps.halt = () => null;
    expect((await run(s.deps, OPTS)).exitCode).toBe(3);
  });

  test("a video with no usable post date is left out and the run says so", async () => {
    const s = setup([hv("74", "2026-10-02"), hv("75", "")]);
    const r = await run(s.deps, OPTS);
    expect(r.scanned).toBe(1);
    expect(s.store.videos.has("75")).toBe(false);
    expect(r.degraded.join(" ")).toMatch(/1 video\(s\) skipped: Cruva returned no usable post date/);
  });

  test("limit and maxNewPerRun cap the batch, oldest first", async () => {
    const s = setup([hv("a", "2026-10-03"), hv("b", "2026-10-01"), hv("c", "2026-10-02")]);
    await run(s.deps, { ...OPTS, limit: 2 });
    expect([...s.store.analyses.keys()].sort()).toEqual(["b", "c"]);
  });
});

describe("run, brief mode", () => {
  const hasBrief = (c: { body: any }) => String(c.body.systemInstruction?.parts?.[0]?.text ?? JSON.stringify(c.body)).includes('ANGLE "night_routine"');

  test("a month with a brief: the verdict is stored with its month; a month without one gets none", async () => {
    const s = setup([hv("1", "2026-10-03"), hv("2", "2026-11-03")], {
      briefsDir: BRIEFS,
      answer: (_m, c) => ({ ...(c.body.contents[0].parts.length > 1 ? full("routine") : themeOnly("routine")), ...(hasBrief(c) ? verdict() : {}) }),
    });
    await run(s.deps, OPTS);
    expect(s.store.analyses.get("1")!).toMatchObject({ brief_month: "2026-10", brief_angle: "night_routine", brief_match: "strong", confidence: 0.9, evidence: "my last step every night" });
    expect(s.store.analyses.get("1")!.prompt_version).toMatch(/:2026-10:[0-9a-f]{8}$/);
    expect(s.store.analyses.get("2")!).toMatchObject({ brief_month: null, brief_angle: null, confidence: null });
    expect(s.store.analyses.get("2")!.prompt_version).toMatch(/:no-brief$/);
  });

  test("a brief that arrives later re-judges that month's done videos from stored text, without a download or --rejudge", async () => {
    const s = setup([hv("1", "2026-10-03")], {
      answer: (_m, c) => ({ ...(c.body.contents[0].parts.length > 1 ? full("routine") : themeOnly("routine")), ...(hasBrief(c) ? verdict("glow_test", "partial", 0.6) : {}) }),
    });
    await run(s.deps, OPTS);
    expect(s.downloads).toEqual(["1"]);
    expect(s.store.analyses.get("1")!.brief_angle).toBeNull();
    s.deps.briefsDir = BRIEFS;
    const r = await run(s.deps, OPTS);
    expect(r.briefRepended).toBe(1);
    expect(s.downloads).toEqual(["1"]); // judged from the stored transcript, not re-watched
    expect(s.store.analyses.get("1")!).toMatchObject({ brief_month: "2026-10", brief_angle: "glow_test", brief_match: "partial", transcript: "t" });
    const again = await run(s.deps, OPTS);
    expect(again.briefRepended).toBe(0); // stable once judged against the current brief
  });

  test("a verdict from the caption alone is capped at captionConfidenceCap", async () => {
    const s = setup([hv("1", "2026-10-03")], { briefsDir: BRIEFS, restricted: ["1"], answer: () => ({ ...themeOnly("routine"), ...verdict("night_routine", "strong", 0.95) }) });
    await run(s.deps, OPTS);
    expect(s.store.analyses.get("1")!).toMatchObject({ source: "caption", brief_angle: "night_routine", confidence: 0.5 });
  });

  test("optional confirm model: a flagged verdict is re-judged and both calls are charged; no brief means no confirm", async () => {
    const cfg = {
      models: { primary: LITE, mediaResolution: "MEDIA_RESOLUTION_LOW" as const, confirm: FLASH, confirmThinking: "minimal" },
      confirmWhen: { anyAngle: true, confidenceBelow: 0.75, onMatch: ["partial" as const], onError: true },
      spend: { maxUsdPerWeek: 8, pricesPerMTok: { [LITE]: { in: 0.3, out: 2.5 }, [FLASH]: { in: 1.5, out: 9 } } },
    };
    const s = setup([hv("1", "2026-10-03"), hv("2", "2026-11-03")], {
      briefsDir: BRIEFS,
      cfg,
      answer: (m, c) => ({ ...(c.body.contents[0].parts.length > 1 ? full("routine") : themeOnly("routine")), ...(hasBrief(c) ? verdict("night_routine", m === FLASH ? "strong" : "partial", 0.8) : {}) }),
    });
    const r = await run(s.deps, OPTS);
    expect(r.confirmCalls).toBe(1);
    expect(s.store.analyses.get("1")!).toMatchObject({ model: FLASH, brief_match: "strong" });
    expect(s.store.analyses.get("2")!.model).toBe(LITE);
    expect(s.gem.calls.filter((c) => c.model === FLASH)).toHaveLength(1);
    expect(s.ledger.entries.map((e: any) => e.model).sort()).toEqual([FLASH, LITE, LITE]);
  });
});
