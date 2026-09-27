import { test, expect, describe } from "bun:test";
import { tierOf, groupByTier, TIER_BOUNDS } from "../lib/tiers.ts";

describe("tierOf: thresholds match the library follower mix (<10K, 10K-100K, >=100K)", () => {
  test("bounds", () => {
    expect(TIER_BOUNDS).toEqual({ midFrom: 10_000, bigFrom: 100_000 });
    expect(tierOf(0)).toBe("micro");
    expect(tierOf(9_999)).toBe("micro");
    expect(tierOf(10_000)).toBe("mid");
    expect(tierOf(99_999)).toBe("mid");
    expect(tierOf(100_000)).toBe("big");
    expect(tierOf(NaN)).toBe("micro");
  });
  test("groupByTier keeps input order inside each tier", () => {
    const g = groupByTier([{ follower_cnt: 5 }, { follower_cnt: 50_000 }, { follower_cnt: 3 }, { follower_cnt: 1e6 }]);
    expect(g.micro.map((r) => r.follower_cnt)).toEqual([5, 3]);
    expect(g.mid.length).toBe(1);
    expect(g.big.length).toBe(1);
  });
});
