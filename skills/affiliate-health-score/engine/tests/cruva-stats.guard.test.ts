/**
 * Behavioural guard tests — driven through the REAL exported fetchers with an
 * injected fetcher.
 *
 * The distinction under test throughout: a recognized key holding an empty
 * array is a legitimate answer (an empty page, a quiet window, a shop with no
 * paid campaigns), while an envelope with no recognized key at all is drift.
 * Collapsing the second into the first is what makes a reshaped API score a
 * shop on nothing instead of erroring.
 */

import { test, expect, describe } from "bun:test";
import {
  fetchShopStats,
  fetchAffiliates,
  fetchVideos,
  fetchCampaigns,
} from "../lib/cruva-stats.ts";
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

describe("fetchShopStats", () => {
  test("data.stats present-but-EMPTY does not throw — that is the Spec-A signal", async () => {
    // The caller's structural-fallback logic needs to see this as data, not as
    // an exception, so it must survive the guard.
    const rows = await fetchShopStats(cfg({ data: { stats: [] } }), WINDOW, ["aov"]);
    expect(rows).toEqual([]);
  });

  test("populated stats parse normally", async () => {
    const rows = await fetchShopStats(
      cfg({ data: { stats: [{ key: "aov", total_count: 42 }] } }),
      WINDOW,
      ["aov"],
    );
    expect(rows[0]?.total_count).toBe(42);
  });

  test("THROWS when data.stats is absent — must not masquerade as Spec-A", async () => {
    await expect(fetchShopStats(cfg({ data: {} }), WINDOW, ["aov"])).rejects.toThrow(
      SchemaDriftError,
    );
  });

  test("THROWS when a row's total_count is renamed", async () => {
    await expect(
      fetchShopStats(cfg({ data: { stats: [{ key: "aov", totalCount: 42 }] } }), WINDOW, ["aov"]),
    ).rejects.toThrow(/total_count/);
  });
});

describe("fetchAffiliates", () => {
  test("recognized-but-empty page returns [] without throwing", async () => {
    const rows = await fetchAffiliates(cfg({ data: [] }), WINDOW);
    expect(rows).toEqual([]);
  });

  test("THROWS on an unrecognized envelope instead of scoring an empty roster", async () => {
    await expect(fetchAffiliates(cfg({ rowset: [] }), WINDOW)).rejects.toThrow(SchemaDriftError);
  });

  test("THROWS when a pillar-feeding field is renamed", async () => {
    await expect(
      fetchAffiliates(cfg({ data: [{ handle: "@a", gross_gmv: 5, video_count: 1 }] }), WINDOW),
    ).rejects.toThrow(/gmv/);
  });

  test("legitimately zero values do NOT throw", async () => {
    const rows = await fetchAffiliates(
      cfg({ data: [{ handle: "", gmv: 0, video_count: 0 }] }),
      WINDOW,
    );
    expect(rows).toHaveLength(1);
  });
});

describe("fetchVideos", () => {
  test("recognized-but-empty page returns []", async () => {
    expect(await fetchVideos(cfg({ data: [] }), WINDOW)).toEqual([]);
  });

  test("THROWS when gmv is renamed", async () => {
    await expect(
      fetchVideos(cfg({ data: [{ handle: "@a", gross_gmv: 5 }] }), WINDOW),
    ).rejects.toThrow(/gmv/);
  });

  test("does NOT require product_id — it has a documented products[0] fallback", async () => {
    const rows = await fetchVideos(cfg({ data: [{ handle: "@a", gmv: 5 }] }), WINDOW);
    expect(rows[0]?.product_id).toBeNull();
  });
});

describe("fetchCampaigns", () => {
  test("campaigns present-but-EMPTY does not throw (shop runs no GMV Max)", async () => {
    const res = await fetchCampaigns(cfg({ data: { campaigns: [], totals: {} } }), WINDOW);
    expect(res.campaigns).toEqual([]);
  });

  test("THROWS when `campaigns` is absent — must not report zero paid spend", async () => {
    await expect(fetchCampaigns(cfg({ data: { totals: {} } }), WINDOW)).rejects.toThrow(
      SchemaDriftError,
    );
  });

  test("THROWS when a row's ad_spend is renamed", async () => {
    await expect(
      fetchCampaigns(
        cfg({ data: { campaigns: [{ operation_status: "ENABLE", adSpend: 5 }], totals: {} } }),
        WINDOW,
      ),
    ).rejects.toThrow(/ad_spend/);
  });
});
