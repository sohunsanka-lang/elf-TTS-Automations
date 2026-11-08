import { describe, expect, test } from "bun:test";
import { comparePatterns, type PatternInput } from "./patterns.ts";
import type { VideoAnalysis } from "./video-history.ts";

const an = (o: Partial<VideoAnalysis>): VideoAnalysis => ({
  hooks: [], sellingPoints: [], tone: null, lighting: null, integration: null,
  faceVisible: null, productIn3s: null, productScreenSec: null, onScreenText: false, ...o,
});
const row = (i: number, metric: number, a?: Partial<VideoAnalysis>): PatternInput =>
  ({ handle: `h${i}`, url: `u${i}`, metric, ...(a ? { an: an(a) } : {}) });

describe("comparePatterns", () => {
  test("too few analysed videos → not enough, no patterns", () => {
    const b = comparePatterns([row(1, 5, {}), row(2, 4, {}), row(3, 3)]);
    expect(b.enough).toBe(false);
    expect(b.analysed).toBe(2);
    expect(b.total).toBe(3);
    expect(b.attrs).toEqual([]);
  });

  test("top half vs bottom half: over-represented values, flag rates, median screen time, hooks", () => {
    const rows = [
      row(1, 10, { integration: "demo", tone: "casual", productIn3s: true, faceVisible: true, productScreenSec: 20, onScreenText: true,
        hooks: [{ hook: "Stop wasting money", score: 9 }], sellingPoints: [{ point: "Bulk value", score: 9 }] }),
      row(2, 9, { integration: "demo", tone: "casual", productIn3s: true, faceVisible: false, productScreenSec: 18,
        hooks: [{ hook: "stop wasting money", score: 8 }, { hook: "Year's supply", score: 8 }], sellingPoints: [{ point: "Soft", score: 7 }] }),
      row(3, 8, { integration: "review", tone: "casual", productIn3s: false, productScreenSec: 16 }),
      row(4, 3, { integration: "review", tone: "energetic", productIn3s: false, faceVisible: true, productScreenSec: 6 }),
      row(5, 2, { integration: "review", tone: "casual", productIn3s: false, faceVisible: true, productScreenSec: 4 }),
      row(6, 1, { integration: "mention", tone: "energetic", productIn3s: true, productScreenSec: 2 }),
      row(7, 50),
    ];
    const b = comparePatterns(rows);
    expect(b.enough).toBe(true);
    expect([b.analysed, b.winnersN, b.othersN, b.total]).toEqual([6, 3, 3, 7]);
    expect(b.attrs.find((a) => a.label === "Product shown as")).toEqual({ label: "Product shown as", value: "demo", win: 2 / 3, other: 0 });
    expect(b.attrs.find((a) => a.label === "Tone")).toEqual({ label: "Tone", value: "casual", win: 1, other: 1 / 3 });
    expect(b.attrs.map((a) => a.label)).toEqual(["Tone", "Product shown as"]); // no lighting data → no line
    expect(b.flags[0]).toEqual({ label: "Product on screen in the first 3 seconds", win: 2 / 3, other: 1 / 3 });
    expect(b.flags[1]).toEqual({ label: "Creator's face on camera", win: 0.5, other: 1 });
    expect(b.screenSec).toEqual({ win: 18, other: 4 });
    expect(b.hooks.map((h) => h.hook)).toEqual(["Stop wasting money", "Year's supply"]);
    expect(b.points.map((p) => p.point)).toEqual(["Bulk value", "Soft"]);
  });
});
