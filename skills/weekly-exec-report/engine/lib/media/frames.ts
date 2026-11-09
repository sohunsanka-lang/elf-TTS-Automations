/**
 * Frames from a downloaded MP4, with the system ffmpeg.
 *
 * Playwright's bundled ffmpeg cannot decode h264 (checked 2026-11-09: "Invalid data found when
 * processing input"), so this looks for a real ffmpeg + ffprobe: $FFMPEG / $FFPROBE, then PATH, then
 * $HOME/bin (where the routine's static-build fallback installs them).
 */
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";

function which(name: string, envVar: string): string | null {
  const fromEnv = process.env[envVar];
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const onPath = Bun.which(name);
  if (onPath) return onPath;
  const home = join(process.env.HOME ?? "", "bin", name);
  return existsSync(home) ? home : null;
}

export const ffmpegPath = () => which("ffmpeg", "FFMPEG");
export const ffprobePath = () => which("ffprobe", "FFPROBE");

/** Duration in seconds, or null when the file is not a readable video. */
export function probeDuration(file: string, ffprobe = ffprobePath()): number | null {
  if (!ffprobe) return null;
  const r = Bun.spawnSync([ffprobe, "-v", "error", "-select_streams", "v:0", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file], { stdout: "pipe", stderr: "pipe" });
  const d = Number(r.stdout.toString().trim());
  return r.exitCode === 0 && Number.isFinite(d) && d > 0 ? d : null;
}

const MAX_FRAME_BYTES = 400_000;

/** One JPEG frame at `atSec`, 540px wide. Returns false when ffmpeg fails or the frame is implausible. */
export function extractFrame(file: string, atSec: number, out: string, ffmpeg = ffmpegPath()): boolean {
  if (!ffmpeg) return false;
  const r = Bun.spawnSync([ffmpeg, "-v", "error", "-y", "-ss", atSec.toFixed(2), "-i", file, "-frames:v", "1", "-vf", "scale=540:-2", "-q:v", "4", out], { stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0 || !existsSync(out)) return false;
  const size = statSync(out).size;
  return size > 2_000 && size <= MAX_FRAME_BYTES;
}

/** The opening frame (0.5s, or the midpoint of a very short clip) and the mid-video frame. */
export function frameTimes(duration: number): [number, number] {
  return [Math.min(0.5, duration / 4), duration / 2];
}
