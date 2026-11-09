import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_FAILS, NEED, nextToCheck, resolveBuckets, walkBucket, type Group, type MediaLedger, type VideoRef } from "../lib/media/buckets.ts";
import { canonicalUrl, videoIdOf } from "../lib/media/tiktok.ts";
import { ffmpegPath, ffprobePath } from "../lib/media/frames.ts";
import { fetchVideo, markEntry } from "../media.ts";
import { applyMedia, creatorLevels, type Facts } from "../weekly-exec-report.ts";

// The Cruva connector tool's real answers, verbatim (get_video_download_url, Naturium shop, 2026-11-09).
const TOOL_UNAVAILABLE = "API error 404: No download URL found for this video. It may be private, deleted, or unavailable in this region.";
const TOOL_OK_PREFIX = "Download URL for video 7702402635566976286 by @gghb474 (temporary link, expires shortly):";

const v = (id: string, extra: Partial<VideoRef> = {}): VideoRef => ({ id, handle: `h${id}`, url: `https://www.tiktok.com/@h${id}/video/${id}`, gmv: 100, views: 1000, posted: "2026-11-03", product: "P", hook: null, overview: null, points: [], ...extra });
const g = (key: string, ...ids: string[]): Group => ({ key, meta: {}, videos: ids.map((i) => v(i)) });
const ok = (frames: string[] = []): MediaLedger[string] => ({ status: "available", frames, checkedAt: "t" });
const gone = (): MediaLedger[string] => ({ status: "unavailable", frames: [], checkedAt: "t", note: TOOL_UNAVAILABLE });
const err = (): MediaLedger[string] => ({ status: "error", frames: [], checkedAt: "t", note: "timeout" });

describe("buckets: top N available", () => {
  const groups = ["10000001", "10000002", "10000003", "10000004", "10000005"].map((id) => g(id, id));

  test("nothing checked: asks for exactly N, no more", () => {
    const w = walkBucket(groups, 3, {});
    expect(w.picks).toEqual([]);
    expect(w.needed.map((x) => x.id)).toEqual(["10000001", "10000002", "10000003"]);
  });
  test("an unavailable video is skipped and rank 4 takes its place", () => {
    const w = walkBucket(groups, 3, { "10000001": gone(), "10000002": ok(), "10000003": ok(), "10000004": ok() });
    expect(w.picks.map((p) => [p.video.id, p.rank])).toEqual([["10000002", 2], ["10000003", 3], ["10000004", 4]]);
    expect(w.needed).toEqual([]);
  });
  test("an error is never treated as available", () => {
    const w = walkBucket(groups, 3, { "10000001": err(), "10000002": ok(), "10000003": ok() });
    expect(w.picks.map((p) => p.video.id)).toEqual(["10000002", "10000003"]);
    expect(w.needed.map((x) => x.id)).toEqual(["10000004"]);
  });
  test("a group falls back to its next video before the bucket moves on (creators, products)", () => {
    const w = walkBucket([g("creatorA", "20000001", "20000002"), g("creatorB", "20000003")], 2, { "20000001": gone(), "20000002": ok(), "20000003": ok() });
    expect(w.picks.map((p) => [p.group.key, p.video.id])).toEqual([["creatorA", "20000002"], ["creatorB", "20000003"]]);
  });
  test("creators: a group that fails twice is skipped, so a private account cannot eat the round", () => {
    const w = walkBucket([g("private", "21000001", "21000002", "21000003"), g("next", "21000004")], 1, { "21000001": gone(), "21000002": gone() }, MAX_FAILS.creators);
    expect(w.needed.map((x) => x.id)).toEqual(["21000004"]);
  });
  test("past the cap a video already checked available is still used", () => {
    const w = walkBucket([g("c", "22000001", "22000002", "22000003")], 1, { "22000001": gone(), "22000002": gone(), "22000003": ok() }, 2);
    expect(w.picks.map((p) => p.video.id)).toEqual(["22000003"]);
  });
  test("products have no cap: two dead videos do not drop a top product", () => {
    expect(MAX_FAILS.products).toBeUndefined();
    const b = { products: [g("topProduct", "23000001", "23000002", "23000003")] };
    expect(nextToCheck(b, { "23000001": gone(), "23000002": gone() }).map((x) => x.id)).toEqual(["23000003"]);
    expect(nextToCheck({ creators: b.products }, { "23000001": gone(), "23000002": gone() })).toEqual([]);
  });
  test("a video in two buckets is asked for once", () => {
    const todo = nextToCheck({ newW: [g("a", "30000001")], l30: [g("a", "30000001"), g("b", "30000002")] }, {});
    expect(todo.map((x) => [x.id, x.buckets])).toEqual([["30000001", ["newW", "l30"]], ["30000002", ["l30"]]]);
  });
  test("next is empty once every bucket is settled; resolve reports 0 unresolved", () => {
    const b = { newW: [g("a", "40000001"), g("b", "40000002"), g("c", "40000003"), g("d", "40000004")] };
    const ledger: MediaLedger = { "40000001": ok(), "40000002": gone(), "40000003": ok(), "40000004": ok() };
    expect(nextToCheck(b, ledger)).toEqual([]);
    const r = resolveBuckets(b, ledger);
    expect(r.unresolved).toBe(0);
    expect(r.picks.newW.map((p) => p.video.id)).toEqual(["40000001", "40000003", "40000004"]);
  });
  test("a short bucket (everything checked, fewer than N available) settles with what there is", () => {
    const b = { newW: [g("a", "50000001"), g("b", "50000002")] };
    const r = resolveBuckets(b, { "50000001": ok(), "50000002": gone() });
    expect([r.unresolved, r.picks.newW.length]).toEqual([0, 1]);
  });
  test("with video_media off nothing is checked and the top N are shown as ranked", () => {
    const r = resolveBuckets({ l30: groups }, {}, false);
    expect(r.picks.l30.map((p) => p.video.id)).toEqual(["10000001", "10000002", "10000003"]);
    expect(r.unresolved).toBe(0);
  });
  test("bucket sizes", () => expect(NEED).toEqual({ newW: 3, l30: 3, creators: 3, products: 3, ads: 3, competitors: 2 }));
});

describe("mark: only the tool's own words mean unavailable", () => {
  test("the real 404 text marks unavailable", () => expect(markEntry("unavailable", TOOL_UNAVAILABLE)?.status).toBe("unavailable"));
  test("unavailable without the tool's text is refused", () => {
    expect(markEntry("unavailable", "I think it is private")).toBeNull();
    expect(markEntry("unavailable")).toBeNull();
    expect(markEntry("unavailable", TOOL_OK_PREFIX)).toBeNull();
  });
  test("error needs no text", () => expect(markEntry("error")?.status).toBe("error"));
});

describe("fetch: download, validate, frames", () => {
  const dir = () => mkdtempSync(join(tmpdir(), "media-"));
  const respond = (body: string | Uint8Array, status = 200) => (async () => new Response(body, { status })) as unknown as typeof fetch;

  test("an expired or refused link is an error, not available", async () => {
    const e = await fetchVideo(dir(), "7702402635566976286", "https://example.invalid/v.mp4", respond("AccessDenied", 403));
    expect(e.status).toBe("error");
    expect(e.note).toContain("HTTP 403");
  });
  test("a tiny body is not a video", async () => {
    expect((await fetchVideo(dir(), "7702402635566976286", "https://x/v.mp4", respond("<html></html>"))).status).toBe("error");
  });
  test("refuses a non-https link and a bad id", async () => {
    expect((await fetchVideo(dir(), "7702402635566976286", "http://x/v.mp4")).status).toBe("error");
    expect((await fetchVideo(dir(), "abc", "https://x/v.mp4")).status).toBe("error");
  });
  const ff = ffmpegPath(), fp = ffprobePath();
  test.skipIf(!ff || !fp)("a real MP4 gives two frames and the MP4 is deleted", async () => {
    const d = dir();
    const src = join(d, "src.mp4");
    const r = Bun.spawnSync([ff!, "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=720x1280:rate=15", "-t", "3", "-vf", "noise=alls=30:allf=t", "-pix_fmt", "yuv420p", src]);
    expect(r.exitCode).toBe(0);
    const e = await fetchVideo(d, "7702402635566976286", "https://x/v.mp4", respond(readFileSync(src)));
    expect([e.status, e.note]).toEqual(["available", undefined]);
    expect(e.frames).toEqual(["frames/7702402635566976286-a.jpg", "frames/7702402635566976286-b.jpg"]);
    expect(await Bun.file(join(d, "videos", "7702402635566976286.mp4")).exists()).toBe(false);
  });
});

describe("applyMedia: picks persisted onto facts", () => {
  const base = { videoBuckets: {
    newW: [g("n1", "60000001"), g("n2", "60000002"), g("n3", "60000003"), g("n4", "60000004")],
    l30: [g("l1", "60000001"), g("l2", "60000005"), g("l3", "60000006")],
  } } as unknown as Facts;
  base.videoBuckets!.newW![2]!.videos[0]!.hook = "a real hook";
  test("spotlight 1 = first available new video with a hook; spotlight 2 = first L30 that is not spotlight 1", () => {
    const f = applyMedia(base, { "60000001": gone(), "60000002": ok(), "60000003": ok(["frames/a.jpg"]), "60000004": ok(), "60000005": ok(), "60000006": ok() }, true);
    expect(f.spotlights!.map((s) => [s.id, s.tag])).toEqual([["60000003", "#3 new video this week"], ["60000005", "#2 video, last 30 days"]]);
    expect(f.media).toMatchObject({ checkedAvailability: true, checked: 6, unavailable: 1, errors: 0, unresolved: 0, frames: { "60000003": ["frames/a.jpg"] } });
    expect(f.creativePicks!.map((c) => c.video.id)).toEqual(["60000005", "60000006"]);
  });
  test("unchecked videos are counted, so --final can refuse", () => {
    expect(applyMedia(base, {}, true).media!.unresolved).toBeGreaterThan(0);
  });
  test("closed at the call limit: nothing blocks --final, the empty slots are counted, unchecked videos are not shown", () => {
    const m = applyMedia(base, { "60000001": gone() }, true, true);
    expect(m.media!.unresolved).toBe(0);
    expect(m.media!.unfilled).toBeGreaterThan(0);
    expect(m.spotlights).toEqual([]);
  });
  test("confirmed-unavailable ids are listed for every later list to drop", () => {
    expect(applyMedia(base, { "60000001": gone(), "60000002": ok() }, true).media!.excluded).toEqual(["60000001"]);
  });
});

describe("urls", () => {
  test("ids and the canonical host", () => {
    expect(videoIdOf("https://tiktok.com/@gghb474/video/7702402635566976286")).toBe("7702402635566976286");
    expect(canonicalUrl("https://tiktok.com/@a/video/1")).toBe("https://www.tiktok.com/@a/video/1");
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
    expect(rows.reduce((a, r) => a + r.gmv, 0)).toBeCloseTo(vids.reduce((a, v) => a + v.gmv, 0));
    expect(rows.reduce((a, r) => a + r.gmvShare, 0)).toBeCloseTo(100);
  });
  test("median videos and posted-this-week share", () => {
    expect(rows[0]!.medianVideos).toBe(1);
    expect(rows[0]!.postedInW).toBeCloseTo(60);
    expect(rows[2]!.postedInW).toBe(50);
  });
});
