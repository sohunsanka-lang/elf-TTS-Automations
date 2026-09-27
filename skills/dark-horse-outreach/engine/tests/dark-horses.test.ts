import { test, expect, describe } from "bun:test";
import { resolvePicks, diffWindows, resolveThresholds, prospects, buildCsv, type CreatorRow } from "../lib/dark-horses.ts";
import { twoWeeks } from "../lib/windows.ts";

const row = (handle: string, gmv: number, follower_cnt = 5_000): CreatorRow => ({ handle, gmv, follower_cnt, med_gmv_revenue: 0, category: [] });

describe("resolvePicks", () => {
  const rows = [
    { product_id: "a", product_name: "Bloom Nutrition Daily Hydration Sticks", shop_name: "Bloom Nutrition", gmv: 20_000 },
    { product_id: "b", product_name: "Bloom Nutrition Clear Protein", shop_name: "Bloom Nutrition", gmv: 100_000 },
    { product_id: "c", product_name: "Myprotein Protein Water", shop_name: "MYPROTEIN", gmv: 29_000 },
  ];
  test("top-GMV match wins when a needle hits two products", () => {
    const { picks } = resolvePicks(rows, [{ brand: "Bloom", needles: ["bloom nutrition"] }]);
    expect(picks[0]!.product_id).toBe("b");
  });
  test("empty needles fall back to the brand name; misses are reported", () => {
    const { picks, unmatched } = resolvePicks(rows, [{ brand: "MYPROTEIN", needles: [] }, { brand: "Levels", needles: ["levels"] }]);
    expect(picks.map((p) => p.product_id)).toEqual(["c"]);
    expect(unmatched).toEqual(["Levels"]);
  });
});

describe("diffWindows", () => {
  const th = resolveThresholds({ minWeek1Gmv: 20, minWeek2Gmv: 200 });
  test("keeps the floor-to-ceiling growth band only", () => {
    const w1 = [row("keep", 100), row("tiny", 5), row("flat", 300), row("big", 2_000), row("gone", 100)];
    const w2 = [row("keep", 400), row("tiny", 900), row("flat", 320), row("big", 20_000), row("new", 5_000)];
    const { kept, stats } = diffWindows("X", "P", w1, w2, th);
    expect(kept.map((k) => k.handle)).toEqual(["keep"]);
    expect(stats).toMatchObject({ both: 4, belowFloor: 1, grew: 2, excludedBig: 1, kept: 1 });
  });
  test("equal growth sorts by handle (deterministic)", () => {
    const { kept } = diffWindows("X", "P", [row("b", 100), row("a", 100)], [row("b", 300), row("a", 300)], th);
    expect(kept.map((k) => k.handle)).toEqual(["a", "b"]);
  });
  test("a zero week-1 floor never divides by zero", () => {
    const { kept } = diffWindows("X", "P", [row("z", 0)], [row("z", 500)], resolveThresholds({ minWeek1Gmv: 0 }));
    expect(kept).toEqual([]);
  });
});

test("prospects collapses a handle ramping on two brands into one row", () => {
  const th = resolveThresholds({ minWeek1Gmv: 20, minWeek2Gmv: 200 });
  const a = diffWindows("A", "PA", [row("h", 100)], [row("h", 400)], th).kept;
  const b = diffWindows("B", "PB", [row("h", 100)], [row("h", 300)], th).kept;
  const p = prospects([...a, ...b]);
  expect(p.length).toBe(1);
  expect(p[0]!.source_brands).toEqual(["A", "B"]);
  expect(buildCsv([...a, ...b]).trim().split("\n").length).toBe(3);
});

test("twoWeeks: week 2 ends on the Saturday, week 1 is the week before; non-Saturday throws", () => {
  expect(twoWeeks(new Date(), "2026-09-19")).toEqual({
    lastSat: "2026-09-19",
    week1: { from: "2026-09-06", to: "2026-09-12" },
    week2: { from: "2026-09-13", to: "2026-09-19" },
  });
  expect(() => twoWeeks(new Date(), "2026-09-18")).toThrow(/not a Saturday/);
});
