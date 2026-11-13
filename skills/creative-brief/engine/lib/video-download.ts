/**
 * Download a TikTok video to a local mp4 file, capped at MAX_BYTES.
 *
 *  1. If Cruva returned a direct mp4 URL, fetch it with a desktop-Chrome
 *     User-Agent + a Range header asking for the first MAX_BYTES bytes.
 *     If the server ignores Range, we stream-cap on the read side.
 *  2. Otherwise, fall back to `yt-dlp <tiktokUrl>` via Bun.spawn with
 *     `--max-filesize`. yt-dlp must be on PATH (declared in README).
 *
 * Genericized from the AI-CMO Winning-DNA source of truth
 * (large-video allowlist starts empty; add per-shop videoId overrides as needed).
 */

import { existsSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { checkPage, fetchPlayAddr, PlayAddrError } from "./tiktok-page.ts";

export const MIN_BYTES = 100 * 1024;             // 100 KB
export const MAX_BYTES = 10 * 1024 * 1024;       // 10 MB
export const LARGE_MAX_BYTES = 30 * 1024 * 1024; // 30 MB (allowlist override)

/**
 * Per-video override list. Add Cruva videoIds here that you've reviewed and
 * decided are worth the extra Gemini cost to analyze at full resolution.
 */
export const LARGE_VIDEO_ALLOWLIST: ReadonlySet<string> = new Set([]);

function maxBytesFor(videoId: string): number {
  return LARGE_VIDEO_ALLOWLIST.has(videoId) ? LARGE_MAX_BYTES : MAX_BYTES;
}

const DESKTOP_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0 Safari/537.36";

export type Fetcher = typeof fetch;
export type Spawner = (cmd: string[]) => Promise<{ exitCode: number; stderr: string }>;

export interface DownloadArgs {
  videoId: string;
  mp4Url: string | null;
  tiktokUrl: string | null;
  destDir: string;
  fetcher?: Fetcher;
  spawner?: Spawner;
  /** Fetcher for the TikTok page check and its playAddr backup (tests pass a fake). Defaults to fetch. */
  pageFetcher?: Fetcher;
}

export interface DownloadResult {
  filePath: string;
  bytes: number;
  source: "mp4Url" | "yt-dlp" | "page" | "cache";
}

/** restricted: the TikTok page says the post is gone (deleted, private). too_large: over the cap. */
export type DownloadFailureKind = "restricted" | "too_large" | "unknown";

export class DownloadError extends Error {
  constructor(msg: string, readonly kind: DownloadFailureKind = "unknown") {
    super(`DownloadError: ${msg}`);
  }
}

export async function downloadVideo(args: DownloadArgs): Promise<DownloadResult> {
  ensureDir(args.destDir);
  const filePath = join(args.destDir, `${args.videoId}.mp4`);
  const maxBytes = maxBytesFor(args.videoId);

  if (existsSync(filePath)) {
    const bytes = statSync(filePath).size;
    if (bytes >= MIN_BYTES && bytes <= maxBytes) {
      return { filePath, bytes, source: "cache" };
    }
  }

  if (args.mp4Url) {
    const bytes = await streamToFile(
      args.mp4Url,
      filePath,
      args.fetcher ?? fetch,
      maxBytes,
    );
    assertSize(bytes, maxBytes);
    return { filePath, bytes, source: "mp4Url" };
  }

  if (!args.tiktokUrl) {
    throw new DownloadError(`no mp4Url or tiktokUrl for ${args.videoId}`);
  }

  // The TikTok page first (Sam at Cruva's method, 2026-11-12): yt-dlp reports a deleted post as "IP address is
  // blocked", so a post the page calls gone fails at once as restricted. A live page also gives playAddr, the
  // backup download when yt-dlp fails. See tiktok-page.ts.
  const pageUrl = args.tiktokUrl.replace(/^https?:\/\/(?:m\.)?tiktok\.com\//i, "https://www.tiktok.com/");
  const page = await checkPage(pageUrl, args.pageFetcher ?? fetch);
  if (page.status === "gone") throw new DownloadError(`TikTok page says the post is gone (${page.code} ${page.msg}) for ${args.tiktokUrl}`, "restricted");
  try {
    return await ytDlpDownload(args, filePath, maxBytes);
  } catch (e) {
    if (!(e instanceof DownloadError) || e.kind === "too_large") throw e;
    if (page.status !== "live" || !page.playAddr) throw e;
    let bytes: Uint8Array;
    try {
      bytes = await fetchPlayAddr({ playAddr: page.playAddr, cookie: page.cookie, maxBytes, fetcher: args.pageFetcher ?? fetch });
    } catch (e2) {
      if (e2 instanceof PlayAddrError && e2.kind === "too_large") throw new DownloadError(e2.message, "too_large");
      throw e; // both ways failed: yt-dlp's error stands
    }
    await Bun.write(filePath, bytes);
    assertSize(bytes.length, maxBytes);
    return { filePath, bytes: bytes.length, source: "page" };
  }
}

async function ytDlpDownload(args: DownloadArgs, filePath: string, maxBytes: number): Promise<DownloadResult> {
  const spawn = args.spawner ?? ytDlpSpawner;
  const out = await spawn([
    "yt-dlp",
    "-o",
    filePath,
    "--quiet",
    "--max-filesize",
    `${Math.floor(maxBytes / (1024 * 1024))}M`,
    args.tiktokUrl!,
  ]);
  if (out.exitCode !== 0) {
    throw new DownloadError(
      `yt-dlp failed (exit ${out.exitCode}) for ${args.tiktokUrl}: ${out.stderr.slice(0, 400)}`,
    );
  }
  if (!existsSync(filePath)) {
    throw new DownloadError(`yt-dlp exited 0 but ${filePath} not present`);
  }
  const bytes = statSync(filePath).size;
  assertSize(bytes, maxBytes);
  return { filePath, bytes, source: "yt-dlp" };
}

async function streamToFile(
  url: string,
  filePath: string,
  fetcher: Fetcher,
  maxBytes: number,
): Promise<number> {
  const res = await fetcher(url, {
    headers: {
      "User-Agent": DESKTOP_UA,
      "Range": `bytes=0-${maxBytes - 1}`,
    },
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok && res.status !== 206) {
    throw new DownloadError(`HTTP ${res.status} fetching ${url}`);
  }
  const body = res.body;
  if (!body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    const capped =
      buf.byteLength > maxBytes ? buf.subarray(0, maxBytes) : buf;
    await Bun.write(filePath, capped);
    return capped.byteLength;
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (!value) continue;
    if (total + value.byteLength > maxBytes) {
      const remaining = maxBytes - total;
      if (remaining > 0) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
      }
      try { await reader.cancel(); } catch { /* ignore */ }
      break;
    }
    chunks.push(value);
    total += value.byteLength;
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  await Bun.write(filePath, merged);
  return total;
}

function assertSize(bytes: number, maxBytes: number): void {
  if (bytes < MIN_BYTES) {
    throw new DownloadError(`file too small (${bytes} bytes < ${MIN_BYTES})`);
  }
  if (bytes > maxBytes) {
    throw new DownloadError(`file too large (${bytes} bytes > ${maxBytes})`, "too_large");
  }
}

function ensureDir(path: string): void {
  if (!existsSync(path)) mkdirSync(path, { recursive: true });
}

const ytDlpSpawner: Spawner = async (cmd) => {
  const proc = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" });
  const stderr = await new Response(proc.stderr).text();
  const exitCode = await proc.exited;
  return { exitCode, stderr };
};
