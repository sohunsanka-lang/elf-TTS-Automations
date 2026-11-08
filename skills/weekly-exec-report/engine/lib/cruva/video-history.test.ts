import { describe, expect, test } from "bun:test";
import { pullContentForVideoIds, videosByIds } from "./video-history.ts";
import type { CruvaConfig } from "./client.ts";

/** A fake shop backing both `just_count` (date-range) and `filters.video_ids` (id lookup, p22/p23). */
function fakeCfg(rows: Record<string, unknown>[]): CruvaConfig {
  const fetcher = (async (url: string | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (path === "/affiliate/videos/list") {
      if (body.just_count) return new Response(JSON.stringify({ data: { total_count: rows.length } }), { status: 200 });
      if (body.filters?.video_ids) {
        const ids: string[] = body.filters.video_ids.map(String);
        const results = rows.filter((r) => ids.includes(String(r.video_id)));
        return new Response(JSON.stringify({ data: { results } }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "unsupported body in fake" }), { status: 400 });
    }
    return new Response(JSON.stringify({ error: `no route ${path}` }), { status: 404 });
  }) as typeof fetch;
  return { apiKey: "k", shopId: "shop_test", baseUrl: "https://fake.test", fetcher };
}

const rows = [
  { video_id: "1", handle: "a", post_time: "07/01/2026", gmv: 0, transcript: null, content_overview: null, hooks: [] },
  { video_id: "2", handle: "b", post_time: "07/02/2026", gmv: 5, transcript: "hi", content_overview: "o", hooks: [] },
  { video_id: "3", handle: "c", post_time: "07/03/2026", gmv: 0, transcript: null, content_overview: null, hooks: [] },
];

describe("videosByIds", () => {
  test("looks up by id, batching at 100", async () => {
    const cfg = fakeCfg(rows);
    const found = await videosByIds(cfg, ["1", "2"]);
    expect(found.size).toBe(2);
    expect(found.get("2")!.transcript).toBe("hi");
    expect(found.has("3")).toBe(false);
  });

  test("dedupes requested ids and batches at 100 per call", async () => {
    let calls = 0;
    const cfg = fakeCfg(rows);
    const wrapped = cfg.fetcher!;
    cfg.fetcher = (async (...args: Parameters<typeof fetch>) => { calls++; return wrapped(...args); }) as typeof fetch;
    const ids = [...Array(250).keys()].map((n) => String((n % 3) + 1)); // 250 requests, only 3 distinct
    await videosByIds(cfg, ids);
    expect(calls).toBe(1); // 3 unique ids fits in one batch of 100
  });
});

describe("pullContentForVideoIds", () => {
  test("finds only the requested video ids, keeping their full raw row, alongside the date-range count", async () => {
    const cfg = fakeCfg(rows);
    const { found, totalPosted } = await pullContentForVideoIds(cfg, "2026-07-01", "2026-07-04", new Set(["1", "2"]));
    expect(totalPosted).toBe(3);
    expect(found.size).toBe(2);
    expect(found.get("2")!.transcript).toBe("hi");
    expect(found.has("3")).toBe(false);
  });
});
