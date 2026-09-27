#!/usr/bin/env bun
/**
 * biweekly-client-deck.ts — the biweekly TikTok Shop client review, as a deck.
 *
 * Pulls one client's last two complete Sun–Sat weeks (and the two before) from
 * Cruva REST plus the marketplace (intelligence) view of its category, derives
 * the scorecard and the competitor pacing, runs the rule engine, and writes
 * thirteen fixed 16:9 slides (Skin D, "panel deck") as standalone HTML, then
 * prints them to a vector PDF with headless Chrome. The page order never
 * changes between periods: cover · Performance (overview, trend, highlights,
 * top 3 videos, what we are doing) · Competitors (what they do, how we pace) ·
 * Next week (the account manager's strategies) · method.
 *
 * Posture: READ-ONLY. No DMs, no mutations, no vendor name in the output.
 *
 * Env:
 *   CRUVA_API_KEY   (or --api-key-env <VAR>)
 *   CHROME_BIN      optional; defaults to the macOS Google Chrome path
 *
 * Usage (from the repo root):
 *   bun skills/biweekly-client-deck/engine/biweekly-client-deck.ts \
 *     --config clients/<slug>/configs/biweekly-client-deck.json \
 *     --out clients/<slug>/deliverables/biweekly-client-deck-<lastSat>.html
 *
 * Flags:
 *   --config <path>         client config (brand, cruva_shop_id, owner, standing_asks, calibration)
 *   --out <path.html>       writes <base>.html, <base>.artifact.html, <base>.pdf
 *   --fixture <json>        render from a captured RawPulls file; no key, no network
 *   --dump-fixture <json>   capture this run's RawPulls (the golden input)
 *   --no-pdf                skip the Chrome print
 *   --window-end YYYY-MM-DD anchor Saturday override (must be a Saturday)
 *   --skip-off-week         exit 0 without writing when the last Saturday is off-cadence
 *   --brand-tokens <path>   apply a client accent kit deliberately (brand/brand-tokens.json)
 *   --logo <path>           SVG/PNG for the cover (inlined as a data URI)
 *   --logo-ink light|dark   force the mark's ink; default auto (SVG paint is read,
 *                           raster falls back to dark). Decides the logo's ground.
 *   --narrative <path>      account-manager override JSON (default: narrative.json next to --out)
 *   --competitors-config <p> competitor-gap-analysis.json (default: next to --config)
 *   --no-thumbs             skip TikTok oEmbed cover frames (the golden fixture is captured this way)
 *   --no-intel              skip the marketplace pulls
 *   --dry-run               print the window and headline, write nothing
 *   --force-lint            ship despite a copy-rule violation (last resort)
 */

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { resolveSkin, loadBrandTokens } from "./lib/house-skin/index.ts";
import {
  fetchAds, fetchAffiliates, fetchSampleFunnel, fetchShopStats, fetchVideos, loadApiKey, throttle,
  type ClientConfig,
} from "./lib/cruva-deck.ts";
import { configIds, gatherIntel, type CompetitorConfig } from "./lib/competitors.ts";
import { derive, pickTopVideoIds, type Calibration, type RawPulls, type StrategySource } from "./lib/derive.ts";
import { resolveLogoInk } from "./lib/logo-ink.ts";
import { fetchThumbs } from "./lib/video-thumbs.ts";
import { loadNarrative } from "./lib/narrative.ts";
import { printPdf } from "./lib/print-pdf.ts";
import { renderDeck, toFragment } from "./lib/render.ts";
import { titleLint, titles, triggers } from "./lib/rules.ts";
import { lintSlides, SLIDE_COUNT } from "./lib/slides.ts";
import { biweeklyWindows, localIso, nextCadenceSaturday, onCadence } from "./lib/windows.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const CALIBRATION_DEFAULTS = join(HERE, "config.example.json");

interface ClientConfigFile {
  brand: string;
  cruva_shop_id: string;
  slug?: string;
  owner?: string;
  standing_asks?: string[];
  data_caveats?: string[];
  /** Force the logo mark's ink when the asset cannot be read (raster). Default auto. */
  logo_ink?: "light" | "dark" | "auto";
  calibration?: Partial<Calibration>;
}

function arg(name: string): string | undefined {
  const i = Bun.argv.indexOf(`--${name}`);
  return i >= 0 ? Bun.argv[i + 1] : undefined;
}
const flag = (name: string): boolean => Bun.argv.includes(`--${name}`);

async function loadJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, "utf8")) as T;
}

async function loadLogo(path: string | undefined, baseDir: string): Promise<{ uri: string | null; bytes: Uint8Array | null; mime: string | null }> {
  if (!path) return { uri: null, bytes: null, mime: null };
  const p = resolve(baseDir, path);
  if (!existsSync(p)) throw new Error(`--logo ${p} not found`);
  const ext = extname(p).toLowerCase();
  const mime = ext === ".svg" ? "image/svg+xml" : ext === ".png" ? "image/png" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "application/octet-stream";
  const b = await readFile(p);
  return { uri: `data:${mime};base64,${b.toString("base64")}`, bytes: new Uint8Array(b), mime };
}

// --------------------------------------------------------------------------- //
// Gather (live)
// --------------------------------------------------------------------------- //

interface GatherOpts { competitors: CompetitorConfig | null; intel: boolean; thumbs: boolean; thumbDir: string }

async function gather(cfg: ClientConfig, brand: string, cal: Calibration, W: ReturnType<typeof biweeklyWindows>, caveats: string[], g: GatherOpts): Promise<RawPulls> {
  const degraded: string[] = [];
  const soft = async <T>(label: string, fn: () => Promise<T>): Promise<T | null> => {
    try { return await fn(); } catch (e) {
      degraded.push(`${label}: ${e instanceof Error ? e.message.slice(0, 160) : String(e)}`);
      console.error(`  ! ${label} failed softly: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
      return null;
    }
  };
  console.error(`  window ${W.current.from} → ${W.current.to} (prior ${W.prior.from} → ${W.prior.to})`);
  const statsCur = await fetchShopStats(cfg, W.current, cal.stat_keys);
  await throttle();
  const statsPri = await fetchShopStats(cfg, W.prior, cal.stat_keys);
  await throttle();
  const videos = (await soft("POST /timeseries/videos", () => fetchVideos(cfg, W.current))) ?? [];
  await throttle();
  const affiliates = (await soft("POST /timeseries/affiliates", () => fetchAffiliates(cfg, W.current))) ?? [];
  await throttle();
  const funnelCur = await soft("POST /affiliate/samples/funnel (current)", () => fetchSampleFunnel(cfg, W.current));
  await throttle();
  const funnelPri = await soft("POST /affiliate/samples/funnel (prior)", () => fetchSampleFunnel(cfg, W.prior));
  await throttle();
  const adsCur = await soft("POST /ads/campaigns (current)", () => fetchAds(cfg, W.current));
  await throttle();
  const adsPri = await soft("POST /ads/campaigns (prior)", () => fetchAds(cfg, W.prior));

  // Marketplace view: the category cohort, both windows, plus leader/peer videos.
  let intel: RawPulls["intel"] = null;
  if (g.intel) {
    await throttle();
    intel = await gatherIntel(cfg, brand, W, g.competitors, { leaders: cal.leaders, cohortSize: cal.cohort_size, videoRows: 20 });
    if (intel.error) console.error(`  ! intelligence: ${intel.error}`);
    if (intel.hint) console.error(`  hint → ${intel.hint}`);
    if (intel.target.current && !configIds(g.competitors).length) {
      const { selectCohort } = await import("./lib/competitors.ts");
      const sel = selectCohort(intel, cal.cohort_size, cal.leaders, cal.scale_ratio);
      console.error(`  cohort (auto): ${sel.peers.map((p) => `${p.brand_name} [${p.brand_id}]`).join(", ")}`);
    }
  }

  const partial: RawPulls = {
    brand, preparedAt: localIso(), windows: W,
    stats: { current: statsCur, prior: statsPri }, videos, affiliates,
    funnel: { current: funnelCur, prior: funnelPri }, ads: { current: adsCur, prior: adsPri },
    caveats, degraded, intel,
  };

  // Cover frames for the three own top videos (+ up to three leader videos).
  let thumbs: RawPulls["thumbs"] = {};
  if (g.thumbs) {
    const own = pickTopVideoIds(partial, cal, 3);
    const lead = (intel?.videos.leader?.rows ?? intel?.videos.peer?.rows ?? []).slice(0, 3).map((v) => ({ videoId: v.video_id, url: v.url }));
    thumbs = await fetchThumbs([...own, ...lead], g.thumbDir, cal.thumb_width);
    const got = Object.values(thumbs).filter((t) => t.dataUri).length;
    console.error(`  cover frames: ${got}/${own.length + lead.length}`);
  }

  // Strategies come from narrative.json next to the deliverable, else the rules.
  const strategies: StrategySource | null = null;

  return { ...partial, thumbs, strategies };
}


// --------------------------------------------------------------------------- //
// Main
// --------------------------------------------------------------------------- //

export async function main(): Promise<void> {
  const configPath = arg("config") ?? "configs/biweekly-client-deck.json";
  if (!existsSync(configPath)) {
    throw new Error(`No client config at ${configPath} — create it with { "brand", "cruva_shop_id", "owner", "standing_asks", "calibration"? }.`);
  }
  const client = await loadJson<ClientConfigFile>(configPath);
  const fixturePath = arg("fixture");
  if (!fixturePath && (!client.cruva_shop_id || client.cruva_shop_id.startsWith("<"))) {
    throw new Error(`${configPath} has no real cruva_shop_id`);
  }
  const defaults = await loadJson<Calibration>(CALIBRATION_DEFAULTS);
  const cal: Calibration = { ...defaults, ...(client.calibration ?? {}) };
  const owner = client.owner ?? "Account team";
  const slug = client.slug ?? /clients\/([^/]+)\//.exec(resolve(configPath))?.[1] ?? "unknown";
  const ccPath = arg("competitors-config") ?? join(dirname(configPath), "competitor-gap-analysis.json");
  const competitors: CompetitorConfig | null = existsSync(ccPath) ? await loadJson<CompetitorConfig>(ccPath) : null;

  // Windows + cadence
  const W = biweeklyWindows(new Date(), arg("window-end"));
  if (flag("skip-off-week") && !arg("window-end") && !onCadence(W.lastSat, cal.cadence_anchor)) {
    console.log(`off-week: last complete Saturday ${W.lastSat} is not on the ${cal.cadence_anchor} cadence; next run covers the window ending ${nextCadenceSaturday(W.lastSat, cal.cadence_anchor)}`);
    return;
  }

  // Pull or replay
  let raw: RawPulls;
  if (fixturePath) {
    raw = JSON.parse(await Bun.file(fixturePath).text()) as RawPulls;
  } else {
    const cfg: ClientConfig = { apiKey: loadApiKey(arg("api-key-env") ?? "CRUVA_API_KEY"), shopId: client.cruva_shop_id };
    const outArgEarly = arg("out");
    const thumbDir = outArgEarly ? dirname(resolve(outArgEarly)) : resolve("deliverables");
    raw = await gather(cfg, client.brand, cal, W, client.data_caveats ?? [], {
      competitors, intel: !flag("no-intel"), thumbs: !flag("no-thumbs"), thumbDir,
    });
  }
  const dumpPath = arg("dump-fixture");
  if (dumpPath) {
    await Bun.write(dumpPath, JSON.stringify(raw, null, 2) + "\n");
    console.error(`  captured fixture → ${dumpPath}`);
  }

  // Derive + rules
  const d = derive(raw, cal);
  const trig = triggers(d);
  const t = titles(d, trig);

  const outArg = arg("out");
  const base = outArg ? outArg.replace(/\.html$/, "") : `deliverables/biweekly-client-deck-${d.windows.current.to}`;
  const outHtml = `${base}.html`;

  if (flag("dry-run")) {
    console.log(`(dry-run) ${d.brand} — ${d.windows.current.from} → ${d.windows.current.to}`);
    console.log(`  ${t.overview}`);
    console.log(`  triggers: ${trig.map((x) => x.id).join(", ") || "none"}`);
    console.log(`  competitors: ${d.peers ? `${d.peers.rows.length} peers in ${d.peers.category}` : d.intelError}`);
    console.log(`  strategies: ${d.strategies.source} (${d.strategies.items.length})`);
    console.log(`  would write ${outHtml}`);
    return;
  }

  // Presentation: house skin unless a kit is passed deliberately; logo inlined.
  // Skin D locks accent and type, so a kit only matters if the deck is ever rendered in B.
  const kitPath = arg("brand-tokens");
  const skin = resolveSkin(kitPath ? loadBrandTokens(kitPath) : null, "D");
  const logo = await loadLogo(arg("logo"), process.cwd());
  const logoDataUri = logo.uri;
  const logoInk = resolveLogoInk(logo.bytes, logo.mime, (arg("logo-ink") as "light" | "dark" | "auto" | undefined) ?? client.logo_ink ?? "auto");
  const { narrative, path: narrativePath } = await loadNarrative(outHtml, arg("narrative"));
  if (narrativePath) console.error(`  narrative override → ${narrativePath}`);

  const html = renderDeck({ d, narrative, owner, logoDataUri, logoInk, pulled: d.preparedAt }, skin);
  // The house rules are a build failure, not a warning. This runs unattended on a
  // cron and reaches a client; a deck that breaks them must not reach the disk.
  // --force-lint ships it anyway, for the run where a client name trips a rule.
  const lint = [...lintSlides(html), ...titleLint(t)];
  if (lint.length && !flag("force-lint")) {
    throw new Error(
      "deck violates the house copy rules, nothing written:\n" +
        lint.map((l) => `  - ${l}`).join("\n") +
        "\nFix the copy in lib/rules.ts, or re-run with --force-lint if this is genuinely correct.",
    );
  }
  if (lint.length) console.error(`  ! forced past ${lint.length} violation(s): ${lint.join(", ")}`);
  await Bun.write(outHtml, html);
  await Bun.write(`${base}.artifact.html`, toFragment(html));
  console.log(`✓ Biweekly review — ${d.brand} — ${d.windows.current.from} → ${d.windows.current.to}`);
  console.log(`  ${t.overview}`);
  console.log(`  wrote ${outHtml}`);

  if (!flag("no-pdf")) {
    const pdfPath = `${base}.pdf`;
    const r = await printPdf(resolve(outHtml), resolve(pdfPath), SLIDE_COUNT);
    if (r.ok) {
      console.log(`  wrote ${pdfPath} (${r.pages < 0 ? "page count unverified" : `${r.pages} pages`}, ${(r.bytes / 1024).toFixed(0)} KB)`);
    } else {
      console.error(`  ✗ PDF: ${r.reason}`);
      process.exitCode = 1;
    }
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
