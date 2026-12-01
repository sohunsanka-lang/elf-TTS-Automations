import { expect, test } from "bun:test";
import { post } from "../lib/cruva/client";

const cfg = (fetcher: typeof fetch) => ({ apiKey: "k", shopId: "s", baseUrl: "https://x", fetcher, minIntervalMs: 0, retryBaseMs: 0 }) as any;

test("a Cruva 500 (upstream query timeout) is retried, then succeeds", async () => {
  let n = 0;
  const f = (async () => (++n < 3 ? new Response('{"error":"Timeout exceeded"}', { status: 500 }) : new Response('{"data":[1]}', { status: 200 }))) as any;
  expect(await post<any>(cfg(f), "/timeseries/videos", {})).toEqual({ data: [1] });
  expect(n).toBe(3);
});

test("a persistent 500 still fails after the bounded retries", async () => {
  let n = 0;
  const f = (async () => (n++, new Response('{"error":"Timeout exceeded"}', { status: 500 }))) as any;
  await expect(post<any>(cfg(f), "/timeseries/videos", {})).rejects.toThrow("Timeout exceeded");
  expect(n).toBe(4);
});

test("a 400 is not retried", async () => {
  let n = 0;
  const f = (async () => (n++, new Response('{"error":"bad key"}', { status: 400 }))) as any;
  await expect(post<any>(cfg(f), "/shop/stats", {})).rejects.toThrow("bad key");
  expect(n).toBe(1);
});

test("videosSnapshot sends the documented body: filters inside search_params, windowed, DESC", async () => {
  const { videosSnapshot } = await import("../lib/cruva/endpoints");
  const bodies: any[] = [];
  const row = (gmv: number) => ({ video_id: String(Math.random()), handle: "h", gmv, post_time: "11/01/2026", views: 1 });
  const f = (async (_u: string, init: any) => {
    const b = JSON.parse(init.body); bodies.push(b);
    const data = b.page_number === 1 ? Array.from({ length: 1000 }, () => row(5)) : [row(3), ...Array.from({ length: 999 }, () => row(0))];
    return new Response(JSON.stringify({ data }), { status: 200 });
  }) as any;
  const rows = await videosSnapshot(cfg(f), { range: { from: "2026-10-10", to: "2026-11-08" }, productId: "p1" });
  expect(bodies[0]).toEqual({ search_params: { date_range: { from: "2026-10-10", to: "2026-11-08" }, sort_by: "gmv", sort_direction: "DESC", product_id: "p1" }, page_number: 1, page_size: 1000 });
  expect(bodies.length).toBe(2); // stops at the first page that reaches a zero-GMV row
  // 1,001 earning videos, then idle ones: cut where the old 200-row requests ended (the sixth), not at 2,000
  expect(rows.length).toBe(1200);
  expect(rows.filter((r) => r.gmv > 0).length).toBe(1001);
});
