import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkPage, parsePage } from "../lib/tiktok-page.ts";
import { downloadVideo, type Spawner } from "../lib/video-download.ts";

const page = (detail: unknown) =>
  `<html><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { "webapp.video-detail": detail } })}</script></html>`;
const LIVE = page({ statusCode: 0, statusMsg: "", itemInfo: { itemStruct: { video: { playAddr: "https://v16-webapp-prime.us.tiktok.com/video/x" } } } });
// What csnyder29 7706735882820177183 returned on 2026-11-12, which yt-dlp called "IP address is blocked".
const DELETED = page({ statusCode: 10204, statusMsg: "status_deleted" });
const MP4 = new Uint8Array(200 * 1024);
const URL_ = "https://www.tiktok.com/@h/video/1";

function fetcher(routes: { page?: string | number; play?: Uint8Array | number }) {
  const calls: string[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push(String(url));
    if (String(url).includes("www.tiktok.com")) {
      if (typeof routes.page === "number") return new Response("", { status: routes.page });
      return new Response(routes.page ?? "", { status: 200, headers: { "set-cookie": "tt_chain_token=abc; Path=/" } });
    }
    expect((init?.headers as Record<string, string>).cookie).toBe("tt_chain_token=abc");
    if (typeof routes.play === "number") return new Response("", { status: routes.play });
    return new Response((routes.play ?? new Uint8Array(0)) as unknown as Blob, { status: 200 });
  }) as unknown as typeof fetch;
  return { f, calls };
}
const ytBlocked: Spawner = async () => ({ exitCode: 1, stderr: "ERROR: [TikTok] 1: Your IP address is blocked from accessing this post" });
const ytOk: Spawner = async (cmd) => {
  await Bun.write(cmd[cmd.indexOf("-o") + 1]!, MP4);
  return { exitCode: 0, stderr: "" };
};
const dir = () => mkdtempSync(join(tmpdir(), "tt-page-"));

describe("TikTok page", () => {
  test("parses live, deleted and unparseable pages", () => {
    expect(parsePage(LIVE)).toMatchObject({ status: "live", playAddr: "https://v16-webapp-prime.us.tiktok.com/video/x" });
    expect(parsePage(DELETED)).toEqual({ status: "gone", code: 10204, msg: "status_deleted" });
    expect(parsePage("<html>captcha</html>").status).toBe("unknown");
    expect(parsePage(page({ statusCode: 10231, statusMsg: "" })).status).toBe("unknown");
  });

  test("only TikTok watch URLs are fetched; a failing page is unknown, never an error", async () => {
    const { f, calls } = fetcher({ page: 403 });
    expect((await checkPage("https://t/9", f)).status).toBe("unknown");
    expect(calls).toHaveLength(0);
    expect((await checkPage(URL_, f)).status).toBe("unknown");
  });
});

describe("downloadVideo with the page check (2026-11-12)", () => {
  test("a deleted post is restricted at once, and yt-dlp never runs", async () => {
    let ran = false;
    const p = downloadVideo({ videoId: "1", mp4Url: null, tiktokUrl: URL_, destDir: dir(), pageFetcher: fetcher({ page: DELETED }).f, spawner: async (c) => { ran = true; return ytOk(c); } });
    await expect(p).rejects.toMatchObject({ kind: "restricted" });
    expect(ran).toBe(false);
  });

  test("live post: yt-dlp's file, playAddr never fetched", async () => {
    const { f, calls } = fetcher({ page: LIVE, play: MP4 });
    const r = await downloadVideo({ videoId: "1", mp4Url: null, tiktokUrl: URL_, destDir: dir(), pageFetcher: f, spawner: ytOk });
    expect(r.source).toBe("yt-dlp");
    expect(calls).toHaveLength(1);
  });

  test("yt-dlp fails on a live post: the page's playAddr is the backup", async () => {
    const r = await downloadVideo({ videoId: "1", mp4Url: null, tiktokUrl: URL_, destDir: dir(), pageFetcher: fetcher({ page: LIVE, play: MP4 }).f, spawner: ytBlocked });
    expect(r).toMatchObject({ source: "page", bytes: MP4.length });
    expect(await Bun.file(r.filePath).exists()).toBe(true);
  });

  test("both fail: yt-dlp's error stands", async () => {
    const p = downloadVideo({ videoId: "1", mp4Url: null, tiktokUrl: URL_, destDir: dir(), pageFetcher: fetcher({ page: LIVE, play: 403 }).f, spawner: ytBlocked });
    await expect(p).rejects.toThrow(/IP address is blocked/);
  });

  test("page unknown: yt-dlp alone, as before", async () => {
    const p = downloadVideo({ videoId: "1", mp4Url: null, tiktokUrl: URL_, destDir: dir(), pageFetcher: fetcher({ page: 500 }).f, spawner: ytBlocked });
    await expect(p).rejects.toThrow(/IP address is blocked/);
  });

  test("playAddr over the size cap is too_large", async () => {
    const p = downloadVideo({ videoId: "1", mp4Url: null, tiktokUrl: URL_, destDir: dir(), pageFetcher: fetcher({ page: LIVE, play: new Uint8Array(11 * 1024 * 1024) }).f, spawner: ytBlocked });
    await expect(p).rejects.toMatchObject({ kind: "too_large" });
  });
});
