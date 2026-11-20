#!/usr/bin/env bun
/**
 * /weekly-exec-report media step: settle which videos the deck can show, and cut their frames.
 *
 * Run after the engine (it writes facts.videoBuckets) and before `weekly-exec-report.ts --render-only`.
 * The agent drives it with ONE Cruva connector tool, get_video_download_url, one video at a time:
 *
 *   bun skills/weekly-exec-report/engine/media.ts next  --dir <data dir>
 *       prints the videos still to check, with the exact tool arguments; "remaining=0" when done.
 *   bun skills/weekly-exec-report/engine/media.ts fetch --dir <data dir> --id <video_id> --url '<the tool's https link>'
 *       the tool returned a link: download the MP4, check it is a video, cut two frames, delete the MP4.
 *   bun skills/weekly-exec-report/engine/media.ts mark  --dir <data dir> --id <video_id> --status unavailable|error --note '<the tool's text>'
 *       the tool said "No download URL found" (unavailable), or failed twice some other way (error).
 *   bun skills/weekly-exec-report/engine/media.ts close --dir <data dir>
 *       the call limit is reached with videos still unchecked: settle with what is confirmed. Those
 *       slots stay empty (the deck shows fewer videos) instead of the report failing over frames.
 *
 * Writes <data dir>/media.json (the ledger) and <data dir>/frames/<id>-a.jpg, -b.jpg.
 * Never calls TikTok or Cruva itself; the only network call is downloading the link it is given.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { nextToCheck, NEED, resolveBuckets, type BucketKey, type MediaEntry, type MediaLedger } from "./lib/media/buckets.ts";
import { extractFrame, ffmpegPath, ffprobePath, frameTimes, probeDuration } from "./lib/media/frames.ts";
import type { Facts } from "./weekly-exec-report.ts";

const MAX_VIDEO_BYTES = 150_000_000;
const MIN_VIDEO_BYTES = 20_000;

export function readLedger(dir: string): MediaLedger {
  const p = join(dir, "media.json");
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as MediaLedger) : {};
}
function writeLedger(dir: string, ledger: MediaLedger): void {
  writeFileSync(join(dir, "media.json"), JSON.stringify(ledger, null, 1));
}
function readFacts(dir: string): Facts {
  const p = join(dir, "facts.json");
  if (!existsSync(p)) throw new Error(`no facts.json in ${dir}: run weekly-exec-report.ts first`);
  return JSON.parse(readFileSync(p, "utf8")) as Facts;
}

/** Download, validate and cut frames. Returns the ledger entry; never throws. Exported for tests. */
export async function fetchVideo(dir: string, id: string, url: string, fetcher: typeof fetch = fetch): Promise<MediaEntry> {
  const now = new Date().toISOString();
  if (!/^\d{8,}$/.test(id)) return { status: "error", frames: [], checkedAt: now, note: `bad video id ${id}` };
  if (!/^https:\/\//.test(url)) return { status: "error", frames: [], checkedAt: now, note: "the link is not https" };
  mkdirSync(join(dir, "videos"), { recursive: true });
  mkdirSync(join(dir, "frames"), { recursive: true });
  const mp4 = join(dir, "videos", `${id}.mp4`);
  try {
    let res: Response | null = null;
    for (let attempt = 0; attempt < 2 && !res?.ok; attempt++) {
      res = await fetcher(url, { signal: AbortSignal.timeout(90_000) }).catch(() => null);
    }
    if (!res?.ok) return { status: "error", frames: [], checkedAt: now, note: `download failed: HTTP ${res?.status ?? "no response"} (the link expires after an hour; ask the tool again)` };
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < MIN_VIDEO_BYTES || buf.length > MAX_VIDEO_BYTES) return { status: "error", frames: [], checkedAt: now, note: `download is ${buf.length} bytes, not a plausible video` };
    writeFileSync(mp4, buf);
  } catch (e) {
    return { status: "error", frames: [], checkedAt: now, note: `download failed: ${(e as Error).message}` };
  }
  // The tool gave a working link, so the video is available whatever happens to the frames.
  if (!ffmpegPath() || !ffprobePath()) {
    rmSync(mp4, { force: true });
    return { status: "available", frames: [], checkedAt: now, note: "ffmpeg/ffprobe not installed: no frames, the deck shows a linked card" };
  }
  const dur = probeDuration(mp4);
  if (dur == null) {
    rmSync(mp4, { force: true });
    return { status: "available", frames: [], checkedAt: now, note: "downloaded file did not probe as a video: no frames" };
  }
  const frames: string[] = [];
  for (const [i, t] of frameTimes(dur).entries()) {
    const rel = join("frames", `${id}-${i ? "b" : "a"}.jpg`);
    if (extractFrame(mp4, t, join(dir, rel))) frames.push(rel);
  }
  rmSync(mp4, { force: true });
  return { status: "available", frames, checkedAt: now, ...(frames.length < 2 ? { note: `ffmpeg cut ${frames.length} of 2 frames` } : {}) };
}

/** The tool's exact words for a private, deleted or region-blocked video (checked 2026-11-09). */
export const UNAVAILABLE_TEXT = /no download url found/i;

/** A ledger entry for a video the tool did not return. Only the tool's own words make it "unavailable"; null otherwise. */
export function markEntry(status: "unavailable" | "error", note?: string): MediaEntry | null {
  if (status === "unavailable" && !UNAVAILABLE_TEXT.test(note ?? "")) return null;
  return { status, frames: [], checkedAt: new Date().toISOString(), ...(note ? { note: note.slice(0, 300) } : {}) };
}

function summary(facts: Facts, ledger: MediaLedger): string {
  const vals = Object.values(ledger);
  const c = (s: MediaEntry["status"]) => vals.filter((v) => v.status === s).length;
  const r = resolveBuckets(facts.videoBuckets ?? {}, ledger);
  const per = (Object.keys(NEED) as BucketKey[]).filter((k) => facts.videoBuckets?.[k]?.length).map((k) => `${k} ${r.picks[k].length}/${NEED[k]}`).join(", ");
  return `checked ${vals.length}: ${c("available")} available, ${c("unavailable")} unavailable, ${c("error")} errors. Picks: ${per}.`;
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  const arg = (k: string) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : undefined);
  const dirArg = arg("dir");
  if (!cmd || !dirArg) {
    console.error("usage: media.ts next|fetch|mark|close --dir <data dir> [--id <video_id>] [--url '<link>'] [--status unavailable|error] [--note '<text>']");
    process.exit(2);
  }
  const dir = resolve(dirArg);
  const facts = readFacts(dir);
  const ledger = readLedger(dir);

  if (cmd === "next") {
    const todo = nextToCheck(facts.videoBuckets ?? {}, ledger);
    if (!facts.videoBuckets) console.log("facts.json has no videoBuckets (written before 2026-11-09, or video_media is off). Nothing to check.");
    for (const v of todo) console.log(`get_video_download_url shop_id=${facts.shop.cruvaShopId} video_id=${v.id} handle=${v.handle}   # ${v.buckets.join(", ")}`);
    console.log(summary(facts, ledger));
    if (!ffmpegPath() || !ffprobePath()) console.log("WARNING: ffmpeg/ffprobe not found: availability will be recorded but no frames cut.");
    console.log(`remaining=${todo.length}`);
  } else if (cmd === "fetch") {
    const id = arg("id"), url = arg("url");
    if (!id || !url) throw new Error("fetch needs --id and --url");
    const entry = await fetchVideo(dir, id, url);
    ledger[id] = entry;
    writeLedger(dir, ledger);
    console.log(`${id} ${entry.status}${entry.frames.length ? ` frames=${entry.frames.length}` : ""}${entry.note ? ` (${entry.note})` : ""}`);
    if (entry.status === "error") process.exitCode = 1;
  } else if (cmd === "mark") {
    const id = arg("id"), status = arg("status"), note = arg("note");
    if (!id || (status !== "unavailable" && status !== "error")) throw new Error("mark needs --id and --status unavailable|error");
    const entry = markEntry(status, note);
    if (!entry) {
      console.error(`refused: --status unavailable needs the tool's text ("No download URL found ...") in --note. Use --status error for other failures.`);
      process.exit(1);
    }
    ledger[id] = entry;
    writeLedger(dir, ledger);
    console.log(`${id} ${status}`);
  } else if (cmd === "close") {
    const left = nextToCheck(facts.videoBuckets ?? {}, ledger).length;
    writeFileSync(join(dir, "media-closed.json"), JSON.stringify({ closedAt: new Date().toISOString(), unchecked: left }, null, 1));
    console.log(`closed with ${left} video(s) unchecked: those slots stay empty. Now run weekly-exec-report.ts --render-only.`);
  } else {
    console.error(`unknown command ${cmd}`);
    process.exit(2);
  }
}
