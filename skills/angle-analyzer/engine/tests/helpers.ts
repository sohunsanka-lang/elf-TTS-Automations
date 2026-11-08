import { join, resolve } from "node:path";
import { loadConfig } from "../angle-analyzer.ts";
import type { AnalyzerConfig } from "../lib/types.ts";

export const ROOT = resolve(import.meta.dir, "../../../..");
export const CONFIG_PATH = join(import.meta.dir, "fixtures/config.json");
/** A briefs dir holding fixtures/briefs/2026-10.json, and one that holds nothing. */
export const BRIEFS = join(import.meta.dir, "fixtures/briefs");
export const NO_BRIEFS = join(import.meta.dir, "fixtures/no-briefs");
export const FLASH = "gemini-3.5-flash";
export const verdict = (brief_angle = "night_routine", brief_match = "strong", confidence = 0.9) => ({ brief_angle, brief_match, confidence, evidence: "my last step every night" });
export const config = (over: Partial<AnalyzerConfig> = {}): AnalyzerConfig => ({ ...loadConfig(CONFIG_PATH), ...over });

export const LITE = "gemini-3.5-flash-lite";

export interface GeminiCall {
  model: string;
  body: any;
}

/**
 * A fake Gemini. `answer(model, call)` returns the JSON the model "says", or throws to simulate an
 * HTTP error, or returns a string to simulate non-JSON text.
 */
export function fakeGemini(answer: (model: string, call: GeminiCall) => unknown, usage = { promptTokenCount: 4000, candidatesTokenCount: 200, thoughtsTokenCount: 0 }) {
  const calls: GeminiCall[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    const model = /models\/([^:]+):generateContent/.exec(String(url))![1]!;
    const call = { model, body: JSON.parse(String(init.body)) };
    calls.push(call);
    try {
      const a = answer(model, call);
      const text = typeof a === "string" ? a : JSON.stringify(a);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }], usageMetadata: usage }), { status: 200 });
    } catch (e) {
      return new Response((e as Error).message, { status: 400 });
    }
  }) as unknown as typeof fetch;
  return { calls, fetcher };
}

export const themeOnly = (theme = "product_demo") => ({ theme });
export const full = (theme = "product_demo") => ({
  transcript: "t",
  on_screen_text: "o",
  language: "en",
  hook: "h",
  selling_points: ["s"],
  content_angle: "a",
  content_type: "talking head",
  tone: "calm",
  theme,
});
export const passthrough = <T>(fn: () => Promise<T>) => fn();
