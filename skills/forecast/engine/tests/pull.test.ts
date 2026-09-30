import { describe, expect, test } from "bun:test";
import { monthWindows, parseStats, pullGmvMax, pullMonthlyStats, pullVideos, STAT_KEYS, type Transport } from "../lib/forecast/pull.ts";

/** A transport whose fetch answers from a queue of canned responses. */
function transport(responses: Array<{ status: number; body?: unknown } | Error>): Transport & { calls: string[] } {
  const calls: string[] = [];
  let i = 0;
  return {
    calls,
    apiKey: "test-key",
    shopId: "0".repeat(24),
    gapMs: 0,
    sleep: async () => {},
    fetch: (async (url: string) => {
      calls.push(url);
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

  test("videos: empty results is empty, a missing results array is drift", async () => {
    const empty = await pullVideos(transport([{ status: 200, body: { data: { results: [], has_more: false } } }]), "2026-09-01", "2026-09-27");
    expect(!empty.ok && empty.error.kind).toBe("empty");
    const drift = await pullVideos(transport([{ status: 200, body: { data: [] } }]), "2026-09-01", "2026-09-27");
    expect(!drift.ok && drift.error.kind).toBe("drift");
  });

  test("videos: pages until has_more is false and de-duplicates", async () => {
    const row = (id: string) => ({ video_id: id, handle: "h" + id, post_time: "09/02/2026", gmv: 1 });
    const t = transport([
      { status: 200, body: { data: { results: [row("1"), row("2")], has_more: true } } },
      { status: 200, body: { data: { results: [row("2"), row("3")], has_more: false } } },
    ]);
    const r = await pullVideos(t, "2026-09-01", "2026-09-27");
    expect(r.ok && r.value.map((v) => v.id)).toEqual(["1", "2", "3"]);
    expect(t.calls.length).toBe(2);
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
