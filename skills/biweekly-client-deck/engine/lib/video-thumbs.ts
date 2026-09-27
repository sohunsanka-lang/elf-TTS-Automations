/**
 * video-thumbs — cover frames for the video cards, fetched at GATHER time.
 *
 * Vendored from the creative-brief engine's recipe: Cruva's video rows carry no
 * thumbnail, TikTok's public oEmbed endpoint does. The frame is fetched here,
 * downscaled with `sips` (macOS; full size kept elsewhere), cached under
 * `<deliverable dir>/thumbs/<videoId>.jpg`, and stored in the fixture as a data
 * URI so the renderer stays offline and the golden stays deterministic (the
 * golden fixture is captured with --no-thumbs).
 *
 * Never throws. A card without a frame renders a dot matrix; never a broken
 * <img>, never a fabricated image.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const TIMEOUT_MS = 12_000;

export interface Thumb { dataUri: string | null; caption: string | null }

export function videoIdFrom(url: string | null, fallback: string): string {
  const m = /\/video\/(\d+)/.exec(url ?? "");
  return m?.[1] ?? fallback;
}

async function oembed(watchUrl: string): Promise<{ thumbnailUrl: string | null; caption: string | null }> {
  try {
    const res = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(watchUrl)}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) return { thumbnailUrl: null, caption: null };
    const j = (await res.json()) as Record<string, unknown>;
    return { thumbnailUrl: typeof j.thumbnail_url === "string" ? j.thumbnail_url : null, caption: typeof j.title === "string" ? j.title : null };
  } catch {
    return { thumbnailUrl: null, caption: null };
  }
}

function downscale(path: string, width: number): void {
  try {
    Bun.spawnSync(["sips", "--resampleWidth", String(width), path], { stdout: "ignore", stderr: "ignore" });
  } catch { /* keep full size */ }
}

/** Fetch (or read from cache) one frame as a JPEG data URI. */
export async function fetchThumb(watchUrl: string | null, videoId: string, cacheDir: string, width = 360): Promise<Thumb> {
  const thumbDir = join(cacheDir, "thumbs");
  const abs = join(thumbDir, `${videoId}.jpg`);
  if (existsSync(abs)) {
    return { dataUri: `data:image/jpeg;base64,${readFileSync(abs).toString("base64")}`, caption: null };
  }
  if (!watchUrl) return { dataUri: null, caption: null };
  const meta = await oembed(watchUrl);
  if (!meta.thumbnailUrl) return { dataUri: null, caption: meta.caption };
  try {
    const res = await fetch(meta.thumbnailUrl, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) return { dataUri: null, caption: meta.caption };
    const type = res.headers.get("content-type") ?? "";
    if (!type.startsWith("image/")) return { dataUri: null, caption: meta.caption };
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength < 1024) return { dataUri: null, caption: meta.caption };
    if (!existsSync(thumbDir)) mkdirSync(thumbDir, { recursive: true });
    writeFileSync(abs, bytes);
    downscale(abs, width);
    return { dataUri: `data:image/jpeg;base64,${readFileSync(abs).toString("base64")}`, caption: meta.caption };
  } catch {
    return { dataUri: null, caption: meta.caption };
  }
}

/** Fetch frames for a list of videos; returns a map keyed by video id. Sequential, polite. */
export async function fetchThumbs(
  videos: { videoId: string; url: string | null }[],
  cacheDir: string,
  width = 360,
): Promise<Record<string, Thumb>> {
  const out: Record<string, Thumb> = {};
  for (const v of videos) {
    if (!v.videoId || out[v.videoId]) continue;
    out[v.videoId] = await fetchThumb(v.url, v.videoId, cacheDir, width);
  }
  return out;
}
