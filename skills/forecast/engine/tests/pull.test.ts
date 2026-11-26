import { describe, expect, test } from "bun:test";
import { MAX_OFFSET, monthRanges, monthWindows, parseStats, pullGmvMax, pullMonthlyStats, pullPeriods, pullVideos, STAT_KEYS, type Transport } from "../lib/forecast/pull.ts";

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

  test("run-rate windows: day count is inclusive; a missing ad_spend is drift; a 401 stops the pull", async () => {
    const both = { stats: [{ key: "total_gmv", total_count: 1400 }, { key: "ad_spend", total_count: 70 }] };
    const ok = await pullPeriods(transport([{ status: 200, body: both }]), [{ key: "trailing", from: "2026-09-14", to: "2026-09-27" }]);
    expect(ok.ok && ok.value[0]).toMatchObject({ key: "trailing", days: 14, total_gmv: 1400, ad_spend: 70 });
    const drift = await pullPeriods(transport([{ status: 200, body: { stats: [{ key: "total_gmv", total_count: 1 }] } }]), [{ key: "ly-0", from: "2025-09-28", to: "2025-09-30" }]);
    expect(!drift.ok && drift.error.kind).toBe("drift");
    expect(!drift.ok && drift.error.context).toContain("ly-0");
    const auth = await pullPeriods(transport([{ status: 200, body: both }, { status: 401 }]), [{ key: "a", from: "2026-01-01", to: "2026-01-02" }, { key: "b", from: "2026-01-03", to: "2026-01-04" }]);
    expect(!auth.ok && auth.error.kind).toBe("auth");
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

  test("videos: one month at a time; a month that reaches the offset cap is halved and fetched again", async () => {
    const bodies: Array<{ from: string; to: string; offset: number }> = [];
    const perDay = (day: string) => (day.startsWith("2026-09") ? 400 : 150);
    const t: Transport = {
      apiKey: "k", shopId: "0".repeat(24), gapMs: 0, sleep: async () => {},
      fetch: (async (_url: string, init: RequestInit) => {
        const b = JSON.parse(String(init.body));
        bodies.push({ from: b.date_from, to: b.date_to, offset: b.page_offset });
        if (b.page_offset > MAX_OFFSET) return new Response(JSON.stringify({ error: "Maximum offset is 10000" }), { status: 400 });
        const all: unknown[] = [];
        for (let d = Date.parse(b.date_from); d <= Date.parse(b.date_to); d += 864e5) {
          const day = new Date(d).toISOString().slice(0, 10);
          for (let i = 0; i < perDay(day); i++) all.push({ video_id: `${day}-${i}`, handle: `h${i}`, post_time: `${day.slice(5, 7)}/${day.slice(8, 10)}/${day.slice(0, 4)}`, gmv: 1 });
        }
        const page = all.slice(b.page_offset, b.page_offset + b.page_size);
        return new Response(JSON.stringify({ data: { results: page, has_more: b.page_offset + b.page_size < all.length } }), { status: 200 });
      }) as unknown as typeof fetch,
    };
    expect(monthRanges("2026-08-15", "2026-10-03")).toEqual([["2026-08-15", "2026-08-31"], ["2026-09-01", "2026-09-30"], ["2026-10-01", "2026-10-03"]]);
    // Aug 25-31 = 7 x 150, Sep = 30 x 400 = 12,000 (over the cap, so it is halved), Oct 1-3 = 3 x 150.
    const r = await pullVideos(t, "2026-08-25", "2026-10-03");
    const want = 7 * 150 + 12000 + 3 * 150;
    expect(r.ok && r.value.length).toBe(want);
    expect(r.ok && new Set(r.value.map((v) => v.id)).size).toBe(want);
    expect(bodies.every((b) => b.offset <= MAX_OFFSET)).toBe(true);
    expect(bodies.some((b) => b.from === "2026-09-01" && b.to === "2026-09-15")).toBe(true);
    expect(bodies.some((b) => b.from === "2026-09-16" && b.to === "2026-09-30")).toBe(true);
  });

  test("an HTTP error carries the API's message", async () => {
    const r = await pullVideos(transport([{ status: 400, body: { error: "Maximum offset is 10000" } }]), "2026-09-01", "2026-09-27");
    expect(!r.ok && r.error.detail).toContain("Maximum offset is 10000");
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
