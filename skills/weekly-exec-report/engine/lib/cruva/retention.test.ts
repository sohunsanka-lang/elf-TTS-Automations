import { describe, expect, test } from "bun:test";
import { firstPosts, windowRetention, monthlyCohorts, settledCohorts, displayCohorts, mondayWeeks } from "./retention.ts";
import type { HistVideo } from "./video-history.ts";

const v = (handle: string, posted: string, gmv = 0): HistVideo => ({ id: `${handle}-${posted}-${gmv}`, handle, posted, gmv, units: 0, views: 0, product: null, url: "", title: "" });

describe("windowRetention", () => {
  const vids = [
    v("a", "2026-09-02"), v("a", "2026-09-10"), // retained
    v("b", "2026-09-03"),                        // churned
    v("c", "2026-09-11"),                        // new
    v("d", "2026-08-01"), v("d", "2026-09-12"),  // reactivated
  ];
  const r = windowRetention(vids, firstPosts(vids), { from: "2026-09-09", to: "2026-09-15" }, { from: "2026-09-02", to: "2026-09-08" });
  test("counts every bucket", () => {
    expect(r.active).toBe(3);
    expect(r.new).toBe(1);
    expect(r.returning).toBe(2);
    expect(r.retained).toBe(1);
    expect(r.reactivated).toBe(1);
    expect(r.churned).toBe(1);
    expect(r.activePrevious).toBe(2);
    expect(r.retentionPct).toBe(50);
  });
  test("retention is null, not zero, when the previous window is empty", () => {
    const q = windowRetention([v("a", "2026-09-10")], firstPosts([v("a", "2026-09-10")]), { from: "2026-09-09", to: "2026-09-15" }, { from: "2026-09-02", to: "2026-09-08" });
    expect(q.retentionPct).toBeNull();
  });
});

describe("monthlyCohorts", () => {
  const vids = [
    v("x", "2025-10-05"), v("x", "2025-12-01"),            // censored month, dropped
    v("a", "2026-06-02"), v("a", "2026-07-02", 10), v("a", "2026-08-02"),
    v("b", "2026-06-20"), v("b", "2026-08-20", 5),
    v("c", "2026-09-01"), v("a", "2026-09-03"),
  ];
  const rows = monthlyCohorts(vids, firstPosts(vids), { firstFullMonth: "2025-11", currentMonth: "2026-09" });
  test("drops cohorts before the first full month", () => {
    expect(rows.map((r) => r.cohort)).toEqual(["2026-06", "2026-09"]);
  });
  test("posted and earned retention per offset", () => {
    const jun = rows[0]!;
    expect(jun.size).toBe(2);
    expect(jun.posted[1]).toBe(50);
    expect(jun.earned[1]).toBe(50);
    expect(jun.posted[2]).toBe(100);
    expect(jun.earned[2]).toBe(50);
    expect(jun.partial).toEqual([3]);
  });
  test("settled cohorts need a complete month+2", () => {
    expect(settledCohorts(rows).map((r) => r.cohort)).toEqual(["2026-06"]);
  });
});

describe("displayCohorts", () => {
  // a report in November: Aug is settled, Sep has month+2 running, Oct has month+1 running
  const vids = [
    v("x", "2025-10-05"),
    v("j", "2026-06-03"), v("j", "2026-07-03"), v("j", "2026-08-03"),
    v("a", "2026-08-02"), v("a", "2026-09-02", 4), v("a", "2026-10-02"),
    v("s", "2026-09-05"), v("s", "2026-10-05", 7), v("s", "2026-11-03"),
    v("o", "2026-10-10"), v("o", "2026-11-04"),
    v("n", "2026-11-06"),
  ];
  const rows = monthlyCohorts(vids, firstPosts(vids), { firstFullMonth: "2025-11", currentMonth: "2026-11" });
  test("settled cohorts stop at Aug, the newest with a finished month+2", () => {
    expect(settledCohorts(rows).map((r) => r.cohort)).toEqual(["2026-06", "2026-08"]);
  });
  test("shown cohorts add Sep and Oct with their running months marked partial, and skip Nov (no month+1 yet)", () => {
    const shown = displayCohorts(rows);
    expect(shown.map((r) => r.cohort)).toEqual(["2026-06", "2026-08", "2026-09", "2026-10"]);
    expect(shown[2]!.partial).toEqual([2]);
    expect(shown[2]!.posted[1]).toBe(100);
    expect(shown[2]!.earned[1]).toBe(100);
    expect(shown[3]!.partial).toEqual([1]);
    expect(shown[3]!.posted[2]).toBeUndefined();
  });
  test("with nothing settled yet, every cohort past month+1 is shown", () => {
    const early = monthlyCohorts(vids, firstPosts(vids), { firstFullMonth: "2026-09", currentMonth: "2026-11" });
    expect(displayCohorts(early).map((r) => r.cohort)).toEqual(["2026-09", "2026-10"]);
  });
});

describe("mondayWeeks", () => {
  test("ends on the Sunday on or before the last day", () => {
    expect(mondayWeeks("2026-09-23", 2)).toEqual([
      { from: "2026-09-07", to: "2026-09-13" },
      { from: "2026-09-14", to: "2026-09-20" },
    ]);
    expect(mondayWeeks("2026-09-20", 1)).toEqual([{ from: "2026-09-14", to: "2026-09-20" }]);
  });
});
