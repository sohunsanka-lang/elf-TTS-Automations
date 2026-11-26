#!/usr/bin/env bun
/**
 * build-forecast.ts: the affiliate P&L forecast, pull → project → render.
 *
 *   bun build-forecast.ts pull   --config <client forecast.json> --out-dir <dir> [--window-end YYYY-MM-DD]
 *   bun build-forecast.ts render --config <client forecast.json> --inputs <dir>/forecast.inputs.json --out <file.html>
 *                                [--kit <report-kit root>] [--brand brand-tokens.json] [--logo logo.png]
 *   bun build-forecast.ts run    (pull, then render into the same dir; takes the flags of both)
 *
 * pull is read-only Cruva REST and needs CRUVA_API_KEY (or <CLIENT>_CRUVA_API_KEY); the shop id is
 * the config's cruva_shop_id. render is offline: it reads the pull and the committed peer capture
 * (config `peers.capture`, built by capture-peers.ts), runs the model in lib/forecast/model.ts and
 * renders through the report kit's `forecast` page.
 *
 * Exit codes: 0 ok · 1 a required pull failed or the config was refused · 2 usage.
 * Posture: reads only. No DMs, no samples, no mutations.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { adaptToKit, periodPlan, ProjectionConfigError, type ClientForecastConfig } from "./lib/forecast/adapt-kit.ts";
import type { PeerCaptureFile } from "./lib/forecast/model.ts";
import { monthWindows, pullGmvMax, pullMonthlyStats, pullPeriods, pullVideos, type ForecastPull, type PullError, type Transport } from "./lib/forecast/pull.ts";
import { buildRunRecord, engineCommit, writeInputsSnapshot, writeRunRecord, type Degraded } from "./lib/run-record.ts";

const argv = Bun.argv.slice(2);
const cmd = argv[0];
const opt = (name: string): string | undefined => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const RED = "\x1b[31m", DIM = "\x1b[2m", RESET = "\x1b[0m";

function die(msg: string, code = 1): never {
  console.error(`${RED}${msg}${RESET}`);
  process.exit(code);
}

function yesterday(): string {
  const d = new Date(Date.now() - 864e5);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function loadConfig(): ClientForecastConfig {
  const p = opt("config");
  if (!p) die("--config <clients/<client>/configs/forecast.json> is required", 2);
  if (!existsSync(p)) die(`no forecast config at ${p}. Start from skills/forecast/engine/configs/forecast.example.json.`);
  return JSON.parse(readFileSync(p, "utf8")) as ClientForecastConfig;
}

/** The peer capture named by the config: resolved from cwd (the repo root), then beside the config. */
function loadCapture(cfg: ClientForecastConfig): { capture: PeerCaptureFile | null; path: string | null } {
  const rel = cfg.peers?.capture;
  if (!rel) return { capture: null, path: null };
  const hit = [resolve(rel), resolve(dirname(opt("config")!), rel)].find((p) => existsSync(p));
  if (!hit) die(`peers.capture ${rel} not found (looked in the working directory and beside the config). Build it with capture-peers.ts (SKILL.md step 2) or remove peers from the config.`);
  return { capture: JSON.parse(readFileSync(hit, "utf8")) as PeerCaptureFile, path: hit };
}

function explain(e: PullError): string {
  const hint: Record<PullError["kind"], string> = {
    auth: "the key cannot read this shop or endpoint. Check CRUVA_API_KEY and that cruva_shop_id is on this account.",
    http: "the API returned an error. Retry once; if it repeats, run the cruva-probe.",
    network: "the request did not reach the API.",
    drift: "the response shape changed. Do not patch around it: probe the endpoint and update reference/cruva/ per FRESHNESS.md.",
    empty: "the shop returned no rows for a window that needs them. Check the window and the shop id.",
  };
  return `${e.kind} at ${e.context}: ${e.detail}\n  ${hint[e.kind]}`;
}

async function doPull(cfg: ClientForecastConfig, outDir: string): Promise<string> {
  const envName = `${cfg.client.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_CRUVA_API_KEY`;
  const apiKey = process.env.CRUVA_API_KEY || process.env[envName];
  if (!apiKey) die(`no Cruva key: set CRUVA_API_KEY (or ${envName}) in .env and run from the directory that holds it.`);
  if (!/^[0-9a-f]{24}$/.test(cfg.cruva_shop_id ?? "")) die(`config cruva_shop_id "${cfg.cruva_shop_id}" is not a 24-hex Cruva shop id.`);
  const t: Transport = { fetch, sleep: Bun.sleep, apiKey, shopId: cfg.cruva_shop_id };
  const windowEnd = opt("window-end") ?? yesterday();
  const windows = monthWindows(windowEnd, cfg.pull.historyMonths);
  console.error(`${DIM}pull: ${cfg.brand} · ${windows[0]!.from} to ${windowEnd} · ${windows.length} months${RESET}`);

  const stats = await pullMonthlyStats(t, windows);
  if (!stats.ok) die(`pull failed, ${explain(stats.error)}`);
  const plan = periodPlan(windowEnd, cfg.projection.horizon, cfg.projection.trailingDays ?? 14);
  const periods = await pullPeriods(t, plan.filter((p) => !p.key.startsWith("ly-")));
  if (!periods.ok) die(`pull failed, ${explain(periods.error)}`);
  // Last year's windows only feed the seasonal comp; a shop with no history there still gets a forecast.
  const ly = await pullPeriods(t, plan.filter((p) => p.key.startsWith("ly-")));
  if (!ly.ok && ly.error.kind === "auth") die(`pull failed, ${explain(ly.error)}`);
  const vids = await pullVideos(t, windows[0]!.from, windowEnd);
  if (!vids.ok) die(`pull failed, ${explain(vids.error)}`);
  const adMonths = Math.max(cfg.pull.cohortMonths, (cfg.pull.fitMonths ?? 6) + 1);
  const ads = cfg.gmvMax?.include === false ? null : await pullGmvMax(t, windows.slice(-adMonths));

  const pull: ForecastPull = {
    shopId: cfg.cruva_shop_id,
    windowEnd,
    pulledAt: new Date().toISOString(),
    months: stats.value,
    periods: [...periods.value, ...(ly.ok ? ly.value : [])],
    videos: vids.value,
    gmvMax: ads && ads.ok ? ads.value : null,
    ...(ads && !ads.ok ? { gmvMaxError: ads.error } : {}),
    ...(!ly.ok ? { lastYearError: ly.error } : {}),
  };
  mkdirSync(outDir, { recursive: true });
  const inputs = join(outDir, "forecast.inputs.json");
  writeInputsSnapshot(inputs, pull);
  console.error(`pull: ${pull.months.length} months, ${pull.videos.length} videos, GMV Max ${pull.gmvMax ? `${pull.gmvMax.length} months` : `skipped (${ads && !ads.ok ? ads.error.kind : "off"})`} → ${inputs}`);
  return inputs;
}

/** The kit root: --kit, REPORT_KIT_DIR, or the nearest lib/report-kit walking up from here or cwd. */
function findKit(): string {
  const explicit = opt("kit") ?? process.env.REPORT_KIT_DIR;
  const candidates: string[] = explicit ? [resolve(explicit)] : [];
  for (const start of [process.cwd(), import.meta.dir]) {
    let d = resolve(start);
    for (let i = 0; i < 8; i++) {
      candidates.push(join(d, "lib", "report-kit"));
      const up = dirname(d);
      if (up === d) break;
      d = up;
    }
  }
  const hit = candidates.find((c) => existsSync(join(c, "kit", "page.ts")) && existsSync(join(c, "pages", "index.ts")));
  if (!hit) die(`report kit not found. Pass --kit <path to clankers-report-kit or a repo's lib/report-kit>, or set REPORT_KIT_DIR.${explicit ? ` (${explicit} has no kit/page.ts)` : ""}`);
  return hit;
}

async function doRender(cfg: ClientForecastConfig, inputsPath: string, outPath: string, fixtureReplay: boolean): Promise<void> {
  if (!existsSync(inputsPath)) die(`no pull at ${inputsPath}. Run \`pull\` first.`);
  const pull = JSON.parse(readFileSync(inputsPath, "utf8")) as ForecastPull;
  const { capture, path: capturePath } = loadCapture(cfg);
  let data;
  try {
    data = adaptToKit(cfg, pull, capture);
  } catch (e) {
    if (e instanceof ProjectionConfigError) die(e.message);
    throw e;
  }
  const kitRoot = findKit();
  const { renderPage } = await import(join(kitRoot, "kit", "page.ts"));
  const { pageByName } = await import(join(kitRoot, "pages", "index.ts"));
  const { loadBrandTokens } = await import(join(kitRoot, "kit", "house-skin", "index.ts"));
  const brandPath = opt("brand");
  const logoPath = opt("logo");
  const logo = logoPath && existsSync(logoPath) ? { dataUri: `data:image/${logoPath.endsWith(".svg") ? "svg+xml" : "png"};base64,${readFileSync(logoPath).toString("base64")}` } : undefined;
  const html: string = renderPage(pageByName("forecast"), data, { brand: brandPath && existsSync(brandPath) ? loadBrandTokens(brandPath) : null, logo });

  mkdirSync(dirname(outPath), { recursive: true });
  const dataPath = join(dirname(outPath), "forecast-data.json");
  writeFileSync(dataPath, JSON.stringify(data, null, 2) + "\n");
  writeFileSync(outPath, html);

  const degraded: Degraded[] = [];
  if (pull.gmvMaxError) degraded.push({ step: "gmv-max", reason: `${pull.gmvMaxError.kind}: ${pull.gmvMaxError.detail}`, fallback: "section 8 omitted; contribution shown before ad spend" });
  if (pull.lastYearError) degraded.push({ step: "last-year", reason: `${pull.lastYearError.kind}: ${pull.lastYearError.detail}`, fallback: "no seasonal comp; index 1 unless the config sets projection.seasonality" });
  if (!brandPath || !existsSync(brandPath)) degraded.push({ step: "brand", reason: "no brand-tokens.json", fallback: "house accent" });
  if (!logo) degraded.push({ step: "logo", reason: "no logo file", fallback: "brand name in text" });
  if (!capture) degraded.push({ step: "peers", reason: "no peers.capture in the config", fallback: `${cfg.comps?.rows?.length ? "hand-filled matrix rows" : "no matrix"}; no growth comps; the best case holds the run rate unless the config sets its rate` });
  if (!data.paidLayer?.response && data.paidLayer) degraded.push({ step: "gmv-max-response", reason: "fit not usable (see section 8 note)", fallback: "spend held at the trailing pace with no GMV response" });
  writeRunRecord(
    join(dirname(outPath), "forecast.run.json"),
    buildRunRecord({
      skill: "forecast",
      client: cfg.client,
      config: { projection: cfg.projection, assumptions: cfg.assumptions, pull: cfg.pull, peers: cfg.peers ?? null, peerCapture: capturePath, kit: kitRoot },
      pulledAt: pull.pulledAt,
      fixtureReplay,
      degraded,
      files: { inputs: resolve(inputsPath), deliverables: [resolve(outPath), resolve(dataPath)] },
      engineCommit: engineCommit(),
    }),
  );
  console.error(`render: ${outPath} (${(html.length / 1024).toFixed(0)} KB)`);
  console.error(`  base ${data.months.map((m) => `${m.label} $${(m.gross / 1000).toFixed(1)}K`).join(" → ")}`);
  for (const s of data.scenarios) console.error(`  ${s.key} ${s.title} (${((s.growth ?? 0) * 100).toFixed(1)}%/mo): ${s.perMonth.map((g) => `$${(g / 1000).toFixed(1)}K`).join(" → ")}`);
  if (degraded.length) console.error(`${DIM}  degraded: ${degraded.map((d) => d.step).join(", ")} (see forecast.run.json)${RESET}`);
}

const cfg = cmd === "pull" || cmd === "render" || cmd === "run" ? loadConfig() : null;
switch (cmd) {
  case "pull": {
    await doPull(cfg!, opt("out-dir") ?? die("--out-dir is required", 2));
    break;
  }
  case "render": {
    await doRender(cfg!, opt("inputs") ?? die("--inputs is required", 2), opt("out") ?? die("--out is required", 2), argv.includes("--fixture"));
    break;
  }
  case "run": {
    const out = opt("out") ?? die("--out is required", 2);
    const inputs = await doPull(cfg!, dirname(out));
    await doRender(cfg!, inputs, out, false);
    break;
  }
  default:
    console.log(readFileSync(import.meta.path, "utf8").split("\n").slice(2, 16).map((l) => l.replace(/^ \* ?/, "")).join("\n"));
    process.exit(cmd ? 2 : 0);
}
