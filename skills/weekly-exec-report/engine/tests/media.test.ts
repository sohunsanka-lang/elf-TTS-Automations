import { describe, expect, test } from "bun:test";
import { canonicalUrl, downloadCover, parseVideoPage, videoIdOf, videoInfo } from "../lib/media/tiktok.ts";
import { creatorLevels } from "../weekly-exec-report.ts";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const page = (detail: unknown) => `<html><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { "webapp.video-detail": detail } })}</script></html>`;
const respond = (body: string, status = 200, type = "text/html") => (async () => new Response(body, { status, headers: { "content-type": type } })) as unknown as typeof fetch;

describe("TikTok video page", () => {
  test("live video: public, with its cover", () => {
    const i = parseVideoPage(page({ statusCode: 0, itemInfo: { itemStruct: { privateItem: false, video: { cover: "https://cdn/x.jpg" } } } }));
    expect(i).toEqual({ visibility: "public", status: 0, cover: "https://cdn/x.jpg" });
  });
  test("removed video (10204) and private flag are both private, with no cover", () => {
    expect(parseVideoPage(page({ statusCode: 10204, statusMsg: "item doesn't exist" })).visibility).toBe("private");
    expect(parseVideoPage(page({ statusCode: 0, itemInfo: { itemStruct: { privateItem: true, video: { cover: "c" } } } }))).toEqual({ visibility: "private", status: 0, cover: null });
  });
  test("a page with no data block (bot check) is unknown, never private", () => {
    expect(parseVideoPage("<html>verify you are human</html>").visibility).toBe("unknown");
  });
  test("network failure is unknown", async () => {
    const boom = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    expect((await videoInfo("https://tiktok.com/@a/video/1234567890", boom)).visibility).toBe("unknown");
  });
  test("ids and the canonical host", () => {
    expect(videoIdOf("https://tiktok.com/@gghb474/video/7702402635566976286")).toBe("7702402635566976286");
    expect(canonicalUrl("https://tiktok.com/@a/video/1")).toBe("https://www.tiktok.com/@a/video/1");
  });
  test("cover download keeps a real image and refuses an oversized or non-image body", async () => {
    const dir = mkdtempSync(join(tmpdir(), "covers-"));
    expect(await downloadCover("1", "https://cdn/x", dir, respond("x".repeat(5000), 200, "image/jpeg"))).toBe(join(dir, "1.jpg"));
    expect(await downloadCover("2", "https://cdn/x", dir, respond("x".repeat(500_000), 200, "image/jpeg"))).toBeNull();
    expect(await downloadCover("3", "https://cdn/x", dir, respond("<html>", 200, "text/html"))).toBeNull();
    expect(await downloadCover("4", null, dir)).toBeNull();
  });
});

describe("creator levels", () => {
  const W = { from: "2026-11-02", to: "2026-11-08" };
  const vids = [
    ...Array.from({ length: 12 }, (_, i) => ({ handle: `c${i}`, gmv: 1000 - i * 10, posted: i < 6 ? "2026-11-03" : "2026-10-20" })),
    { handle: "c0", gmv: 50, posted: "2026-10-15" },
    { handle: "z1", gmv: 0, posted: "2026-11-04" },
    { handle: "z2", gmv: 0, posted: "2026-10-12" },
  ];
  const rows = creatorLevels(vids, W, [10, 50]);
  test("bands by rank, counts and GMV add up", () => {
    expect(rows.map((r) => [r.level, r.creators])).toEqual([["Top 10", 10], ["Ranks 11 to 50", 2], ["Posted, no sales yet", 2]]);
    expect(rows.reduce((a, r) => a + r.creators, 0)).toBe(14);
    expect(rows.reduce((a, r) => a + r.gmv, 0)).toBeCloseTo(vids.reduce((a, v) => a + v.gmv, 0));
    expect(rows.reduce((a, r) => a + r.gmvShare, 0)).toBeCloseTo(100);
  });
  test("median videos and posted-this-week share", () => {
    expect(rows[0]!.medianVideos).toBe(1);
    expect(rows[0]!.postedInW).toBeCloseTo(60);
    expect(rows[2]!.postedInW).toBe(50);
  });
});
