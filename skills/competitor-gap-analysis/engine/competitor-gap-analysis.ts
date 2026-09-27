#!/usr/bin/env bun
/**
 * competitor-gap-analysis.ts: the competitive gap analysis as a REST engine.
 *
 * Pulls one shop's trailing 30 days (and the 30 before) from Cruva REST plus the
 * marketplace view of its category, scores the four levers against the peer
 * median, and writes the flat { "TOKEN": "value" } map that
 * scripts/render-gap-analysis.ts fills template.html with. The engine does not
 * render HTML; the prose it writes is rule-derived (lib/gap-rules.ts), no LLM.
 *
 * Posture: READ-ONLY. No DMs, no mutations, no vendor name in the output.
 *
 * Usage (from the repo root):
 *   bun skills/competitor-gap-analysis/engine/competitor-gap-analysis.ts \
 *     --config clients/<slug>/configs/competitor-gap-analysis.json \
 *     --data-out clients/<slug>/deliverables/gap-analysis-<date>/gap-data.json
 *
 * Flags:
 *   --config <path>          client config (cruva_shop_id, target_brand_name, category, ...)
 *   --window-end YYYY-MM-DD  pin the Saturday every window ends on (default: last complete Saturday)
 *   --data-out <path.json>   where the token map goes (default: stdout summary only)
 *   --fixture <raw.json>     rebuild from a captured pull: no key, no network. --config is
 *                            optional here; when given, its sample capacity, caveats and
 *                            calibration override the captured settings.
 *   --dump-fixture <raw.json> capture this run's raw pulls (the golden input)
 *   --date YYYY-MM-DD        the "Prepared" date (default: today on a live run; the captured
 *                            value on a replay, so goldens stay clock-free)
 *   --api-key-env <VAR>      env var holding the key (default CRUVA_API_KEY)
 */

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { fetchSampleFunnel, fetchShopProducts, fetchShopStats, loadApiKey, throttle, type ClientConfig } from "./lib/cruva-gap.ts";
import { gatherIntel, type CompetitorConfig } from "./lib/competitors.ts";
import { RAW_SCHEMA, type Calibration, type GapSettings, type RawGapPulls } from "./lib/gap-derive.ts";
import { serializeTokens, TEMPLATE_PATH, tokensFromRaw } from "./lib/gap-tokens.ts";
import { gapWindows, localIso, type GapWindows } from "./lib/windows.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const CALIBRATION_DEFAULTS = join(HERE, "config.example.json");

interface ClientConfigFile extends CompetitorConfig {
  brand?: string;
  cruva_shop_id?: string;
  window_days?: number;
  trajectory_weeks?: number;
  sample_capacity_per_month?: number | null;
  data_caveats?: string[];
  calibration?: Partial<Calibration>;
}

function arg(name: string): string | undefined {
  const i = Bun.argv.indexOf(`--${name}`);
  return i >= 0 ? Bun.argv[i + 1] : undefined;
}

async function loadJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, "utf8")) as T;
}

async function loadCalibration(over?: Partial<Calibration>): Promise<Calibration> {
  const d = await loadJson<Calibration & Record<string, unknown>>(CALIBRATION_DEFAULTS);
  const clean = Object.fromEntries(Object.entries(d).filter(([k]) => !k.startsWith("_"))) as unknown as Calibration;
  return { ...clean, ...(over ?? {}) };
}

function settingsFrom(c: ClientConfigFile, cal: Calibration): GapSettings {
  const brand = c.target_brand_name ?? c.brand;
  if (!brand) throw new Error("config needs target_brand_name (or brand)");
  return {
    target_brand_name: brand,
    category: c.category ?? null,
    region: c.region ?? "us",
    window_days: c.window_days ?? 30,
    trajectory_weeks: c.trajectory_weeks ?? 6,
    sample_capacity_per_month: typeof c.sample_capacity_per_month === "number" ? c.sample_capacity_per_month : null,
    data_caveats: (c.data_caveats ?? []).filter((x) => typeof x === "string" && x.trim()),
    calibration: cal,
  };
}

async function gather(cfg: ClientConfig, s: GapSettings, W: GapWindows, cc: CompetitorConfig, prepared?: string): Promise<RawGapPulls> {
  const degraded: string[] = [];
  const soft = async <T>(label: string, fn: () => Promise<T>): Promise<T | null> => {
    try { return await fn(); } catch (e) {
      const m = e instanceof Error ? e.message.slice(0, 200) : String(e);
      degraded.push(`${label}: ${m}`);
      console.error(`  ! ${label} failed softly: ${m}`);
      return null;
    }
  };
  const keys = s.calibration.stat_keys;
  console.error(`  window ${W.current.from} → ${W.current.to} (prior ${W.prior.from} → ${W.prior.to})`);
  const current = await fetchShopStats(cfg, W.current, keys);
  await throttle();
  const prior = await fetchShopStats(cfg, W.prior, keys);
  const weeks = [];
  for (const w of W.weeks) {
    await throttle();
    weeks.push(await fetchShopStats(cfg, w, keys));
  }
  await throttle();
  const products = await soft("POST /shop/products", () => fetchShopProducts(cfg));
  await throttle();
  const funnel = await soft("POST /affiliate/samples/funnel", () => fetchSampleFunnel(cfg, W.current));
  await throttle();
  const intel = await gatherIntel(cfg, s.target_brand_name, W, { ...cc, target_brand_name: s.target_brand_name, category: s.category ?? undefined, region: s.region }, {
    leaders: s.calibration.leaders, cohortSize: s.calibration.cohort_size, videoRows: 0,
  });
  if (intel.error) console.error(`  ! intelligence: ${intel.error}`);
  if (intel.hint) console.error(`  hint → ${intel.hint}`);
  return {
    schema: RAW_SCHEMA, brand: s.target_brand_name, preparedAt: prepared ?? localIso(), windows: W, settings: s,
    stats: { current, prior, weeks }, products, funnel, intel, degraded,
  };
}

export async function main(): Promise<void> {
  const configPath = arg("config");
  const fixturePath = arg("fixture");
  const windowEnd = arg("window-end");
  const prepared = arg("date");
  if (prepared !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(prepared)) throw new Error(`--date ${prepared} is not YYYY-MM-DD`);
  if (configPath && !existsSync(configPath)) throw new Error(`no client config at ${configPath}`);
  const client = configPath ? await loadJson<ClientConfigFile>(configPath) : null;

  let raw: RawGapPulls;
  if (fixturePath) {
    raw = await loadJson<RawGapPulls>(fixturePath);
    if (windowEnd && windowEnd !== raw.windows.end) {
      throw new Error(`--window-end ${windowEnd} does not match the fixture's window end ${raw.windows.end}`);
    }
    if (client) {
      const cal = await loadCalibration(client.calibration);
      const s = settingsFrom(client, cal);
      raw = { ...raw, settings: { ...raw.settings, sample_capacity_per_month: s.sample_capacity_per_month, data_caveats: s.data_caveats, calibration: cal } };
    }
  } else {
    if (!client) throw new Error("--config is required for a live run");
    if (!client.cruva_shop_id || client.cruva_shop_id.startsWith("<")) throw new Error(`${configPath} has no real cruva_shop_id`);
    const cal = await loadCalibration(client.calibration);
    const s = settingsFrom(client, cal);
    const W = gapWindows(new Date(), windowEnd, s.window_days, s.trajectory_weeks);
    const cfg: ClientConfig = { apiKey: loadApiKey(arg("api-key-env") ?? "CRUVA_API_KEY"), shopId: client.cruva_shop_id };
    raw = await gather(cfg, s, W, client, prepared);
  }

  if (fixturePath && prepared) raw = { ...raw, preparedAt: prepared };

  const dump = arg("dump-fixture");
  if (dump) {
    await Bun.write(dump, JSON.stringify(raw, null, 2) + "\n");
    console.error(`  captured fixture → ${dump}`);
  }

  const template = await readFile(TEMPLATE_PATH, "utf8");
  const { data: d, tokens } = tokensFromRaw(raw, template);

  const out = arg("data-out");
  if (out) {
    await Bun.write(out, serializeTokens(tokens));
    console.error(`  wrote ${Object.keys(tokens).length} tokens → ${out}`);
  }
  console.log(`${d.brand}: ${d.windows.current.from} → ${d.windows.current.to}, ${d.peers.length} peers in ${d.category}${d.selfRow ? " (target from shop stats)" : ""}`);
  console.log(`  cohort: ${d.peers.map((p) => `${p.brand_name} [${p.brand_id}]`).join(", ")}`);
  for (const l of d.pacing.levers) {
    console.log(`  ${l.key.padEnd(11)} ${l.pctOfMedian === null ? "n/a" : `${Math.round(l.pctOfMedian)}%`} of median (${l.status})`);
  }
  console.log(`  thesis: ${tokens.THESIS!.replace(/<[^>]+>/g, "")}`);
}

if (import.meta.main) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
