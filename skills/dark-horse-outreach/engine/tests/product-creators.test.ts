import { describe, expect, test } from "bun:test";
import { fetchProductCreators } from "../lib/fetchers.ts";

const creds = { apiKey: "k", shopId: "s" };
const noSleep = async () => {};
const row = (i: number) => ({ handle: "h" + i, product_gmv: 1000 - i });

/** A fake /intelligence/products/creators/list: `all` rows by page, with has_more unless `flag` is false. */
function cruva(all: unknown[], flag = true) {
  const pages: number[] = [];
  const fetcher = (async (_u: string, init: RequestInit) => {
    const p = JSON.parse(String(init.body)).params;
    pages.push(p.page_number);
    const results = all.slice((p.page_number - 1) * p.page_size, p.page_number * p.page_size);
    const data = flag ? { results, has_more: p.page_number * p.page_size < all.length } : { results };
    return new Response(JSON.stringify({ data }), { status: 200 });
  }) as unknown as typeof fetch;
  return { pages, fetcher };
}
const opts = { productId: "p1", tsStart: "2026-11-01", tsEnd: "2026-11-07", sleep: noSleep };

describe("fetchProductCreators reads the ranked list from the top", () => {
  test("stops when has_more is false, in ranked order", async () => {
    const { pages, fetcher } = cruva(Array.from({ length: 200 }, (_, i) => row(i)));
    const rows = (await fetchProductCreators(creds, { ...opts, fetcher })) as Array<{ handle: string }>;
    expect(rows.map((r) => r.handle)).toEqual(Array.from({ length: 200 }, (_, i) => "h" + i));
    expect(pages).toEqual([1, 2]);
  });

  test("with no has_more flag, a short page ends the read", async () => {
    const { pages, fetcher } = cruva(Array.from({ length: 164 }, (_, i) => row(i)), false);
    expect((await fetchProductCreators(creds, { ...opts, fetcher })).length).toBe(164);
    expect(pages).toEqual([1, 2]);
  });

  test("maxPages still caps the read", async () => {
    const { pages, fetcher } = cruva(Array.from({ length: 900 }, (_, i) => row(i)));
    expect((await fetchProductCreators(creds, { ...opts, fetcher, maxPages: 3 })).length).toBe(300);
    expect(pages).toEqual([1, 2, 3]);
  });
});
