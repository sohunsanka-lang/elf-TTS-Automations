/**
 * Per-theme × ISO-week rollup, and in brief mode a per-angle × ISO-week rollup with the
 * strong/partial split (CSC's angle-tracker), plus the human-readable summary. Computed in code
 * from the two tables.
 */

import type { AnalysisRow, Source, VideoRow } from "./types.ts";

export type JoinedVideo = VideoRow & { status?: string; analysis?: AnalysisRow };

export function join(videos: (VideoRow & { status?: string })[], analyses: AnalysisRow[]): JoinedVideo[] {
  const byId = new Map(analyses.map((a) => [a.video_id, a]));
  return videos.map((v) => ({ ...v, analysis: byId.get(v.video_id) }));
}

/** ISO 8601 week label for a YYYY-MM-DD date, e.g. 2026-10-05 → "2026-W41". */
export function isoWeek(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3); // Thursday of this week
  const year = d.getUTCFullYear();
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const week = 1 + Math.round(((d.getTime() - jan4.getTime()) / 86_400_000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

export interface RollupRow {
  theme: string;
  week: string;
  videos: number;
  /** Sum over the videos that have a value; null when none in the group has one. A video Cruva returned no views for adds nothing and is not counted as zero. */
  views: number | null;
  /** How many of `videos` carry a views figure. */
  views_videos: number;
  /** Sum over the videos that have a value; null when none in the group has one. */
  gmv: number | null;
  /** How many of `videos` carry a GMV figure; the per-video average divides by this, not by `videos`. */
  gmv_videos: number;
  /** null when no video in the group has a GMV figure. */
  gmv_per_video: number | null;
}

const themed = (j: JoinedVideo): boolean => !!j.analysis?.theme;

export function buildRollup(joined: JoinedVideo[]): RollupRow[] {
  const m = new Map<string, RollupRow>();
  for (const j of joined.filter(themed)) {
    const theme = j.analysis!.theme!;
    const week = isoWeek(j.posted_on);
    const k = `${theme}|${week}`;
    const r = m.get(k) ?? { theme, week, videos: 0, views: null, views_videos: 0, gmv: null, gmv_videos: 0, gmv_per_video: null };
    r.videos++;
    if (j.views != null) {
      r.views = (r.views ?? 0) + Number(j.views);
      r.views_videos++;
    }
    if (j.gmv != null) {
      r.gmv = (r.gmv ?? 0) + Number(j.gmv);
      r.gmv_videos++;
    }
    m.set(k, r);
  }
  for (const r of m.values()) r.gmv_per_video = r.gmv != null && r.gmv_videos ? r.gmv / r.gmv_videos : null;
  return [...m.values()].sort((a, b) => a.theme.localeCompare(b.theme) || a.week.localeCompare(b.week));
}

const q = (s: unknown): string => {
  const t = s == null ? "" : String(s);
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

/**
 * A free-text cell (creator-written hooks, captions, overviews). A spreadsheet runs a cell that
 * starts with = + - @ (or a tab or carriage return) as a formula, so a hook like `=1+1` would
 * execute when an analyst opens the file. A leading apostrophe makes it plain text. Numbers do not
 * go through here: a negative number must stay a number.
 */
export const qText = (s: unknown): string => {
  const t = s == null ? "" : String(s);
  return q(/^[=+\-@\t\r]/.test(t) ? `'${t}` : t);
};

export function videosCsv(joined: JoinedVideo[]): string {
  const head = ["posted_on", "creator", "link", "theme", "hook", "content_angle", "content_type", "tone", "language", "source", "brief_angle", "brief_match", "confidence", "views", "gmv", "units"];
  const rows = joined.filter((j) => j.analysis).map((j) => {
    const a = j.analysis!;
    return [
      qText(j.posted_on), qText(j.handle), qText(j.url), qText(a.theme), qText(a.hook), qText(a.content_angle), qText(a.content_type), qText(a.tone), qText(a.language), qText(a.source),
      qText(a.brief_angle), qText(a.brief_match), q(a.confidence),
      q(j.views), q(j.gmv), q(j.units),
    ].join(",");
  });
  return [head.join(","), ...rows].join("\n") + "\n";
}

export interface AngleRollupRow {
  /** "<brief month>/<angle key>": angle keys are per brief, so the month is part of the key. */
  angle: string;
  week: string;
  videos: number;
  strong: number;
  partial: number;
  views: number | null;
  gmv: number | null;
  gmv_videos: number;
  gmv_per_video: number | null;
}

/** Videos that follow a brief angle (strong or partial), grouped by angle and posting week. */
export function buildAngleRollup(joined: JoinedVideo[]): AngleRollupRow[] {
  const m = new Map<string, AngleRollupRow>();
  for (const j of joined) {
    const a = j.analysis;
    if (!a?.brief_month || !a.brief_angle || a.brief_angle === "none") continue;
    const angle = `${a.brief_month}/${a.brief_angle}`;
    const week = isoWeek(j.posted_on);
    const k = `${angle}|${week}`;
    const r = m.get(k) ?? { angle, week, videos: 0, strong: 0, partial: 0, views: null, gmv: null, gmv_videos: 0, gmv_per_video: null };
    r.videos++;
    if (a.brief_match === "strong") r.strong++;
    else if (a.brief_match === "partial") r.partial++;
    if (j.views != null) r.views = (r.views ?? 0) + Number(j.views);
    if (j.gmv != null) {
      r.gmv = (r.gmv ?? 0) + Number(j.gmv);
      r.gmv_videos++;
    }
    m.set(k, r);
  }
  for (const r of m.values()) r.gmv_per_video = r.gmv != null && r.gmv_videos ? r.gmv / r.gmv_videos : null;
  return [...m.values()].sort((a, b) => a.angle.localeCompare(b.angle) || a.week.localeCompare(b.week));
}

export function angleRollupCsv(rows: AngleRollupRow[]): string {
  const head = ["angle", "week", "videos", "strong", "partial", "views", "gmv", "gmv_per_video"];
  return [head.join(","), ...rows.map((r) => [q(r.angle), r.week, r.videos, r.strong, r.partial, r.views ?? "", r.gmv == null ? "" : r.gmv.toFixed(2), r.gmv_per_video == null ? "" : r.gmv_per_video.toFixed(2)].join(","))].join("\n") + "\n";
}

export function rollupCsv(rows: RollupRow[]): string {
  const head = ["theme", "week", "videos", "views", "gmv", "gmv_per_video"];
  return [head.join(","), ...rows.map((r) => [r.theme, r.week, r.videos, r.views ?? "", r.gmv == null ? "" : r.gmv.toFixed(2), r.gmv_per_video == null ? "" : r.gmv_per_video.toFixed(2)].join(","))].join("\n") + "\n";
}

export interface SummaryInput {
  date: string;
  joined: JoinedVideo[];
  rollup: RollupRow[];
  /** Brief mode: empty when no month has a brief. */
  angles?: AngleRollupRow[];
  weekCostUsd: number;
  runCostUsd: number;
  counts: { scanned: number; selected: number; done: number; restricted: number; failed: number; pending: number };
  note?: string;
}

const n = (x: number) => Math.round(x).toLocaleString("en-US");
const NA = "n/a (not returned)";

export function summaryMd(s: SummaryInput): string {
  const analysed = s.joined.filter((j) => j.analysis);
  const split: Record<Source, number> = { cruva: 0, gemini: 0, caption: 0 };
  for (const j of analysed) split[j.analysis!.source]++;
  const lines: string[] = [`# Angle analyzer, ${s.date}`, ""];
  if (s.note) lines.push(s.note, "");
  lines.push(
    `${n(analysed.length)} of ${n(s.joined.length)} tracked videos analysed.`,
    `Source of analysis: Cruva ${n(split.cruva)}, Gemini ${n(split.gemini)}, caption only ${n(split.caption)}.`,
    `This run: ${n(s.counts.selected)} selected, ${n(s.counts.done)} done, ${n(s.counts.restricted)} restricted, ${n(s.counts.failed)} failed, ${n(s.counts.pending)} still pending. Cost $${s.runCostUsd.toFixed(3)} (week to date $${s.weekCostUsd.toFixed(2)}).`,
    "",
    "## By theme and week",
    "",
    "| Theme | Week | Videos | Views | GMV | GMV per video |",
    "|---|---|---:|---:|---:|---:|",
    ...s.rollup.map((r) => `| ${r.theme} | ${r.week} | ${r.videos} | ${r.views == null ? NA : n(r.views)} | ${r.gmv == null ? NA : `$${n(r.gmv)}`} | ${r.gmv_per_video == null ? NA : `$${r.gmv_per_video.toFixed(2)}`} |`),
    "",
  );
  if (s.angles?.length) {
    lines.push(
      "## By brief angle and week",
      "",
      "| Angle | Week | Videos | Strong | Partial | Views | GMV | GMV per video |",
      "|---|---|---:|---:|---:|---:|---:|---:|",
      ...s.angles.map((r) => `| ${r.angle} | ${r.week} | ${r.videos} | ${r.strong} | ${r.partial} | ${r.views == null ? NA : n(r.views)} | ${r.gmv == null ? NA : `${n(r.gmv)}`} | ${r.gmv_per_video == null ? NA : `${r.gmv_per_video.toFixed(2)}`} |`),
      "",
    );
  }
  for (const theme of [...new Set(s.rollup.map((r) => r.theme))]) {
    const top = s.joined.filter((j) => j.analysis?.theme === theme).sort((a, b) => (b.views ?? 0) - (a.views ?? 0)).slice(0, 5);
    lines.push(`## Top ${theme} videos by views`, "");
    for (const j of top) lines.push(`- @${j.handle}, ${j.views == null ? "views n/a" : `${n(j.views)} views`}, ${j.gmv == null ? "GMV n/a" : `$${n(Number(j.gmv))}`}: "${j.analysis!.hook ?? ""}" ${j.url}`);
    lines.push("");
  }
  return lines.join("\n");
}
