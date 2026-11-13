/**
 * The TikTok video page itself, read by downloadVideo() before and after yt-dlp (Sam at Cruva's
 * method, 2026-11-12). Reference copy: Cakesbody-TTS-Automations
 * skills/content-analyzer/engine/lib/media/tiktok-page.ts (PR #36, 0aae89e). Self-contained on purpose
 * (no import from video-download.ts), so the same file can be vendored next to any copy of the downloader.
 *
 * The page embeds its data as JSON in <script id="__UNIVERSAL_DATA_FOR_REHYDRATION__">. Under
 * `webapp.video-detail` it says whether the post exists (`statusCode` 0) and, when it does, gives the
 * mp4 address in `itemInfo.itemStruct.video.playAddr`, which downloads with the page's cookies.
 *
 * Why: yt-dlp reports a deleted post as "Your IP address is blocked from accessing this post". On
 * 2026-11-12 all 22 such posts in a CAKES run were `statusCode 10204, status_deleted` on their page.
 * The page check names a gone post at once, and playAddr is a second way to download a live post when
 * yt-dlp fails. The playAddr host is *.tiktok.com (e.g. v16-webapp-prime.us.tiktok.com), so a cloud
 * environment needs that host on its allowlist for the backup to work.
 */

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

/** Only TikTok watch pages are checked; anything else (a test URL, a direct file) is "unknown" without a request. */
export function isTikTokWatchUrl(url: string): boolean {
  return /^https:\/\/www\.tiktok\.com\/@[^/]+\/video\/\d+/i.test(url);
}

/** Never throws: a page that will not load or parse is "unknown", and the caller downloads as before. */
export async function checkPage(url: string, fetcher: typeof fetch = fetch): Promise<PageCheck> {
  if (!isTikTokWatchUrl(url)) return { status: "unknown", reason: "not a TikTok watch URL" };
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

export type PlayAddrFailure = "too_large" | "transient" | "unknown";
export class PlayAddrError extends Error {
  constructor(msg: string, readonly kind: PlayAddrFailure) {
    super(msg);
  }
}

/** Download the page's playAddr with the page's cookies, capped at maxBytes. Throws PlayAddrError. */
export async function fetchPlayAddr(args: { playAddr: string; cookie: string; maxBytes: number; fetcher?: typeof fetch }): Promise<Uint8Array> {
  const f = args.fetcher ?? fetch;
  let r: Response;
  try {
    r = await f(args.playAddr, {
      headers: { "user-agent": UA, referer: "https://www.tiktok.com/", ...(args.cookie ? { cookie: args.cookie } : {}) },
      signal: AbortSignal.timeout(PLAY_TIMEOUT_MS),
    });
  } catch (e) {
    throw new PlayAddrError(`playAddr fetch failed: ${e instanceof Error ? e.message : String(e)}`, "transient");
  }
  if (!r.ok) throw new PlayAddrError(`playAddr HTTP ${r.status}`, r.status === 429 || r.status >= 500 ? "transient" : "unknown");
  const len = Number(r.headers.get("content-length") ?? 0);
  if (len > args.maxBytes) throw new PlayAddrError(`playAddr file too large (${len} bytes > ${args.maxBytes})`, "too_large");
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (bytes.length > args.maxBytes) throw new PlayAddrError(`playAddr file too large (${bytes.length} bytes > ${args.maxBytes})`, "too_large");
  return bytes;
}
