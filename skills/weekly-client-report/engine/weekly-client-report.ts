#!/usr/bin/env bun
/**
 * weekly-client-report.ts — the Monday week-in-review for one TikTok Shop client.
 *
 * Pulls the last 7 days and the prior 7 from the shop analytics REST API
 * (/shop/stats both windows, /affiliate/samples/funnel both windows,
 * /timeseries/videos once), derives the scorecard, runs the six next-move rules
 * (max 3), and writes three files: the HTML report (Skin B), its markdown twin,
 * and a Slack-ready summary (<= 5 lines). It never posts anything; staging the
 * Slack DRAFT is the session's job (SKILL.md Step 6).
 *
 * Failure rule: the FIRST failing call stops the run. Nothing is written, no
 * number is zero-filled or estimated.
 *
 * Posture: READ-ONLY. No DMs, no sample decisions, no automation toggles.
 *
 * Usage (from the repo root; Bun auto-loads the root .env):
 *   bun skills/weekly-client-report/engine/weekly-client-report.ts \
 *     --config clients/<slug>/configs/weekly-client-report.json --date 2026-09-28
 *
 * Flags:
 *   --config <path>        client config (brand, cruva_shop_id, window_days, top_videos, slack_channel, notes)
 *   --date YYYY-MM-DD      run date (default: today in America/Los_Angeles). Window = the
 *                          window_days ending the day before; prior = the window_days before that.
 *   --out-dir <dir>        where the three files go (default clients/<slug>/reports, slug from --config)
 *   --out <file.html>      explicit HTML path; writes ONLY that file (the golden gate uses this)
 *   --fixture <json>       render from a captured RawPulls file; no key, no network
 *   --dump-fixture <json>  capture this run's RawPulls
 *   --no-html              skip the HTML (the scheduled-run shape: md + slack only)
 *   --api-key-env <VAR>    env var holding the key (default CRUVA_API_KEY)
 */

import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { fetchSampleFunnel, fetchShopStats, fetchTopVideos, loadApiKey, throttle, type ClientConfig } from "./lib/cruva-weekly.ts";
import { derive, type Calibration, type RawPulls } from "./lib/derive.ts";
import { renderMarkdown, renderSlack, type MethodNotes } from "./lib/markdown.ts";
import { renderHtml } from "./lib/render.ts";
import { copyLint, nextMoves, titleLint } from "./lib/rules.ts";
import { weeklyWindows, type WeeklyWindows } from "./lib/windows.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULTS = join(HERE, "config.example.json");

interface ClientConfigFile {
  brand: string;
  cruva_shop_id: string | null;
  window_days?: number;
  top_videos?: number;
  slack_channel?: string | null;
  notes?: string[] | string;
  calibration?: Partial<Omit<Calibration, "stat_keys">>;
}

function arg(name: string): string | undefined {
  const i = Bun.argv.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const v = Bun.argv[i + 1];
  if (v === undefined || v.startsWith("--")) throw new Error(`--${name} needs a value`);
  return v;
}
const flag = (name: string): boolean => Bun.argv.includes(`--${name}`);

function todayLA(): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}

async function gather(cfg: ClientConfig, brand: string, W: WeeklyWindows, cal: Calibration): Promise<RawPulls> {
  // Sequential, throttled, and fail-fast: any throw here ends the run.
  console.error(`  window ${W.current.from} to ${W.current.to} (prior ${W.prior.from} to ${W.prior.to})`);
  const statsCur = await fetchShopStats(cfg, W.current, cal.stat_keys);
  await throttle();
  const statsPri = await fetchShopStats(cfg, W.prior, cal.stat_keys);
  await throttle();
  const funnelCur = await fetchSampleFunnel(cfg, W.current);
  await throttle();
  const funnelPri = await fetchSampleFunnel(cfg, W.prior);
  await throttle();
  const videos = await fetchTopVideos(cfg, W.current, cal.video_page_size);
  return { brand, windows: W, stats: { current: statsCur, prior: statsPri }, funnel: { current: funnelCur, prior: funnelPri }, videos };
}

export async function main(): Promise<void> {
  const configPath = arg("config");
  if (!configPath) throw new Error("--config <clients/<slug>/configs/weekly-client-report.json> is required");
  if (!existsSync(configPath)) throw new Error(`No client config at ${configPath}`);
  const client = JSON.parse(await readFile(configPath, "utf8")) as ClientConfigFile;
  const defaults = JSON.parse(await readFile(DEFAULTS, "utf8")) as Calibration;
  const cal: Calibration = { ...defaults, ...(client.calibration ?? {}), stat_keys: defaults.stat_keys };
  const runDate = arg("date") ?? todayLA();
  const W = weeklyWindows(runDate, client.window_days ?? 7);
  const topN = client.top_videos ?? 5;
  const notes = Array.isArray(client.notes) ? client.notes : client.notes ? [client.notes] : [];

  const fixturePath = arg("fixture");
  let raw: RawPulls;
  if (fixturePath) {
    raw = JSON.parse(await readFile(fixturePath, "utf8")) as RawPulls;
    if (raw.windows.runDate !== W.runDate) {
      throw new Error(`fixture ${fixturePath} was captured for run date ${raw.windows.runDate}; pass --date ${raw.windows.runDate}`);
    }
    raw = { ...raw, brand: client.brand };
  } else {
    if (!client.cruva_shop_id || client.cruva_shop_id.startsWith("<")) throw new Error(`${configPath} has no real cruva_shop_id`);
    const cfg: ClientConfig = { apiKey: loadApiKey(arg("api-key-env") ?? "CRUVA_API_KEY"), shopId: client.cruva_shop_id };
    raw = await gather(cfg, client.brand, W, cal);
  }

  const dumpPath = arg("dump-fixture");
  if (dumpPath) {
    await mkdir(dirname(resolve(dumpPath)), { recursive: true });
    await Bun.write(dumpPath, JSON.stringify(raw, null, 2) + "\n");
    console.error(`  captured fixture → ${dumpPath}`);
  }

  const m = derive(raw, cal, topN);
  const moves = nextMoves(m, cal);
  const o: MethodNotes = { notes, minWindowVideos: cal.min_window_videos };

  const outHtml = arg("out");
  const slug = /clients\/([^/]+)\//.exec(resolve(configPath))?.[1];
  const outDir = arg("out-dir") ?? (slug ? join("clients", slug, "reports") : null);
  if (!outHtml && !outDir) throw new Error("cannot infer the client slug from --config; pass --out-dir");
  const base = outDir ? join(outDir, `weekly-client-report-${W.runDate}`) : "";
  const mdPath = `${base}.md`;

  const html = flag("no-html") && !outHtml ? null : renderHtml(m, moves, o);
  const md = outHtml ? null : renderMarkdown(m, moves, o);
  const slack = outHtml ? null : renderSlack(m, moves, relative(process.cwd(), resolve(mdPath)));

  // The house copy rules are a build failure. This reaches a client; a render that
  // breaks them must not reach the disk.
  const lint = [...titleLint(moves)];
  if (html) lint.push(...copyLint(html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ")).map((x) => `html: ${x}`));
  if (md) lint.push(...copyLint(md).map((x) => `md: ${x}`));
  if (slack) {
    lint.push(...copyLint(slack).map((x) => `slack: ${x}`));
    const n = slack.trimEnd().split("\n").length;
    if (n > 5) lint.push(`slack: ${n} lines (max 5)`);
    if (slack.includes("|")) lint.push("slack: contains a | character");
  }
  if (lint.length) throw new Error("report violates the house copy rules, nothing written:\n" + lint.map((l) => `  - ${l}`).join("\n"));

  if (outHtml) {
    await mkdir(dirname(resolve(outHtml)), { recursive: true });
    await Bun.write(outHtml, html!);
    console.log(`  wrote ${outHtml}`);
    return;
  }
  await mkdir(outDir!, { recursive: true });
  await Bun.write(mdPath, md!);
  await Bun.write(`${base}.slack.md`, slack!);
  if (html) await Bun.write(`${base}.html`, html);
  console.log(`✓ Weekly report · ${m.brand} · ${W.current.from} to ${W.current.to}`);
  console.log(`  moves: ${moves.map((x) => x.id).join(", ") || "none"}`);
  console.log(`  wrote ${mdPath}${html ? `, ${base}.html` : ""}, ${base}.slack.md`);
  if (client.slack_channel) console.log(`  slack_channel ${client.slack_channel}: stage ${base}.slack.md with slack_send_message_draft (never a live post)`);
}

if (import.meta.main) {
  try {
    await main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
