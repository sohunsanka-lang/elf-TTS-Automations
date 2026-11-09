import { expect, test } from "bun:test";
import { buildListBody } from "../lib/cruva.ts";

test("videos body follows the Cruva spec: filters inside search_params, one product_id", () => {
  const b = buildListBody({ windowDays: 30, limit: 50, metric: "gmv", productIds: ["p1"], now: new Date("2026-11-09T12:00:00Z") });
  expect(b).toEqual({
    page_size: 50, page_number: 1,
    search_params: { date_range: { from: "2026-10-10", to: "2026-11-09" }, sort_by: "gmv", sort_direction: "DESC", product_id: "p1" },
  });
  expect(buildListBody({ windowDays: 7, limit: 5, metric: "views", productIds: ["a", "b"], now: new Date("2026-11-09T12:00:00Z") }).search_params.product_id).toBeUndefined();
});
