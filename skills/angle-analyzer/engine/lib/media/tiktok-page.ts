/**
 * The TikTok video page itself, read before and after yt-dlp (Sam at Cruva's method, 2026-11-12).
 *
 * The page embeds its data as JSON in <script id="__UNIVERSAL_DATA_FOR_REHYDRATION__">. Under
 * `webapp.video-detail` it says whether the post exists (`statusCode` 0) and, when it does, gives the
 * mp4 address in `itemInfo.itemStruct.video.playAddr`.
 *
 * Why: yt-dlp reports a deleted post as "Your IP address is blocked from accessing this post". On
 * 2026-11-12 all 22 "blocked" posts were `statusCode 10204, status_deleted` on their page, so the
 * engine retried deleted posts for 3 days and raised a false "runner blocked" alert. The page check
 * marks such a post unavailable at once, and `playAddr` is a second way to download a live post when
 * yt-dlp fails.
 */

import { DownloadError, MIN_BYTES } from "./video-download.ts";

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
export const PAGE_TIMEOUT_MS = 20_000;
export const PLAY_TIMEOUT_MS = 120_000;

/** Page status codes that mean the post is gone for everyone: deleted, private post, private account. */
const GONE_CODES = new Set([10204, 10216, 10222]);
const GONE_MSG = /deleted|private|not_?exist|under_?review|audit|unavailable/i;

export type PageCheck =
  | { status: "live"; playAddr: string | null; cookie: string }
  | { status: "gone"; code: number; msg: string }
  | { status: "unknown"; reason: string };

/** Never throws: a page that will not load or parse is "unknown", and the caller downloads as before. */
export async function checkPage(url: string, fetcher: typeof fetch = fetch): Promise<PageCheck> {
  try {
    const r = await fetcher(url, { headers: { "user-agent": UA }, redirect: "follow", signal: AbortSignal.timeout(PAGE_TIMEOUT_MS) });
    if (!r.ok) return { status: "unknown", reason: `page HTTP ${r.status}` };
    const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    return parsePage(await r.text(), cookie);
  } catch (e) {
    return { status: "unknown", reason: `page fetch failed: ${e instanceof Error ? e.message : String(e)}` };
  }
}

export function parsePage(html: string, cookie = ""): PageCheck {
  const m = html.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return { status: "unknown", reason: "no page data script" };
  let detail: { statusCode?: number; statusMsg?: string; itemInfo?: { itemStruct?: { video?: { playAddr?: string } } } } | undefined;
  try {
    detail = JSON.parse(m[1]!)?.__DEFAULT_SCOPE__?.["webapp.video-detail"];
  } catch {
    return { status: "unknown", reason: "page data is not JSON" };
  }
  if (!detail || typeof detail.statusCode !== "number") return { status: "unknown", reason: "no video-detail status on the page" };
  const code = detail.statusCode;
  const msg = detail.statusMsg ?? "";
  if (code === 0) return { status: "live", playAddr: detail.itemInfo?.itemStruct?.video?.playAddr || null, cookie };
  if (GONE_CODES.has(code) || GONE_MSG.test(msg)) return { status: "gone", code, msg };
  return { status: "unknown", reason: `page status ${code} ${msg}`.trim() };
}

/** Download the page's playAddr with the page's cookies. Throws DownloadError. */
export async function downloadPlayAddr(args: { playAddr: string; cookie: string; maxBytes: number; fetcher?: typeof fetch }): Promise<Uint8Array> {
  const f = args.fetcher ?? fetch;
  let r: Response;
  try {
    r = await f(args.playAddr, {
      headers: { "user-agent": UA, referer: "https://www.tiktok.com/", ...(args.cookie ? { cookie: args.cookie } : {}) },
      signal: AbortSignal.timeout(PLAY_TIMEOUT_MS),
    });
  } catch (e) {
    throw new DownloadError(`playAddr fetch failed: ${e instanceof Error ? e.message : String(e)}`, "transient");
  }
  if (!r.ok) throw new DownloadError(`playAddr HTTP ${r.status}`, r.status === 429 || r.status >= 500 ? "transient" : "unknown");
  const len = Number(r.headers.get("content-length") ?? 0);
  if (len > args.maxBytes) throw new DownloadError(`playAddr file too large (${len} bytes > ${args.maxBytes})`, "too_large");
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (bytes.length > args.maxBytes) throw new DownloadError(`playAddr file too large (${bytes.length} bytes > ${args.maxBytes})`, "too_large");
  if (bytes.length < MIN_BYTES) throw new DownloadError(`playAddr file too small (${bytes.length} bytes < ${MIN_BYTES})`);
  return bytes;
}

/**
 * Page first, then yt-dlp, then playAddr:
 *   - page says the post is gone: DownloadError "restricted" (judged from the caption, never retried, no alert);
 *   - otherwise yt-dlp as before;
 *   - yt-dlp failed (not restricted, not too large) and the page gave a playAddr: download that instead;
 *   - both failed: yt-dlp's error, so its kind (blocked, unknown, ...) drives retries and alerts as before.
 */
export async function downloadWithFallback(args: {
  url: string;
  maxBytes: number;
  ytDlp(): Promise<Uint8Array>;
  fetcher?: typeof fetch;
  log?(line: string): void;
  videoId?: string;
}): Promise<Uint8Array> {
  const page = await checkPage(args.url, args.fetcher);
  if (page.status === "gone") throw new DownloadError(`TikTok page says the post is gone (${page.code} ${page.msg})`, "restricted");
  try {
    return await args.ytDlp();
  } catch (e) {
    if (!(e instanceof DownloadError) || e.kind === "restricted" || e.kind === "too_large") throw e;
    if (page.status !== "live" || !page.playAddr) throw e;
    try {
      const bytes = await downloadPlayAddr({ playAddr: page.playAddr, cookie: page.cookie, maxBytes: args.maxBytes, fetcher: args.fetcher });
      args.log?.(`FALLBACK ${args.videoId ?? args.url}: yt-dlp failed (${e.kind}), downloaded from the page's playAddr`);
      return bytes;
    } catch (e2) {
      if (e2 instanceof DownloadError && e2.kind === "too_large") throw e2;
      throw e;
    }
  }
}
