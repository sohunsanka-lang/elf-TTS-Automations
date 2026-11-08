/**
 * Download a TikTok video's smallest mp4 with yt-dlp, capped at `maxBytes`. Vendored from
 * CSC-TTS-Automations `lib/media/video-download.ts` (main 2ee6b48), trimmed to the yt-dlp path:
 * Cruva gives a TikTok watch URL, never a direct mp4 URL, so the direct-fetch branch is dropped.
 *
 * yt-dlp is a binary on PATH (the cloud routine installs it with its curl-cffi extra, which TikTok
 * needs for impersonation). The caller deletes the file as soon as it has the bytes.
 */

import { existsSync, mkdirSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";

export const MIN_BYTES = 100 * 1024; // 100 KB

export type Spawner = (cmd: string[], timeoutMs: number) => Promise<{ exitCode: number; stderr: string }>;

/** Whole-download deadline. A smallest-rendition mp4 of at most 14 MiB normally takes seconds. */
export const DOWNLOAD_TIMEOUT_MS = 180_000;

export interface DownloadArgs {
  videoId: string;
  tiktokUrl: string;
  destDir: string;
  /** Size cap. Gemini's inline request limit is 20 MB after base64, so inline callers stay at or under 14 MiB. */
  maxBytes: number;
  spawner?: Spawner;
  timeoutMs?: number;
}

/**
 * Why a download failed, so the caller can decide whether to retry.
 *   restricted: a post-level TikTok restriction (age gate, private, removed). Retrying never helps.
 *   blocked:    TikTok refused this machine's address ("Your IP address is blocked from accessing this
 *               post"). On CSC's 2026-10-05 control test the same address downloaded another video fine,
 *               so it is usually the post, but a runner whose address is being limited would blame every
 *               video. So it is retried on later runs up to `maxAttempts`, and only an attempt that has
 *               run out falls back to a caption-only analysis (see run.ts).
 *   too_large:  the smallest rendition is over the cap.
 *   transient:  a network or rate problem. Worth another try on a later run.
 *   unknown:    anything else.
 */
export type DownloadFailureKind = "restricted" | "blocked" | "too_large" | "transient" | "unknown";

export function classifyDownloadFailure(stderr: string): DownloadFailureKind {
  if (/larger than max-filesize|file too large/i.test(stderr)) return "too_large";
  if (/blocked from accessing this post|IP address is blocked/i.test(stderr)) return "blocked";
  if (/may not be comfortable|age[- ]restricted|private video|video is private|not available in your country|has been removed|video not available/i.test(stderr)) {
    return "restricted";
  }
  if (/ECONNRESET|ETIMEDOUT|timed out|temporar|HTTP Error (429|5\d\d)|Connection reset|Unable to download webpage|Name or service not known/i.test(stderr)) {
    return "transient";
  }
  return "unknown";
}

export class DownloadError extends Error {
  constructor(msg: string, readonly kind: DownloadFailureKind = "unknown") {
    super(`DownloadError: ${msg}`);
  }
}

/**
 * yt-dlp's TikTok extractor only matches www.tiktok.com watch URLs. Cruva returns some links as
 * bare tiktok.com, which fail with "Unsupported URL" wherever the redirect to www is not followed
 * (every one of them in the cloud sandbox, measured on CSC 2026-10-11).
 */
export function canonicalTikTokUrl(url: string): string {
  return url.replace(/^https?:\/\/(?:m\.)?tiktok\.com\//i, "https://www.tiktok.com/");
}

export async function downloadVideo(args: DownloadArgs): Promise<{ filePath: string; bytes: number }> {
  if (!existsSync(args.destDir)) mkdirSync(args.destDir, { recursive: true });
  const filePath = join(args.destDir, `${args.videoId}.mp4`);
  const url = canonicalTikTokUrl(args.tiktokUrl);
  const capMiB = Math.floor(args.maxBytes / (1024 * 1024));
  const out = await (args.spawner ?? spawnWithTimeout)(
    ["yt-dlp", "-S", "+size,+br", "-f", "b", "-o", filePath, "--quiet", "--max-filesize", `${capMiB}M`, url],
    args.timeoutMs ?? DOWNLOAD_TIMEOUT_MS,
  );
  if (out.exitCode !== 0) {
    throw new DownloadError(`yt-dlp failed (exit ${out.exitCode}) for ${url}: ${out.stderr.slice(0, 400)}`, classifyDownloadFailure(out.stderr));
  }
  if (!existsSync(filePath)) {
    // With --max-filesize yt-dlp skips an oversized file and still exits 0.
    throw new DownloadError(`yt-dlp exited 0 but ${filePath} is not present (most likely over the ${capMiB} MB cap)`, "too_large");
  }
  const bytes = statSync(filePath).size;
  if (bytes < MIN_BYTES || bytes > args.maxBytes) {
    try { unlinkSync(filePath); } catch { /* already gone */ }
    throw bytes < MIN_BYTES
      ? new DownloadError(`file too small (${bytes} bytes < ${MIN_BYTES})`)
      : new DownloadError(`file too large (${bytes} bytes > ${args.maxBytes})`, "too_large");
  }
  return { filePath, bytes };
}

/**
 * Run a command with a hard deadline. At the deadline the child is killed (SIGKILL) and the result is
 * a non-zero exit whose message matches the transient class, so the caller treats it as a retryable
 * failure, deletes any partial file, and moves on instead of waiting forever.
 */
export const spawnWithTimeout: Spawner = async (cmd, timeoutMs) => {
  const proc = Bun.spawn(cmd, { stdout: "ignore", stderr: "pipe" });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    proc.kill("SIGKILL");
  }, timeoutMs);
  try {
    const stderr = await new Response(proc.stderr).text();
    const exitCode = await proc.exited;
    return timedOut
      ? { exitCode: exitCode || 124, stderr: `download timed out after ${Math.round(timeoutMs / 1000)}s and was killed. ${stderr}`.slice(0, 600) }
      : { exitCode, stderr };
  } finally {
    clearTimeout(timer);
  }
};
