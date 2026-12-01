import { describe, expect, test } from "bun:test";
import { fetchAffiliates, fetchVideos } from "../lib/cruva-stats.ts";

const WINDOW = { from: "2026-11-01", to: "2026-11-30" };

/** A fake ranked roster: `all` rows, served by page_number and page_size. */
function cruva(all: Record<string, unknown>[]) {
  const bodies: any[] = [];
  const fetcher = (async (_u: string, init: RequestInit) => {
    const b = JSON.parse(String(init.body));
    bodies.push(b);
    return new Response(JSON.stringify({ data: all.slice((b.page_number - 1) * b.page_size, b.page_number * b.page_size) }), { status: 200 });
  }) as unknown as typeof fetch;
  return { bodies, cfg: { apiKey: "k", shopId: "s", fetcher } };
}

describe("ranked roster reads go through the shared reader", () => {
  test("videos: 1,000 a request, stopped at the first video without sales, cut where the old 200-row requests ended", async () => {
    const all = [...Array.from({ length: 1001 }, (_, i) => ({ handle: "h" + i, gmv: 5 })), ...Array.from({ length: 1500 }, (_, i) => ({ handle: "z" + i, gmv: 0 }))];
    const { bodies, cfg } = cruva(all);
    const rows = await fetchVideos(cfg, WINDOW);
    expect(bodies.map((b) => [b.page_number, b.page_size])).toEqual([[1, 1000], [2, 1000]]);
    // the old reader's sixth 200-row request held the first idle video, so it returned 1,200 rows
    expect(rows.length).toBe(1200);
    expect(rows.filter((r) => r.gmv > 0).length).toBe(1001);
  });

  test("videos: a roster where every video earns is returned whole, up to the 2,000 cap", async () => {
    const { cfg } = cruva(Array.from({ length: 2600 }, (_, i) => ({ handle: "h" + i, gmv: 3 })));
    expect((await fetchVideos(cfg, WINDOW)).length).toBe(2000);
  });

  test("affiliates: the 4,000-creator cap is four requests, in ranked order", async () => {
    const { bodies, cfg } = cruva(Array.from({ length: 5200 }, (_, i) => ({ handle: "h" + i, gmv: 9000 - i, video_count: 1 })));
    const rows = await fetchAffiliates(cfg, WINDOW);
    expect(rows.length).toBe(4000);
    expect(rows[0]!.handle).toBe("h0");
    expect(rows[3999]!.handle).toBe("h3999");
    expect(bodies.map((b) => b.page_number)).toEqual([1, 2, 3, 4]);
  });
});
