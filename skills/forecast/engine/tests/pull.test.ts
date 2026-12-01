import { describe, expect, test } from "bun:test";
import { monthWindows, parseStats, pullGmvMax, pullMonthlyStats, pullVideos, STAT_KEYS, type Transport } from "../lib/forecast/pull.ts";

/** A transport whose fetch answers from a queue of canned responses. */
function transport(responses: Array<{ status: number; body?: unknown } | Error>): Transport & { calls: string[]; bodies: any[] } {
  const calls: string[] = [];
  const bodies: any[] = [];
  let i = 0;
  return {
    calls,
    bodies,
    apiKey: "test-key",
    shopId: "0".repeat(24),
    gapMs: 0,
    sleep: async () => {},
    fetch: (async (url: string, init?: RequestInit) => {
      calls.push(url);
      bodies.push(JSON.parse(String(init?.body ?? "{}")));
      const r = responses[Math.min(i++, responses.length - 1)]!;
      if (r instanceof Error) throw r;
      return new Response(JSON.stringify(r.body ?? {}), { status: r.status });
    }) as unknown as typeof fetch,
  };
}
const statsBody = (omit: string[] = []) => ({ stats: STAT_KEYS.filter((k) => !omit.includes(k)).map((key) => ({ key, total_count: 10 })) });

describe("monthWindows", () => {
  test("partial last month, full earlier months, across a year end", () => {
    const w = monthWindows("2026-01-15", 3);
    expect(w.map((x) => x.key)).toEqual(["2025-11", "2025-12", "2026-01"]);
    expect(w[0]).toMatchObject({ from: "2025-11-01", to: "2025-11-30", days: 30, monthDays: 30 });
    expect(w[2]).toMatchObject({ from: "2026-01-01", to: "2026-01-15", days: 15, monthDays: 31 });
  });
});

describe("pull failure paths", () => {
  const one = monthWindows("2026-09-27", 1);

  test("403 is auth, not an empty month", async () => {
    const r = await pullMonthlyStats(transport([{ status: 403 }]), one);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.kind).toBe("auth");
  });

  test("a missing stat key is drift, never a zero", async () => {
    const r = await pullMonthlyStats(transport([{ status: 200, body: statsBody(["samples_shipped"]) }]), one);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.kind).toBe("drift");
      expect(r.error.detail).toContain("samples_shipped");
    }
  });

  test("stats under data.stats are accepted", () => {
    const r = parseStats({ data: statsBody() }, "x");
    expect(r.ok && r.value.total_gmv).toBe(10);
  });

  test("a thrown fetch is network", async () => {
    const r = await pullMonthlyStats(transport([new Error("ECONNRESET")]), one);
    expect(!r.ok && r.error.kind).toBe("network");
  });

  test("videos: an empty window is empty, a count without total_count is drift, a missing results array is drift", async () => {
    const empty = await pullVideos(transport([{ status: 200, body: { data: { total_count: 0 } } }]), "2026-09-01", "2026-09-27");
    expect(!empty.ok && empty.error.kind).toBe("empty");
    const noCount = await pullVideos(transport([{ status: 200, body: { data: {} } }]), "2026-09-01", "2026-09-27");
    expect(!noCount.ok && noCount.error.kind).toBe("drift");
    const drift = await pullVideos(transport([{ status: 200, body: { data: { total_count: 2 } } }, { status: 200, body: { data: {} } }]), "2026-09-01", "2026-09-27");
    expect(!drift.ok && drift.error.kind).toBe("drift");
  });

  test("videos: the window is sent as filters.date_range, counted first, read in post order and returned by GMV", async () => {
    const row = (id: string, gmv: number) => ({ video_id: id, handle: "h" + id, post_time: "09/02/2026", gmv });
    const t = transport([
      { status: 200, body: { data: { total_count: 3 } } },
      { status: 200, body: { data: { results: [row("1", 5), row("2", 9), row("3", 1)], has_more: false } } },
    ]);
    const r = await pullVideos(t, "2026-09-01", "2026-09-27");
    expect(r.ok && r.value.map((v) => v.id)).toEqual(["2", "1", "3"]);
    expect(t.calls.length).toBe(2);
    const sent = t.bodies;
    expect(sent[0]).toEqual({ just_count: true, filters: { date_range: { from: "2026-09-01T00:00:00Z", to: "2026-09-28T00:00:00Z" } } });
    expect(sent[1].filters).toEqual({ date_range: { from: "2026-09-01T00:00:00Z", to: "2026-09-28T00:00:00Z" }, sort_by: "post_time", sort_direction: "asc" });
    expect(sent[1].date_from).toBeUndefined();
  });

  test("videos: a failed page is carried out as its own kind, not thrown", async () => {
    const r = await pullVideos(transport([{ status: 200, body: { data: { total_count: 3 } } }, { status: 500 }]), "2026-09-01", "2026-09-27");
    expect(!r.ok && r.error.kind).toBe("http");
  });

  test("gmv max: 500 is http; a live campaign is summed", async () => {
    const bad = await pullGmvMax(transport([{ status: 500 }]), one);
    expect(!bad.ok && bad.error.kind).toBe("http");
    const good = await pullGmvMax(
      transport([{ status: 200, body: { data: { campaigns: [{ campaign_name: "c", ad_spend: 100, ad_revenue: 480, orders: 12, roas_target: 5 }, { campaign_name: "off", ad_spend: 0 }] } } }]),
      one,
    );
    expect(good.ok && good.value[0]).toMatchObject({ spend: 100, revenue: 480, orders: 12 });
    expect(good.ok && good.value[0]!.campaigns.length).toBe(1);
  });
});
