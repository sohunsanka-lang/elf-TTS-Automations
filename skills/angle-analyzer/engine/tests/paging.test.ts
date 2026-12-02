import { describe, expect, test } from "bun:test";
import { API_MAX_OFFSET, SLICE_ROWS, dayMs, offsetOf, readRanked, walkSlices, withinSlice, type SliceReader } from "../lib/cruva/paging.ts";

/** A fake list endpoint over rows with a timestamp: inclusive [from, to], stable order, optional offset cap. */
function fake(times: number[], opts: { dropDeep?: boolean; dropOne?: boolean } = {}) {
  const rows = times.map((t, i) => ({ id: `v${i}`, t })).sort((a, b) => a.t - b.t);
  const within = (from: string, to: string) => rows.filter((r) => r.t >= Date.parse(from) && r.t <= Date.parse(to));
  const offsets: number[] = [];
  const reader: SliceReader<{ id: string; t: number }> = {
    pauseMs: 0,
    id: (r) => r.id,
    count: async (from, to) => within(from, to).length,
    page: async (from, to, page, size) => {
      const offset = (page - 1) * size;
      offsets.push(offset);
      if (offset > API_MAX_OFFSET) throw new Error("400 Maximum offset is 10000");
      const all = within(from, to);
      // dropDeep: past 500 rows the endpoint loses every 20th row, as a drifting deep page does.
      // dropOne: a read of more than 500 rows loses exactly one, a shortfall far under 1%.
      const view = opts.dropDeep ? all.filter((_, i) => i < 500 || i % 20 !== 0) : opts.dropOne && all.length > 500 ? all.filter((_, i) => i !== 600) : all;
      return view.slice(offset, offset + size);
    },
  };
  return { reader, offsets, total: rows.length };
}

const DAY = 86_400_000;
const start = dayMs("2026-11-01");
const spread = (n: number, spanMs: number) => Array.from({ length: n }, (_, i) => start + Math.floor((i * spanMs) / n));

describe("walkSlices", () => {
  test("a month of 12,000 rows is read whole without any request skipping more than a slice", async () => {
    const f = fake(spread(12_000, 30 * DAY));
    const { rows, report } = await walkSlices(start, start + 30 * DAY, f.reader);
    expect(rows.size).toBe(12_000);
    expect(Math.max(...f.offsets)).toBeLessThanOrEqual(SLICE_ROWS);
    expect(report.maxOffset).toBeLessThanOrEqual(SLICE_ROWS);
    expect(report.deep).toEqual([]);
  });

  test("a busy day is cut below the day, into hours", async () => {
    const f = fake(spread(5_000, DAY));
    const { rows, report } = await walkSlices(start, start + DAY, f.reader);
    expect(rows.size).toBe(5_000);
    expect(report.maxOffset).toBeLessThanOrEqual(SLICE_ROWS);
    expect(report.slices).toBeGreaterThan(4);
  });

  test("an empty range makes one count request and no page request", async () => {
    const f = fake([]);
    const { rows, report } = await walkSlices(start, start + DAY, f.reader);
    expect(rows.size).toBe(0);
    expect(f.offsets).toEqual([]);
    expect(report.requests).toBe(1);
  });

  test("a slice that comes back short of its count is split and read again", async () => {
    const f = fake(spread(900, DAY), { dropDeep: true });
    const { rows } = await walkSlices(start, start + DAY, f.reader);
    expect(rows.size).toBe(900);
  });

  test("a one-row shortfall is re-read, not accepted", async () => {
    const f = fake(spread(900, DAY), { dropOne: true });
    const { rows, report } = await walkSlices(start, start + DAY, f.reader);
    expect(rows.size).toBe(900);
    expect(report.short).toEqual([]);
  });

  test("a count that never agrees with the list costs a bounded number of requests, and the gap is reported", async () => {
    const f = fake(spread(900, DAY));
    const real = f.reader.count;
    // One phantom row at a fixed instant: every slice that covers it counts one more than it can read.
    f.reader.count = async (from, to) => (await real(from, to)) + (Date.parse(from) <= start + 5_000 && Date.parse(to) >= start + 5_000 ? 1 : 0);
    const { rows, report } = await walkSlices(start, start + DAY, f.reader);
    expect(rows.size).toBe(900);
    expect(report.short.length).toBe(1);
    expect(report.requests).toBeLessThan(40);
  });

  test("a short slice of one page or less is re-read too", async () => {
    const f = fake(Array.from({ length: 50 }, () => start + 5_000));
    f.reader.count = async (from, to) => (Date.parse(from) <= start + 5_000 && Date.parse(to) >= start + 5_000 ? 52 : 0);
    const { rows, report } = await walkSlices(start, start + DAY, f.reader);
    expect(rows.size).toBe(50);
    expect(report.short.length).toBe(1);
    expect(report.requests).toBeGreaterThan(4);
  });

  test("a minute holding exactly the cap plus one page is read whole, with no request past the cap", async () => {
    const f = fake(Array.from({ length: 10_100 }, () => start + 5_000));
    const { rows, report } = await walkSlices(start, start + 60_000, f.reader);
    expect(rows.size).toBe(10_100);
    expect(Math.max(...f.offsets)).toBe(API_MAX_OFFSET);
    expect(report.deep.length).toBe(1);
  });

  test("more rows in one minute than a slice holds is read deep and reported, not dropped", async () => {
    const f = fake(Array.from({ length: 1_500 }, () => start + 5_000));
    const { rows, report } = await walkSlices(start, start + DAY, f.reader);
    expect(rows.size).toBe(1_500);
    expect(report.deep.length).toBe(1);
  });

  test("a page past the API cap throws before the request is sent", () => {
    expect(() => offsetOf(102, 100)).toThrow(/past the 10000 cap/);
    expect(offsetOf(11, 100)).toBe(1_000);
  });
});

describe("withinSlice", () => {
  test("a bounded read may reach the slice and no further", () => {
    expect(withinSlice(11, 100)).toBe(1_000);
    expect(() => withinSlice(12, 100, "pending queue")).toThrow(/pending queue: page 12 skips 1100 rows/);
  });
});

describe("readRanked", () => {
  const ranked = (n: number, zeroFrom = n) => Array.from({ length: n }, (_, i) => ({ id: `c${i}`, gmv: i < zeroFrom ? n - i : 0 }));
  const reader = (all: { id: string; gmv: number }[], seen: number[]) => async (page: number, size: number) => { seen.push((page - 1) * size); return all.slice((page - 1) * size, page * size); };

  test("a roster shorter than a page is one request", async () => {
    const seen: number[] = [];
    const { rows, report } = await readRanked("roster", { pauseMs: 0, page: reader(ranked(124), seen) });
    expect(rows.length).toBe(124);
    expect(seen).toEqual([0]);
    expect(report).toMatchObject({ complete: true, deep: null });
  });

  test("it stops at the caller's threshold instead of walking the zero tail", async () => {
    const seen: number[] = [];
    const { rows, report } = await readRanked("roster", { pauseMs: 0, page: reader(ranked(9_000, 1_400), seen), stopWhen: (p) => p.at(-1)!.gmv <= 0 });
    expect(seen).toEqual([0, 1_000]);
    expect(rows.filter((r) => r.gmv > 0).length).toBe(1_400);
    expect(report.deep).toBeNull();
  });

  test("a read that has to go past a slice says so", async () => {
    const seen: number[] = [];
    const { rows, report } = await readRanked("roster", { pauseMs: 0, page: reader(ranked(2_600), seen) });
    expect(rows.length).toBe(2_600);
    expect(report.deep).toMatch(/deepest offset 2000/);
  });

  test("maxRows cuts the read and marks it incomplete", async () => {
    const seen: number[] = [];
    const { rows, report } = await readRanked("roster", { pauseMs: 0, pageSize: 100, maxRows: 250, page: reader(ranked(900), seen) });
    expect(rows.length).toBe(250);
    expect(report.complete).toBe(false);
  });
});
