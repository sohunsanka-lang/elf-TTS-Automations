import { describe, expect, test } from "bun:test";
import { CRM_OFFSET_CAP, crmAtOrAbove } from "../tiers.ts";

// A fake /affiliate/crm/list: inclusive min/max on med_gmv_revenue, sorted high to low, 100 a page, and the
// real 2026-11-30 failure (page 101 is refused) whatever the band holds.
function fakeCrm(gmvs: number[]) {
  const all = gmvs.map((g, i) => ({ creator_id: `c${i}`, handle: `H${i}`, med_gmv_revenue: g, video_count: i % 3 }));
  const calls: Array<{ min: number; max: number | null; page: number }> = [];
  const fetch = async (band: { min: number; max: number | null }, page: number) => {
    calls.push({ ...band, page });
    if ((page - 1) * 100 >= CRM_OFFSET_CAP) throw new Error("Cruva /affiliate/crm/list -> 400: Maximum offset is 10000");
    const rows = all.filter((x) => x.med_gmv_revenue >= band.min && (band.max === null || x.med_gmv_revenue <= band.max)).sort((a, b) => b.med_gmv_revenue - a.med_gmv_revenue);
    return { rows: rows.slice((page - 1) * 100, page * 100), total: rows.length, hasMore: page * 100 < rows.length };
  };
  return { fetch, calls };
}

describe("crmAtOrAbove: the 10,000-row offset cap", () => {
  test("a list under the cap is read in one band", async () => {
    const { fetch, calls } = fakeCrm(Array.from({ length: 3_854 }, (_, i) => 25_000 + i * 10));
    const rows = await crmAtOrAbove(fetch, 25_000);
    expect(rows.length).toBe(3_854);
    expect(new Set(calls.map((c) => `${c.min}-${c.max}`)).size).toBe(1);
  });

  test("CSC on 2026-11-30: 10,267 L3+ creators are all read, never past the cap", async () => {
    const gmvs = [...Array.from({ length: 5_090 }, (_, i) => 25_000 + (i % 35_000)), ...Array.from({ length: 5_177 }, (_, i) => 60_001 + i * 500)];
    const { fetch, calls } = fakeCrm(gmvs);
    const rows = await crmAtOrAbove(fetch, 25_000);
    expect(rows.length).toBe(10_267);
    expect(new Set(rows.map((r) => r.id)).size).toBe(10_267);
    expect(Math.max(...calls.map((c) => c.page))).toBeLessThanOrEqual(CRM_OFFSET_CAP / 100);
    expect(rows.every((r) => r.handle === r.handle.toLowerCase())).toBe(true);
  });

  test("a skewed list keeps splitting until each band fits", async () => {
    const { fetch } = fakeCrm([...Array.from({ length: 25_000 }, (_, i) => 25_000 + (i % 2_000)), 2_978_146]);
    expect((await crmAtOrAbove(fetch, 25_000)).length).toBe(25_001);
  });

  test("more than the cap at a single GMV value is an error, not a silent short list", async () => {
    const { fetch } = fakeCrm(Array.from({ length: 10_050 }, () => 30_000));
    await expect(crmAtOrAbove(fetch, 25_000)).rejects.toThrow(/too narrow to split/);
  });
});
