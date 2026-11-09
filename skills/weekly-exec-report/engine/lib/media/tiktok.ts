/**
 * TikTok public video media: is a video still public, and its cover.
 *
 * Source: the public video page (https://www.tiktok.com/@h/video/<id>), which embeds
 * `__UNIVERSAL_DATA_FOR_REHYDRATION__` with `webapp.video-detail`: `statusCode` (0 = live,
 * 10204 = removed, others = private or restricted), `itemStruct.privateItem` and
 * `itemStruct.video.cover`. No sign-in. oEmbed is NOT used for this: it answers 200 even for a
 * video id that does not exist (checked 2026-11-09) and no longer returns a thumbnail.
 *
 * A private or removed video is dropped from every video-level section of the report (spotlights,
 * creatives, best-video picks, what's-working cohorts). Shop GMV totals are untouched: the sales
 * happened whether or not the post is still public.
 *
 * Never throws. A network failure or an unreadable page is "unknown": the video is kept, with no cover.
 */
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type Visibility = "public" | "private" | "unknown";
export interface VideoInfo {
  visibility: Visibility;
  /** TikTok's status code: 0 live, 10204 removed, other = private / restricted. Null when unread. */
  status: number | null;
  /** Signed CDN URL of the cover (expires in hours: download it, never embed the link). */
  cover: string | null;
}

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

/** The numeric video id from any TikTok video URL. */
export const videoIdOf = (url: string): string | null => /\/video\/(\d{8,})/.exec(url)?.[1] ?? null;

/** Cruva hands out bare tiktok.com links; the www host is the canonical one. */
export const canonicalUrl = (url: string): string => url.replace(/^https?:\/\/(?:www\.|m\.)?tiktok\.com\//, "https://www.tiktok.com/");

/** Read the status and cover out of a video page's HTML. Exported for tests. */
export function parseVideoPage(html: string): VideoInfo {
  const m = /<script[^>]*id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!m) return { visibility: "unknown", status: null, cover: null };
  try {
    const d = JSON.parse(m[1]!)?.__DEFAULT_SCOPE__?.["webapp.video-detail"];
    if (!d || typeof d.statusCode !== "number") return { visibility: "unknown", status: null, cover: null };
    const it = d.itemInfo?.itemStruct;
    const live = d.statusCode === 0 && it && it.privateItem !== true;
    const cover = live ? (it.video?.cover || it.video?.originCover || null) : null;
    return { visibility: live ? "public" : "private", status: d.statusCode, cover: typeof cover === "string" ? cover : null };
  } catch {
    return { visibility: "unknown", status: null, cover: null };
  }
}

export async function videoInfo(url: string, fetcher: typeof fetch = fetch, timeoutMs = 15_000): Promise<VideoInfo> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetcher(canonicalUrl(url), { headers: { "user-agent": UA, "accept-language": "en-US,en" }, signal: AbortSignal.timeout(timeoutMs) });
      if (res.status === 429 || res.status >= 500) {
        await res.body?.cancel();
        await Bun.sleep(1500 * 2 ** attempt);
        continue;
      }
      const info = parseVideoPage(await res.text());
      if (info.visibility !== "unknown" || attempt === 2) return info;
      await Bun.sleep(1500 * 2 ** attempt); // a bot-check page has no data block: back off and retry
    } catch {
      if (attempt === 2) break;
    }
  }
  return { visibility: "unknown", status: null, cover: null };
}

/** Run `fn` over `items`, `limit` at a time, in order. */
export async function pool<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  }));
  return out;
}

/** Video info for many URLs, keyed by video id. */
export async function videoInfoMap(urls: string[], opts: { concurrency?: number; fetcher?: typeof fetch } = {}): Promise<Map<string, VideoInfo>> {
  const ids = [...new Map(urls.map((u) => [videoIdOf(u), u] as const)).entries()].filter((e): e is [string, string] => !!e[0]);
  const infos = await pool(ids, opts.concurrency ?? 4, ([, u]) => videoInfo(u, opts.fetcher));
  return new Map(ids.map(([id], i) => [id, infos[i]!]));
}

const MIN_BYTES = 4_000;
const MAX_BYTES = 400_000; // keeps a deck of ~20 covers well under a few MB

/** Download one cover to <dir>/<id>.<ext>. Returns the path, or null. Reuses an earlier download. */
export async function downloadCover(id: string, coverUrl: string | null, dir: string, fetcher: typeof fetch = fetch): Promise<string | null> {
  mkdirSync(dir, { recursive: true });
  for (const ext of ["jpg", "webp", "png"]) {
    const p = join(dir, `${id}.${ext}`);
    if (existsSync(p) && statSync(p).size >= MIN_BYTES) return p;
  }
  if (!coverUrl) return null;
  try {
    const res = await fetcher(coverUrl, { headers: { "user-agent": UA, referer: "https://www.tiktok.com/" }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "";
    const ext = type.includes("webp") ? "webp" : type.includes("png") ? "png" : type.includes("jpeg") || type.includes("jpg") ? "jpg" : null;
    if (!ext) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < MIN_BYTES || buf.length > MAX_BYTES) return null;
    const p = join(dir, `${id}.${ext}`);
    writeFileSync(p, buf);
    return p;
  } catch {
    return null;
  }
}
