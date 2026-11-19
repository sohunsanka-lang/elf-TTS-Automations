import { describe, expect, test } from "bun:test";
import { checkPage, downloadWithFallback, parsePage } from "../lib/media/tiktok-page.ts";
import { DownloadError } from "../lib/media/video-download.ts";

const page = (detail: unknown) =>
  `<html><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { "webapp.video-detail": detail } })}</script></html>`;
const LIVE = page({ statusCode: 0, statusMsg: "", itemInfo: { itemStruct: { video: { playAddr: "https://v16-webapp-prime.us.tiktok.com/video/x" } } } });
// What csnyder29 7706735882820177183 returned on 2026-11-12, which yt-dlp called "IP address is blocked".
const DELETED = page({ statusCode: 10204, statusMsg: "status_deleted" });
const MP4 = new Uint8Array(200 * 1024);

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
    return new Response(routes.play ?? new Uint8Array(0), { status: 200 });
  }) as unknown as typeof fetch;
  return { f, calls };
}
const URL_ = "https://www.tiktok.com/@h/video/1";
const blocked = () => Promise.reject(new DownloadError("Your IP address is blocked from accessing this post", "blocked"));

describe("TikTok page", () => {
  test("parses live, deleted and unparseable pages", () => {
    expect(parsePage(LIVE)).toMatchObject({ status: "live", playAddr: "https://v16-webapp-prime.us.tiktok.com/video/x" });
    expect(parsePage(DELETED)).toEqual({ status: "gone", code: 10204, msg: "status_deleted" });
    expect(parsePage("<html>captcha</html>").status).toBe("unknown");
    expect(parsePage(page({ statusCode: 10231, statusMsg: "" })).status).toBe("unknown");
  });

  test("a page that will not load is unknown, never an error", async () => {
    expect((await checkPage(URL_, fetcher({ page: 403 }).f)).status).toBe("unknown");
  });

  test("2026-11-12: a deleted post is restricted at once, and yt-dlp is never run", async () => {
    let ran = false;
    const p = downloadWithFallback({ url: URL_, maxBytes: 14 << 20, fetcher: fetcher({ page: DELETED }).f, ytDlp: async () => { ran = true; return MP4; } });
    await expect(p).rejects.toMatchObject({ kind: "restricted" });
    expect(ran).toBe(false);
  });

  test("live post: yt-dlp result is used, playAddr is not fetched", async () => {
    const { f, calls } = fetcher({ page: LIVE, play: MP4 });
    expect((await downloadWithFallback({ url: URL_, maxBytes: 14 << 20, fetcher: f, ytDlp: async () => MP4 })).length).toBe(MP4.length);
    expect(calls).toHaveLength(1);
  });

  test("yt-dlp fails on a live post: the page's playAddr is the backup", async () => {
    const logs: string[] = [];
    const out = await downloadWithFallback({ url: URL_, maxBytes: 14 << 20, fetcher: fetcher({ page: LIVE, play: MP4 }).f, ytDlp: blocked, log: (l) => logs.push(l), videoId: "1" });
    expect(out.length).toBe(MP4.length);
    expect(logs[0]).toStartWith("FALLBACK 1:");
  });

  test("both fail: yt-dlp's error stands, so retries and alerts work as before", async () => {
    const p = downloadWithFallback({ url: URL_, maxBytes: 14 << 20, fetcher: fetcher({ page: LIVE, play: 403 }).f, ytDlp: blocked });
    await expect(p).rejects.toMatchObject({ kind: "blocked" });
  });

  test("page unknown: yt-dlp alone, as before", async () => {
    const p = downloadWithFallback({ url: URL_, maxBytes: 14 << 20, fetcher: fetcher({ page: 500 }).f, ytDlp: blocked });
    await expect(p).rejects.toMatchObject({ kind: "blocked" });
  });

  test("playAddr over the size cap is too_large", async () => {
    const p = downloadWithFallback({ url: URL_, maxBytes: 100 * 1024, fetcher: fetcher({ page: LIVE, play: MP4 }).f, ytDlp: blocked });
    await expect(p).rejects.toMatchObject({ kind: "too_large" });
  });
});
