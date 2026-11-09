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
