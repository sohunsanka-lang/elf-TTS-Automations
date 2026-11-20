#!/usr/bin/env bun
/**
 * /weekly-exec-report video analysis: Cruva's qualitative read (hook, overview, selling points, tone,
 * integration) for each video on a card slide, pulled through the Cruva MCP so the deck shows it verbatim.
 *
 *   bun skills/weekly-exec-report/engine/video-analysis.ts calls --dir <data dir>
 *     prints one search_videos call per creator / product on a card slide, with its exact arguments and
 *     the file to save the CSV link to (analysis-<video_id>.csv)
 *   bun skills/weekly-exec-report/engine/video-analysis.ts merge --dir <data dir>
 *     reads those CSVs and writes video-analysis.json: one row per card video, analysis fields only.
 *     A video Cruva has not analysed yet is listed as missing; its card says so. Never written by hand.
 *
 * Run after the media step and the --render-only pass (facts.json then holds the final picks).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseCsv } from "./lib/cruva/csv.ts";
import type { Facts, VideoRef } from "./weekly-exec-report.ts";

export const ANALYSIS_COLUMNS = ["video_id", "handle", "post_time", "analysis_time", "content_overview", "hooks", "top_selling_points", "tone", "product_integration_type", "face_visible"];

const shiftDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The videos on the card slides (top creators, top products), in slide order, one per video id. */
export function cardVideos(f: Facts): VideoRef[] {
  const out = new Map<string, VideoRef>();
  for (const c of f.creatorCards ?? []) if (c.best) out.set(c.best.id, c.best);
  // product cards only exist when the deck has no product board (the board shows photos, not videos)
  if (!(f as any).productBoard?.length) for (const p of f.productsW ?? []) if (p.best) out.set(p.best.id, p.best);
  return [...out.values()];
}

/** One MCP call per video: search_videos by handle over its post day, CSV with the analysis columns only. */
export function analysisCalls(f: Facts, shopId: string): string[] {
  return cardVideos(f).map((v) => {
    // a day either side of the post day: Cruva dates posts in UTC, the engine in the shop timezone
    const from = v.posted ? shiftDay(v.posted, -1) : f.W.from;
    const to = v.posted ? shiftDay(v.posted, 2) : shiftDay(f.W.to, 1);
    return `search_videos shop_id=${shopId} handle=${v.handle} date_from=${from} date_to=${to} as_csv=true page_size=100 columns=${JSON.stringify(ANALYSIS_COLUMNS)}  -> analysis-${v.id}.csv  # ${v.handle} ${v.id}`;
  });
}

/** The rows for the card videos out of the downloaded CSVs. Missing = no CSV, no row for the id, or not analysed. */
export function mergeAnalysis(f: Facts, readCsv: (id: string) => string | null): { rows: Record<string, string>[]; missing: string[] } {
  const rows: Record<string, string>[] = [], missing: string[] = [];
  for (const v of cardVideos(f)) {
    const text = readCsv(v.id);
    const row = text ? parseCsv(text).find((r) => String(r.video_id) === v.id) : undefined;
    if (row && row.analysis_time) rows.push(Object.fromEntries(ANALYSIS_COLUMNS.map((k) => [k, row[k] ?? ""])));
    else missing.push(`${v.handle} ${v.id}: ${!text ? "no CSV saved" : !row ? "not in the CSV" : "not analysed by Cruva yet"}`);
  }
  return { rows, missing };
}

if (import.meta.main) {
  const [cmd, ...argv] = process.argv.slice(2);
  const arg = (k: string) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : undefined);
  const dir = arg("dir");
  if (!dir || !["calls", "merge"].includes(cmd ?? "")) {
    console.error("usage: video-analysis.ts calls|merge --dir <data dir>");
    process.exit(1);
  }
  const D = resolve(dir);
  const f = JSON.parse(readFileSync(resolve(D, "facts.json"), "utf8")) as Facts & { shopId?: string };
  if (cmd === "calls") {
    const shop = arg("shop") ?? (f as any).shopId ?? (f as any).shop_id ?? "<shop_id from the config>";
    for (const line of analysisCalls(f, shop)) console.log(line);
  } else {
    const { rows, missing } = mergeAnalysis(f, (id) => (existsSync(resolve(D, `analysis-${id}.csv`)) ? readFileSync(resolve(D, `analysis-${id}.csv`), "utf8") : null));
    writeFileSync(resolve(D, "video-analysis.json"), JSON.stringify(rows, null, 1));
    console.log(`video analysis: ${rows.length} of ${rows.length + missing.length} card videos${missing.length ? `; missing: ${missing.join("; ")}` : ""}`);
  }
}
