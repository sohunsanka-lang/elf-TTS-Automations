import { expect, test } from "bun:test";
import { buildListBody } from "../lib/cruva.ts";

const base = { windowDays: 30, metric: "gmv" as const, now: new Date("2026-12-01T00:00:00Z") };

test("a product scan request inside the slice is built as before", () => {
  const b = buildListBody({ ...base, limit: 100, page: 10 });
  expect(b.page_number).toBe(10);
  expect(b.page_size).toBe(100);
  expect(buildListBody({ ...base, limit: 100 }).page_number).toBe(1);
});

test("a request that would skip more than 1,000 rows is refused before it is sent", () => {
  expect(() => buildListBody({ ...base, limit: 100, page: 12 })).toThrow(/1000-row slice/);
});
