import { describe, expect, test } from "bun:test";
import { contentFromRow, cruvaComponents, cruvaText, hasCruvaAnalysis, hasStoredText, storedTextBlock } from "../lib/cruva-analysis.ts";

const row = (over: Record<string, unknown> = {}) => ({
  video_id: "1",
  handle: "h",
  post_time: "10/03/2026",
  transcript: "I wore this tape under a backless dress for nine hours",
  on_screen_text: "NO BRA NEEDED",
  analysis_time: "2026-10-04T10:00:00Z",
  hooks: [{ hook: "low", explanation: "", score: 3 }, { hook: "Backless dress, no bra…", explanation: "", score: 9 }],
  top_selling_points: [{ selling_point: "all-day hold", explanation: "", score: 8 }],
  content_overview: "Applies the tape, then shows the dress from behind.",
  tone: "confident",
  language: "en",
  ...over,
});

describe("Cruva-first", () => {
  test("analysed = analysis_time plus a transcript or on-screen text", () => {
    expect(hasCruvaAnalysis(contentFromRow(row()))).toBe(true);
    expect(hasCruvaAnalysis(contentFromRow(row({ transcript: null })))).toBe(true); // on-screen text alone is enough
    expect(hasCruvaAnalysis(contentFromRow(row({ transcript: null, on_screen_text: null })))).toBe(false);
    expect(hasCruvaAnalysis(contentFromRow(row({ analysis_time: null })))).toBe(false);
    expect(hasCruvaAnalysis(undefined)).toBe(false);
  });

  test("components are Cruva's own, verbatim: best-scored hook, selling points, overview, tone", () => {
    const c = cruvaComponents(contentFromRow(row())!);
    expect(c.hook).toBe("Backless dress, no bra…");
    expect(c.selling_points).toEqual(["all-day hold"]);
    expect(c.content_angle).toBe("Applies the tape, then shows the dress from behind.");
    expect(c.tone).toBe("confident");
    expect(c.transcript).toContain("nine hours");
    expect(c.content_type).toBeNull();
  });

  test("the text the model reads carries transcript, on-screen text and caption", () => {
    const t = cruvaText(contentFromRow(row())!, "my caption #examplebrand");
    expect(t).toContain("TRANSCRIPT:");
    expect(t).toContain("ON-SCREEN TEXT: NO BRA NEEDED");
    expect(t).toContain("CAPTION: my caption");
  });

  test("a stored Gemini watch is reusable text; a Cruva or caption row is not", () => {
    const p = { video_id: "1", source: "gemini" as const, transcript: "t", on_screen_text: null, language: "en", hook: "h", selling_points: ["s"], content_angle: "a", content_type: "demo", tone: "x" };
    expect(hasStoredText(p)).toBe(true);
    expect(hasStoredText({ ...p, source: "cruva" })).toBe(false);
    expect(hasStoredText({ ...p, transcript: " ", on_screen_text: null })).toBe(false);
    expect(storedTextBlock(p, "cap")).toBe("TRANSCRIPT: t\nHOOK: h\nSELLING POINTS: s\nOVERVIEW: a\nCAPTION: cap");
  });
});
