import { describe, expect, test } from "bun:test";
import { classify, ClassifyError, normalizeLanguage, validate, type ClassifyCtx } from "../lib/classify.ts";
import { withRetry } from "../lib/media/retry.ts";
import { memoryLedger, SpendCapError, SpendGuard } from "../lib/spend.ts";
import { config, fakeGemini, full, LITE, passthrough, themeOnly } from "./helpers.ts";

const video = { kind: "video", bytes: new Uint8Array([1, 2, 3]) } as const;
const guardWith = (ledger = memoryLedger(), cap = 8) => new SpendGuard(ledger, cap, config().spend.pricesPerMTok, () => new Date("2026-10-06T12:00:00Z"));
const ctx = (fetcher: typeof fetch, over: Partial<ClassifyCtx> = {}): ClassifyCtx => ({
  apiKey: "K",
  config: config(),
  brief: null,
  guard: guardWith(),
  videoId: "v1",
  fetcher,
  retry: passthrough,
  ...over,
});

describe("classify", () => {
  test("one call to Flash Lite, low resolution, no thinking config, no second model", async () => {
    const g = fakeGemini(() => full());
    const o = await classify(video, ctx(g.fetcher));
    expect(g.calls.map((c) => c.model)).toEqual([LITE]);
    expect(g.calls[0]!.body.generationConfig.mediaResolution).toBe("MEDIA_RESOLUTION_LOW");
    expect(g.calls[0]!.body.generationConfig.thinkingConfig).toBeUndefined();
    expect(g.calls[0]!.body.generationConfig.temperature).toBe(0);
    expect(o.model).toBe(LITE);
    expect(o.answer.transcript).toBe("t");
  });

  test("non-JSON text from the model is an error, not a stored answer", async () => {
    const g = fakeGemini(() => "not json at all");
    await expect(classify(video, ctx(g.fetcher))).rejects.toThrow(/non-JSON/);
  });

  test("a billed answer that cannot be read (not JSON, or no text part) is charged to the ledger", async () => {
    const notJson = memoryLedger();
    const g = fakeGemini(() => "not json at all");
    await expect(classify(video, ctx(g.fetcher, { guard: guardWith(notJson) }))).rejects.toThrow(/non-JSON/);
    expect(notJson.entries).toHaveLength(1);
    expect(notJson.entries[0]).toMatchObject({ video_id: "v1", model: LITE });
    expect(notJson.entries[0]!.cost_usd).toBeGreaterThan(0);

    // A 200 with no candidates at all (a blocked or empty answer) still reports usage.
    const noText = memoryLedger();
    const empty = (async () => new Response(JSON.stringify({ candidates: [], usageMetadata: { promptTokenCount: 4000, candidatesTokenCount: 0, thoughtsTokenCount: 0 } }), { status: 200 })) as unknown as typeof fetch;
    await expect(classify(video, ctx(empty, { guard: guardWith(noText) }))).rejects.toThrow(/no text part/);
    expect(noText.entries).toHaveLength(1);
    expect(noText.entries[0]!.cost_usd).toBeCloseTo((4000 * 0.3) / 1_000_000, 9);
  });

  test("a billed unreadable answer is never retried, even when the model's own text looks like a transient error", async () => {
    const ledger = memoryLedger();
    let calls = 0;
    const g = fakeGemini(() => { calls++; return "HTTP 503 UNAVAILABLE please retry"; });
    // The real retry wrapper, with no waiting.
    const retry = <T,>(fn: () => Promise<T>) => withRetry(fn, 4, 1, async () => {});
    await expect(classify(video, ctx(g.fetcher, { guard: guardWith(ledger), retry }))).rejects.toThrow(/non-JSON/);
    expect(calls).toBe(1);
    expect(ledger.entries).toHaveLength(1);
  });

  test("a theme outside the list is rejected", async () => {
    const g = fakeGemini(() => full("tiktok-dance"));
    await expect(classify(video, ctx(g.fetcher))).rejects.toThrow(ClassifyError);
  });

  test("an HTTP error reports no usage, so it costs nothing and frees its reservation", async () => {
    const ledger = memoryLedger();
    const g = fakeGemini(() => { throw new Error("boom"); });
    await expect(classify(video, ctx(g.fetcher, { guard: guardWith(ledger) }))).rejects.toThrow(/HTTP 400/);
    expect(ledger.entries).toHaveLength(0);
  });

  test("a call whose answer is rejected is still billed to the ledger", async () => {
    const ledger = memoryLedger();
    const g = fakeGemini(() => full("tiktok-dance"));
    await expect(classify(video, ctx(g.fetcher, { guard: guardWith(ledger) }))).rejects.toThrow(ClassifyError);
    expect(ledger.entries.map((e) => e.model)).toEqual([LITE]);
    expect(ledger.entries[0]!.cost_usd).toBeGreaterThan(0);
  });

  test("spend cap stops before any request", async () => {
    const g = fakeGemini(() => full());
    const ledger = memoryLedger();
    ledger.append({ at: "2026-10-06T00:00:00.000Z", video_id: "x", model: LITE, cost_usd: 7.9999 });
    await expect(classify(video, ctx(g.fetcher, { guard: guardWith(ledger) }))).rejects.toThrow(SpendCapError);
    expect(g.calls).toHaveLength(0);
  });

  test("three concurrent videos with room for one call: only one call is made", async () => {
    const room = guardWith().estimate(LITE, "video") * 1.5;
    const guard = guardWith(memoryLedger(), room);
    const g = fakeGemini(() => full());
    const results = await Promise.allSettled([1, 2, 3].map((n) => classify(video, ctx(g.fetcher, { guard, videoId: `v${n}` }))));
    expect(g.calls).toHaveLength(1);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected" && r.reason instanceof SpendCapError)).toHaveLength(2);
  });

  test("text input sends no media and no mediaResolution, and asks for the theme only", async () => {
    const g = fakeGemini(() => themeOnly());
    await classify({ kind: "text", text: "TRANSCRIPT: hi" }, ctx(g.fetcher));
    const b = g.calls[0]!.body;
    expect(b.generationConfig.mediaResolution).toBeUndefined();
    expect(JSON.stringify(b.contents)).toContain("TRANSCRIPT: hi");
    expect(b.generationConfig.responseSchema.required).toEqual(["theme"]);
  });
});

describe("validate", () => {
  test("language is stored as a code or null", () => {
    expect(normalizeLanguage("Spanish")).toBe("es");
    expect(normalizeLanguage(" english ")).toBe("en");
    expect(normalizeLanguage("ne")).toBe("ne");
    expect(normalizeLanguage("")).toBeNull();
    expect(normalizeLanguage(undefined)).toBeNull();
    expect(validate({ ...full(), language: "spanish" }, config(), null).language).toBe("es");
  });
  test("a missing theme is rejected", () => {
    expect(() => validate({ transcript: "t" }, config(), null)).toThrow(/theme/);
    expect(() => validate(null, config(), null)).toThrow(/not an object/);
  });
});

describe("validate, brief mode", () => {
  const { loadBrief } = require("../lib/prompt.ts");
  const { BRIEFS } = require("./helpers.ts");
  const brief = loadBrief("2026-10", BRIEFS);
  const ok = { theme: "routine", brief_angle: "night_routine", brief_match: "strong", confidence: 1.4, evidence: "e" };
  test("an angle outside the brief, a bad match, or a contradiction is refused; confidence is clamped", () => {
    expect(validate({ ...ok }, config(), brief).confidence).toBe(1);
    expect(() => validate({ ...ok, brief_angle: "made_up" }, config(), brief)).toThrow(/brief_angle/);
    expect(() => validate({ ...ok, brief_match: "maybe" }, config(), brief)).toThrow(/brief_match/);
    expect(() => validate({ ...ok, brief_angle: "none" }, config(), brief)).toThrow(/contradicts/);
    expect(() => validate({ ...ok, confidence: "high" }, config(), brief)).toThrow(/confidence/);
  });
});
