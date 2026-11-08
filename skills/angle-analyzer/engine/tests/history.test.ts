import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SchemaDriftError } from "../lib/cruva/guard.ts";
import { loadVideoHistory, metric } from "../lib/cruva/video-history.ts";

const LONG = "a very long caption ".repeat(30).trim(); // 599 characters

/** A fake Cruva: counts the month, then returns `rows` as the single page. */
function cfgWith(rows: Record<string, unknown>[]) {
  const fetcher = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const data = body.just_count ? { total_count: rows.length } : { results: rows, has_more: false };
    return new Response(JSON.stringify({ data }), { status: 200 });
  }) as unknown as typeof fetch;
  return { apiKey: "K", shopId: "69ab078cd5458617e97fdf4a", baseUrl: "https://cruva.test/v1", fetcher };
}
const row = (over: Record<string, unknown> = {}) => ({ video_id: "1", handle: "Cre1", post_time: "10/03/2026", gmv: 12.5, units_sold: 3, view_count: 900, title: "t", video_url: "https://www.tiktok.com/@cre1/video/1", ...over });
const load = (rows: Record<string, unknown>[]) =>
  loadVideoHistory(cfgWith(rows), { startMonth: "2026-10", through: "2026-10-12", cacheDir: mkdtempSync(join(tmpdir(), "hist-")), log: () => {} });

describe("video history", () => {
  test("a missing metric is null, never zero; a real zero stays zero", async () => {
    const { videos } = await load([row({ video_id: "1" }), row({ video_id: "2", gmv: null, units_sold: null, view_count: null }), row({ video_id: "3", gmv: 0, units_sold: 0, view_count: 0 })]);
    const by = Object.fromEntries(videos.map((v) => [v.id, v]));
    expect(by["1"]).toMatchObject({ gmv: 12.5, units: 3, views: 900 });
    expect(by["2"]).toMatchObject({ gmv: null, units: null, views: null });
    expect(by["3"]).toMatchObject({ gmv: 0, units: 0, views: 0 });
  });

  test("a response that drops units_sold or view_count entirely is schema drift, not a column of zeros", async () => {
    const { units_sold: _u, ...noUnits } = row();
    const { view_count: _v, ...noViews } = row();
    await expect(load([noUnits])).rejects.toBeInstanceOf(SchemaDriftError);
    await expect(load([noViews])).rejects.toThrow(/view_count/);
  });

  test("the whole caption is kept: a restricted post is classified from it alone", async () => {
    const { videos } = await load([row({ title: LONG })]);
    expect(videos[0]!.title).toBe(LONG);
    expect(videos[0]!.title.length).toBeGreaterThan(200);
  });

  test("metric() reads numbers and numeric strings, and nothing else", () => {
    expect(metric(5)).toBe(5);
    expect(metric("7.5")).toBe(7.5);
    expect(metric(0)).toBe(0);
    for (const bad of [null, undefined, "", "abc", NaN, Infinity]) expect(metric(bad)).toBeNull();
  });
});
