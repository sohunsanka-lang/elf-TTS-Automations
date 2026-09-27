/**
 * Behavioural guard tests — driven through the REAL exported fetchers with an
 * injected fetcher, not against a reimplementation of the unwrap logic.
 *
 * This is the test layer whose absence let the original gap ship: the isolated
 * api-guard.test.ts suite was green the whole time the guards weren't actually
 * wired into these functions. Asserting on the real export is what makes the
 * wiring itself testable.
 */

import { test, expect, describe } from "bun:test";
import { fetchCampaigns, fetchCreatives, fetchRosterCounts } from "../lib/cruva-gmvmax.ts";
import { SchemaDriftError } from "../lib/api-guard.ts";

const cfg = (body: unknown) => ({
  apiKey: "k",
  shopId: "s",
  fetcher: (async () =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })) as unknown as typeof fetch,
});

const WINDOW = { from: "2026-08-01", to: "2026-08-07" };

const CAMPAIGN_ROW = { campaign_id: "c1", ad_spend: 10, orders: 2, cost_per_order: 5 };
const CREATIVE_ROW = { video_id: "v1", ad_spend: 10, orders: 2, cost_per_order: 5 };

describe("fetchCampaigns", () => {
  test("recognized envelope with an EMPTY campaigns array does NOT throw", async () => {
    // A shop running no GMV Max is a legitimate answer, not drift.
    const res = await fetchCampaigns(cfg({ data: { campaigns: [], totals: {} } }), WINDOW);
    expect(res.campaigns).toEqual([]);
  });

  test("populated campaigns parse normally", async () => {
    const res = await fetchCampaigns(
      cfg({ data: { campaigns: [CAMPAIGN_ROW], totals: { ad_spend: 10 } } }),
      WINDOW,
    );
    expect(res.campaigns).toHaveLength(1);
  });

  test("throws when `data` is absent (envelope reshaped)", async () => {
    await expect(fetchCampaigns(cfg({ result: { campaigns: [] } }), WINDOW)).rejects.toThrow(
      SchemaDriftError,
    );
  });

  test("throws when `campaigns` is absent — must not read as zero spend", async () => {
    await expect(fetchCampaigns(cfg({ data: { totals: {} } }), WINDOW)).rejects.toThrow(
      SchemaDriftError,
    );
  });

  test("throws when a load-bearing row field is renamed, before any ?? 0 runs", async () => {
    const renamed = { campaign_id: "c1", adSpend: 10, orders: 2, cost_per_order: 5 };
    await expect(
      fetchCampaigns(cfg({ data: { campaigns: [renamed], totals: {} } }), WINDOW),
    ).rejects.toThrow(/ad_spend/);
  });
});

describe("fetchCreatives", () => {
  const ok = { creatives: [CREATIVE_ROW], total_count: 1, available_statuses: ["DELIVERING"] };

  test("recognized envelope with an EMPTY creatives array does NOT throw", async () => {
    const res = await fetchCreatives(
      cfg({ data: { creatives: [], total_count: 0, available_statuses: [] } }),
    );
    expect(res.creatives).toEqual([]);
  });

  test("populated creatives parse normally", async () => {
    const res = await fetchCreatives(cfg({ data: ok }));
    expect(res.creatives).toHaveLength(1);
  });

  test("throws when a load-bearing row field is renamed", async () => {
    const renamed = { video_id: "v1", ad_spend: 10, orders: 2, costPerOrder: 5 };
    await expect(
      fetchCreatives(cfg({ data: { ...ok, creatives: [renamed] } })),
    ).rejects.toThrow(/cost_per_order/);
  });
});

describe("fetchRosterCounts — the pageSize:1 blind spot", () => {
  // This function calls fetchCreatives with page_size 1 and reads ONLY
  // total_count and available_statuses. On an empty status bucket the row-level
  // guard never fires, so those two fields have to be asserted on the envelope
  // or a rename silently zeroes every roster count.
  test("throws when `total_count` is renamed, even though creatives is empty", async () => {
    await expect(
      fetchRosterCounts(
        cfg({ data: { creatives: [], totalCount: 0, available_statuses: [] } }),
        ["DELIVERING"],
      ),
    ).rejects.toThrow(/total_count/);
  });

  test("throws when `available_statuses` is renamed", async () => {
    await expect(
      fetchRosterCounts(
        cfg({ data: { creatives: [], total_count: 0, availableStatuses: [] } }),
        ["DELIVERING"],
      ),
    ).rejects.toThrow(/available_statuses/);
  });

  test("an empty bucket with intact keys does NOT throw", async () => {
    const res = await fetchRosterCounts(
      cfg({ data: { creatives: [], total_count: 0, available_statuses: ["DELIVERING"] } }),
      ["DELIVERING"],
    );
    expect(res).toBeDefined();
  });
});
