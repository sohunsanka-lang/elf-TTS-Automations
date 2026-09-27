/**
 * Behavioural guard tests for the private envelope unwrappers in this engine's
 * Cruva clients, driven through their REAL exported entry points.
 *
 * The rule under test everywhere: a recognized key holding an EMPTY array is a
 * legitimate answer and returns `[]`; an envelope with NO recognized row key is
 * drift and throws. Collapsing the second into the first is how a reshaped
 * response reads downstream as "this product has no videos" / "this shop sold
 * nothing" instead of as an error.
 *
 * NOTE: this file is byte-identical to trend-analysis/engine/tests/ — the three
 * cruva*.ts clients are shared twins and edits must land in both.
 */

import { test, expect, describe } from "bun:test";
import { unwrapVideos } from "../lib/cruva.ts";
import { fetchTopProducts } from "../lib/cruva-products.ts";
import { fetchShopProducts } from "../lib/cruva-shop-products.ts";
import { SchemaDriftError } from "../lib/api-guard.ts";

const jsonFetcher = (body: unknown) =>
  (async () =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })) as unknown as typeof fetch;

describe("unwrapVideos (cruva.ts)", () => {
  test("recognized key holding an EMPTY array returns [] without throwing", () => {
    expect(unwrapVideos({ data: [] })).toEqual([]);
    expect(unwrapVideos({ videos: [] })).toEqual([]);
  });

  test("nested recognized key works", () => {
    expect(unwrapVideos({ data: { results: [{ video_id: "v1" }] } })).toHaveLength(1);
  });

  test("a bare array is accepted", () => {
    expect(unwrapVideos([{ video_id: "v1" }])).toHaveLength(1);
  });

  test("THROWS on an envelope with no recognized key", () => {
    expect(() => unwrapVideos({ rowset: [{ video_id: "v1" }] })).toThrow(SchemaDriftError);
  });

  test("THROWS on a null / non-object body", () => {
    expect(() => unwrapVideos(null)).toThrow(SchemaDriftError);
    expect(() => unwrapVideos(42)).toThrow(SchemaDriftError);
  });

  test("the error names the observed top-level keys", () => {
    expect(() => unwrapVideos({ rowset: [], meta: {} })).toThrow(/rowset/);
  });
});

describe("fetchTopProducts (cruva-products.ts)", () => {
  const args = (body: unknown) => ({
    apiKey: "k",
    shopId: "s",
    windowDays: 30,
    limit: 5,
    metric: "gmv" as const,
    fetcher: jsonFetcher(body),
  });

  test("recognized-but-empty returns []", async () => {
    expect(await fetchTopProducts(args({ data: [] }))).toEqual([]);
  });

  test("THROWS on an unrecognized envelope", async () => {
    await expect(fetchTopProducts(args({ rowset: [] }))).rejects.toThrow(SchemaDriftError);
  });

  test("THROWS when no product-id alias is present on the row", async () => {
    // normalizeProduct would otherwise default productId to the string
    // "unknown", collapsing every product into one bogus id.
    await expect(
      fetchTopProducts(args({ data: [{ name: "Widget", gmv: 10 }] })),
    ).rejects.toThrow(/product id/);
  });

  test("THROWS when no gmv alias is present on the row", async () => {
    await expect(
      fetchTopProducts(args({ data: [{ product_id: "p1", revenue: 10 }] })),
    ).rejects.toThrow(/gmv/);
  });

  test("ANY known alias satisfies the guard — this file picks multi-candidate", async () => {
    const rows = await fetchTopProducts(args({ data: [{ productId: "p1", total_gmv: 10 }] }));
    expect(rows).toHaveLength(1);
  });

  test("a legitimately zero gmv does NOT throw", async () => {
    const rows = await fetchTopProducts(args({ data: [{ product_id: "p1", gmv: 0 }] }));
    expect(rows[0]?.gmv).toBe(0);
  });
});

describe("fetchShopProducts (cruva-shop-products.ts)", () => {
  const args = (body: unknown) => ({ apiKey: "k", shopId: "s", fetcher: jsonFetcher(body) });

  test("THROWS on an unrecognized envelope", async () => {
    await expect(fetchShopProducts(args({ rowset: [] }))).rejects.toThrow(SchemaDriftError);
  });

  test("THROWS on a recognized-but-empty catalog (expectNonEmpty — a live shop always has SKUs)", async () => {
    await expect(fetchShopProducts(args({ data: [] }))).rejects.toThrow(SchemaDriftError);
  });

  test("a populated catalog parses", async () => {
    const rows = await fetchShopProducts(
      args({ data: [{ product_id: "p1", product_name: "Widget", price: 9, units_sold: 3 }] }),
    );
    expect(rows).toHaveLength(1);
  });
});
