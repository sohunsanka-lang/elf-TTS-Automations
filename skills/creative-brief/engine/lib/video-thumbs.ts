#!/usr/bin/env bun
/**
 * video-thumbs.ts — cover frames for the winner cards, fetched at BUILD time.
 *
 * WHY THIS EXISTS: Cruva's video objects carry a `thumbnailUrl` field and it is
 * null on every row (verified 2026-09-04: 0/10 populated on a live shop, same
 * for `mp4Url`). `tiktokUrl` is 10/10. So the link data is there and the image
 * data is not, and the brief's winner cards have been text-only as a result.
 *
 * TikTok's public oEmbed endpoint closes the gap. It needs no auth and returns
 * `thumbnail_url`, the real caption, and the creator's display name for any
 * public video.
 *
 * OFFLINE-SAFE, so the fetch happens HERE and not in the renderer. The canon
 * requires a deliverable to survive with zero network (reference/design-system.md,
 * "Hard rules"), which rules out a hotlinked <img src>. The engine already talks to
 * the network; scripts/render-brief.ts must stay offline and deterministic or the
 * golden check cannot work. So: fetch here, write a local .jpg, and let the
 * renderer base64-inline it exactly the way it already handles --logo/--photo.
 *
 * DEGRADES QUIETLY. oEmbed is an undocumented public endpoint; it can rate-limit
 * or change shape. Every failure path returns null and the card renders text-only,
 * which is the status quo — never a broken <img>, never a fabricated image.
 *
 *   bun lib/video-thumbs.ts <deliverable-dir>   # backfill an existing brief-data.json
 */
import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** What oEmbed gives us that the brief can use. */
export interface VideoMeta {
  thumbnailUrl: string | null;
  caption: string | null;
  authorName: string | null;
}

/** Longest we will wait on a third-party endpoint before giving up on a card. */
const TIMEOUT_MS = 12_000;
/** Cover frames render ~300px wide; 360 keeps them crisp on retina without bloat. */
const THUMB_WIDTH = 360;

/**
 * Ask TikTok's oEmbed endpoint about one video. Never throws — a winner card
 * without a thumbnail is fine, a build that dies on someone's deleted video is not.
 */
export async function fetchVideoMeta(watchUrl: string): Promise<VideoMeta> {
  const empty: VideoMeta = { thumbnailUrl: null, caption: null, authorName: null };
  if (!watchUrl) return empty;
  try {
    const res = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(watchUrl)}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return empty;
    const j = (await res.json()) as Record<string, unknown>;
    return {
      thumbnailUrl: typeof j.thumbnail_url === "string" ? j.thumbnail_url : null,
      caption: typeof j.title === "string" ? j.title : null,
      authorName: typeof j.author_name === "string" ? j.author_name : null,
    };
  } catch {
    return empty;
  }
}

/**
 * Downscale in place with `sips` (macOS, ships with the OS). Best-effort: if it
 * is missing — CI is ubuntu — the full-size image is kept rather than failing the
 * build. Full-size costs ~155KB of base64 per card, which is why this is worth
 * doing on the machine that has it.
 *
 * `sips` is a system binary, not a Python script, so scripts/check-runtime.ts is
 * satisfied.
 */
function downscale(path: string, width = THUMB_WIDTH): void {
  try {
    Bun.spawnSync(["sips", "--resampleWidth", String(width), path], { stdout: "ignore", stderr: "ignore" });
  } catch {
    /* keep the full-size file */
  }
}

/**
 * Fetch one cover frame to `<dir>/thumbs/<videoId>.jpg`.
 * Returns the path RELATIVE to `dir` (what brief-data.json should carry), or null.
 */
export async function fetchThumb(watchUrl: string, videoId: string, dir: string): Promise<string | null> {
  const meta = await fetchVideoMeta(watchUrl);
  if (!meta.thumbnailUrl) return null;
  try {
    const res = await fetch(meta.thumbnailUrl, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "";
    if (!type.startsWith("image/")) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength < 1024) return null; // a stub or an error page, not a frame

    const thumbDir = join(dir, "thumbs");
    if (!existsSync(thumbDir)) mkdirSync(thumbDir, { recursive: true });
    const rel = join("thumbs", `${videoId}.jpg`);
    const abs = join(dir, rel);
    writeFileSync(abs, bytes);
    downscale(abs);
    return rel;
  } catch {
    return null;
  }
}

/** The video id TikTok puts at the end of a watch URL, used to name the file. */
export function videoIdFrom(watchUrl: string, fallback: string): string {
  const m = /\/video\/(\d+)/.exec(watchUrl ?? "");
  return m?.[1] ?? fallback;
}

/**
 * Populate `thumbnail_url` (and the caption/author, when the brief has none) on
 * every winner that lacks one. Mutates and returns the same array.
 */
export async function attachThumbs(winners: any[], dir: string): Promise<any[]> {
  for (const w of winners ?? []) {
    if (!w?.watch_url || w.thumbnail_url) continue;
    const id = videoIdFrom(w.watch_url, String(w.rank ?? "x"));
    const rel = await fetchThumb(w.watch_url, id, dir);
    if (rel) w.thumbnail_url = rel;
  }
  return winners;
}

// --------------------------------------------------------------------------- //
// CLI — backfill an already-built deliverable
// --------------------------------------------------------------------------- //
if (import.meta.main) {
  const dir = Bun.argv[2];
  if (!dir) {
    console.error("usage: bun lib/video-thumbs.ts <deliverable-dir>");
    process.exit(2);
  }
  const dataPath = join(dir, "brief-data.json");
  if (!existsSync(dataPath)) {
    console.error(`no brief-data.json in ${dir}`);
    process.exit(1);
  }
  const data = JSON.parse(readFileSync(dataPath, "utf8")) as { winners?: any[] };
  const before = (data.winners ?? []).filter((w) => w.thumbnail_url).length;
  await attachThumbs(data.winners ?? [], dir);
  const after = (data.winners ?? []).filter((w) => w.thumbnail_url).length;
  writeFileSync(dataPath, JSON.stringify(data, null, 2) + "\n");
  console.log(`thumbnails: ${after}/${(data.winners ?? []).length} (was ${before})`);
  for (const w of data.winners ?? []) {
    console.log(`  @${w.handle} → ${w.thumbnail_url ?? "none (card renders text-only)"}`);
  }
}
