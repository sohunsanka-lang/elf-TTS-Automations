import { describe, expect, test } from "bun:test";
import { post, type CruvaConfig } from "./client.ts";
import { fetchCampaigns } from "./gmvmax.ts";

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });

describe("the Cruva client", () => {
  test("a 429 is retried a bounded number of times, then succeeds", async () => {
    let calls = 0;
    const cfg: CruvaConfig = { apiKey: "k", shopId: "s", baseUrl: "https://fake.test", fetcher: (async () => (++calls < 3 ? json({ error: "slow down" }, 429) : json({ data: { ok: 1 } }))) as unknown as typeof fetch };
    expect(await post<any>(cfg, "/x", {})).toEqual({ data: { ok: 1 } });
    expect(calls).toBe(3);
  });

  test("a 429 that never clears surfaces as an error after the cap, not a hang", async () => {
    let calls = 0;
    const cfg: CruvaConfig = { apiKey: "k", shopId: "s", baseUrl: "https://fake.test", fetcher: (async () => (calls++, json({ error: "slow down" }, 429))) as unknown as typeof fetch };
    await expect(post(cfg, "/x", {})).rejects.toThrow(/429/);
    expect(calls).toBe(5);
  });

  test("requests are paced when a minimum interval is set", async () => {
    const at: number[] = [];
    const cfg: CruvaConfig = { apiKey: "k", shopId: "s", baseUrl: "https://fake.test", minIntervalMs: 60, fetcher: (async () => (at.push(Date.now()), json({ data: {} }))) as unknown as typeof fetch };
    for (let i = 0; i < 3; i++) await post(cfg, "/x", {});
    expect(at[1]! - at[0]!).toBeGreaterThanOrEqual(55);
    expect(at[2]! - at[1]!).toBeGreaterThanOrEqual(55);
  });
});

describe("fetchCampaigns refuses to zero-fill", () => {
  const cfgFor = (data: unknown): CruvaConfig => ({ apiKey: "k", shopId: "s", baseUrl: "https://fake.test", fetcher: (async () => json({ data })) as unknown as typeof fetch });
  const win = { from: "2026-10-05", to: "2026-10-11" };
  const good = { campaigns: [], total_count: 0, totals: { ad_spend: 1, ad_revenue: 2, ad_roi: 2, prev: { ad_spend: 1, ad_revenue: 1, ad_roi: 1 } } };

  test("complete totals pass", async () => {
    expect((await fetchCampaigns(cfgFor(good), win)).totals.ad_revenue).toBe(2);
  });
  test("a missing or renamed total stops the run instead of becoming 0", async () => {
    const { ad_revenue: _drop, ...rest } = good.totals;
    await expect(fetchCampaigns(cfgFor({ ...good, totals: rest }), win)).rejects.toThrow(/ad_revenue/);
  });
  test("a missing prev block stops the run", async () => {
    const { prev: _drop, ...rest } = good.totals;
    await expect(fetchCampaigns(cfgFor({ ...good, totals: rest }), win)).rejects.toThrow(/prev/);
  });
});
