#!/usr/bin/env bun
/**
 * dark-horse-outreach.ts: scout competitor products for fast-ramping creators,
 * write the poach list, then draft 2-3 DMs per creator tier.
 *
 * DRAFT ONLY. Nothing is sent. No writes of any kind to the shop platform: the
 * only calls are POST /intelligence/products/search and
 * POST /intelligence/products/creators/list (reads), plus the optional
 * Anthropic call for the drafts.
 *
 * Run from the repo root (Bun loads the root .env):
 *   bun skills/dark-horse-outreach/engine/dark-horse-outreach.ts \
 *     --config clients/alpine-usa/configs/dark-horse-outreach.json
 *
 * Flags:
 *   --config <json>             client config (default configs/dark-horse-outreach.json)
 *   --out-dir <dir>             default clients/<slug>/deliverables/dark-horse-outreach-<window-end>
 *   --out <html>                explicit poach-list HTML path (CSV lands beside it; used by the golden gate)
 *   --window-end YYYY-MM-DD     anchor Saturday for week 2 (default: last complete Saturday)
 *   --fixture <json>            render from a captured RawPulls file; no key, no network
 *   --dump-fixture <json>       capture this run's RawPulls (the golden input)
 *   --no-drafts                 skip the DM step (no Anthropic call, no merge-request.md)
 *   --api-key-env <VAR>         shop-data key env var (default CRUVA_API_KEY)
 *   --anthropic-key-env <VAR>   Anthropic key env var (default ANTHROPIC_API_KEY); unset = keyless
 *
 * Deterministic: every date in the output comes from the windows, never the clock.
 */

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";

import {
  computeDarkHorses,
  prospects,
  pullRaw,
  resolveCredentials,
  buildCsv,
  type RawPulls,
  type ScoutCompetitor,
} from "./lib/dark-horses.ts";
import type { Region } from "./lib/fetchers.ts";
import { twoWeeks, type ScoutWindows, type DateRange } from "./lib/windows.ts";
import { groupByTier, TIER_ORDER } from "./lib/tiers.ts";
import { renderPoachList } from "./lib/render.ts";
import { genDmDrafts, lintDrafts, writeMergeRequest, type Offer } from "./lib/dm-drafts.ts";
import { fmtMoney } from "./lib/metrics.ts";

function arg(name: string): string | undefined {
  const i = Bun.argv.indexOf(`--${name}`);
  return i >= 0 ? Bun.argv[i + 1] : undefined;
}
const flag = (name: string): boolean => Bun.argv.includes(`--${name}`);

/** On-disk client config (snake_case). */
export interface ClientConfigFile {
  brand: string;
  cruva_shop_id: string | null;
  region?: Region;
  search_term: string;
  competitors: ScoutCompetitor[];
  thresholds?: { min_growth?: number; min_week1_gmv?: number; min_week2_gmv?: number; max_week2_gmv?: number };
  /** null = auto (last two complete Sun-Sat weeks). Or pin both weeks. */
  windows?: { week1: DateRange; week2: DateRange } | null;
  offer: Offer;
}

export function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "client";
}

const isFill = (v: unknown): boolean => typeof v === "string" && v.includes("[FILL");

function validate(c: ClientConfigFile, path: string, needShop: boolean): void {
  if (!c.brand) throw new Error(`${path}: needs "brand"`);
  if (!c.search_term || isFill(c.search_term)) throw new Error(`${path}: fill "search_term" (the category keyword)`);
  if (!Array.isArray(c.competitors) || c.competitors.length === 0 || c.competitors.some((x) => !x.brand || isFill(x.brand))) {
    throw new Error(`${path}: fill "competitors" ([{ "brand", "needles" }])`);
  }
  if (!c.offer || Object.values(c.offer).some(isFill)) throw new Error(`${path}: fill every "offer" field`);
  if (needShop && (!c.cruva_shop_id || c.cruva_shop_id.startsWith("<"))) throw new Error(`${path}: has no real cruva_shop_id`);
}

function resolveWindows(c: ClientConfigFile): ScoutWindows {
  if (c.windows?.week1 && c.windows?.week2) {
    return { lastSat: c.windows.week2.to, week1: c.windows.week1, week2: c.windows.week2 };
  }
  return twoWeeks(new Date(), arg("window-end"));
}

async function main(): Promise<void> {
  const configPath = arg("config") ?? "configs/dark-horse-outreach.json";
  if (!existsSync(configPath)) throw new Error(`No config at ${configPath}`);
  const client = JSON.parse(await readFile(configPath, "utf8")) as ClientConfigFile;
  const fixturePath = arg("fixture");
  validate(client, configPath, !fixturePath);

  // ---- data: live pull or frozen fixture ----------------------------------
  let raw: RawPulls;
  if (fixturePath) {
    raw = JSON.parse(await readFile(fixturePath, "utf8")) as RawPulls;
    const we = arg("window-end");
    if (we && raw.windows.lastSat !== we) {
      throw new Error(`--window-end ${we} does not match the fixture's window end ${raw.windows.lastSat}`);
    }
  } else {
    const windows = resolveWindows(client);
    const apiKeyEnv = arg("api-key-env") ?? "CRUVA_API_KEY";
    const apiKey = process.env[apiKeyEnv];
    if (!apiKey) throw new Error(`${apiKeyEnv} not set (repo-root .env, or --api-key-env <VAR>)`);
    const creds = await resolveCredentials(apiKey, client.cruva_shop_id ?? undefined);
    console.error(`Scouting "${client.search_term}" for ${client.brand}: week 1 ${windows.week1.from}..${windows.week1.to}, week 2 ${windows.week2.from}..${windows.week2.to}`);
    raw = await pullRaw(creds, {
      brand: client.brand,
      region: client.region ?? "us",
      searchTerm: client.search_term,
      competitors: client.competitors,
      windows,
    });
  }
  const dumpPath = arg("dump-fixture");
  if (dumpPath) {
    await mkdir(dirname(dumpPath), { recursive: true });
    await writeFile(dumpPath, JSON.stringify(raw, null, 2) + "\n");
    console.error(`  captured fixture -> ${dumpPath}`);
  }

  // ---- compute -------------------------------------------------------------
  const t = client.thresholds;
  const result = computeDarkHorses(raw, client.competitors, t && {
    minGrowth: t.min_growth,
    minWeek1Gmv: t.min_week1_gmv,
    minWeek2Gmv: t.min_week2_gmv,
    maxWeek2Gmv: t.max_week2_gmv,
  });
  for (const b of result.unmatched) console.error(`  ! no "${raw.search_term}" product matched ${b}: skipped`);
  for (const { pick, stats } of result.perBrand) {
    console.error(
      `  ${pick.brand}: ${pick.product_name.slice(0, 60)} [${pick.product_id}] ${fmtMoney(pick.gmv)} | ` +
        `wk1 ${stats.week1} · wk2 ${stats.week2} · both ${stats.both} · below wk1 floor ${stats.belowFloor} · ` +
        `grew ${stats.grew} · over ceiling ${stats.excludedBig} · kept ${stats.kept}`,
    );
  }
  const uniq = prospects(result.all);
  const tiers = groupByTier(uniq);
  console.error(
    `  products ${result.picks.length} · creators scanned ${result.creatorsScanned} · dark horses ${uniq.length} ` +
      `(${TIER_ORDER.map((x) => `${x} ${tiers[x].length}`).join(", ")})`,
  );

  // ---- write poach list ----------------------------------------------------
  const outArg = arg("out");
  const outDir = outArg
    ? dirname(outArg)
    : arg("out-dir") ?? join("clients", slugify(client.brand), "deliverables", `dark-horse-outreach-${raw.windows.lastSat}`);
  const htmlPath = outArg ?? join(outDir, "poach-list.html");
  const csvPath = outArg ? join(outDir, `${basename(outArg, extname(outArg))}.csv`) : join(outDir, "poach-list.csv");
  await mkdir(outDir, { recursive: true });
  await writeFile(htmlPath, renderPoachList({ brand: client.brand, searchTerm: raw.search_term, windows: raw.windows, result }));
  await writeFile(csvPath, buildCsv(result.all));
  console.error(`  wrote ${htmlPath}`);
  console.error(`  wrote ${csvPath}`);

  // ---- DM drafts -----------------------------------------------------------
  if (flag("no-drafts")) return;
  if (uniq.length === 0) {
    console.error("  0 dark horses: no DM drafts to write.");
    return;
  }
  const draftParams = { brand: client.brand, offer: client.offer, windows: raw.windows, tiers };
  const anthropicKey = process.env[arg("anthropic-key-env") ?? "ANTHROPIC_API_KEY"];
  if (!anthropicKey) {
    const p = await writeMergeRequest(draftParams, outDir);
    console.error(`  no Anthropic key: merge request written -> ${p}`);
    console.error("  Next: answer merge-request.md in-session into dm-drafts.md (draft only; nothing is sent).");
    return;
  }
  const { markdown, model } = await genDmDrafts(draftParams, anthropicKey);
  const draftsPath = join(outDir, "dm-drafts.md");
  await writeFile(draftsPath, markdown + "\n");
  const problems = lintDrafts(markdown);
  console.error(`  wrote ${draftsPath} (${model})`);
  for (const pr of problems) console.error(`  ! draft lint: ${pr}`);
}

if (import.meta.main) {
  try {
    await main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

