/**
 * pipeline.ts — the reusable Winning-DNA core.
 *
 * Genericized from the AI-CMO `winning-dna.ts` source of truth and refactored so
 * both the `/dna` CLI (dna.ts) and the `/trend-analysis` CLI (trend-analysis.ts)
 * drive the SAME pipeline via `runDna()`. Nothing here reads argv or the
 * environment — the CLI resolves config + keys and passes them in.
 *
 * Per-product pipeline (per window):
 *   1. Resolve which products to analyze (scope to one, or auto-pick top N by GMV
 *      via POST /timeseries/products).
 *   2. For each product:
 *        a. POST /timeseries/videos (product_ids filter) → top N videos.
 *        b. Per video: download mp4 → upload to Gemini File API → generateContent
 *           with the visual analyzer schema.
 *        c. Hand the analyzed videos to Claude (Anthropic) with the dna-prompt to
 *           produce a structured WinningDna.
 *        d. (when write) render report.md + videos.json + analyses.json + dna.json.
 *
 * Posture: READ-ONLY. No DMs, no automations, no Cruva writes.
 */

import { existsSync, mkdirSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import {
  fetchVideosForProduct,
  type CruvaVideoPerf,
  type CruvaHook,
} from "./cruva.ts";
import { type CruvaProductRow } from "./cruva-products.ts";
import {
  fetchShopProducts,
  matchProducts,
  type ShopProduct,
} from "./cruva-shop-products.ts";
import {
  analyzeVideo,
  deleteFile,
  uploadVideo,
  type GeminiFile,
} from "./gemini.ts";
import { downloadVideo } from "./video-download.ts";
import { parseAnalysis, topVideoAnalysisSchema } from "./schema.ts";
import {
  SYSTEM_PROMPT as VISUAL_SYSTEM,
  buildUserPrompt as buildVisualUserPrompt,
} from "./visual-prompt.ts";
import {
  DNA_SCHEMA_DESCRIPTION,
  DNA_SYSTEM_PROMPT,
  buildDnaUserPrompt,
  parseWinningDna,
  type AnalyzedVideoLite,
  type WinningDna,
} from "./dna-prompt.ts";

export type { AnalyzedVideoLite, WinningDna } from "./dna-prompt.ts";
export type { CruvaProductRow } from "./cruva-products.ts";

// --------------------------------------------------------------------------- //
// Config types + defaults
// --------------------------------------------------------------------------- //

export interface DnaBrand {
  brand: string;
  cruva_shop_id: string;
}

export interface DnaCalibration {
  window_days: number;
  top_products: number;
  top_videos_per_product: number;
  metric: "gmv" | "views";
  gemini_model: string;
  anthropic_model: string;
  brand_context: string;
  voice_notes: string;
}

/** Optional single-product scope. Any one of these narrows the run to one SKU. */
export interface ProductScope {
  /** Public product name (used for the folder slug + as a name-match fallback). */
  name?: string;
  /** Fuzzy match against /timeseries/products productName (case-insensitive contains). */
  name_match?: string;
  /** Direct Cruva product id — skips discovery entirely. */
  cruva_product_id?: string;
}

/**
 * Brand-neutral defaults. A client config need only carry { brand, cruva_shop_id };
 * everything below is overridable per key via the config's `calibration` block.
 */
export const DEFAULT_CALIBRATION: DnaCalibration = {
  window_days: 30,
  top_products: 3,
  top_videos_per_product: 10,
  metric: "gmv",
  // Pinned to gemini-3.5-flash: verified callable on this account, including a real
  // video through the Files API (2026-09-04). Pinned rather than the `-latest` alias
  // so a Google rollover cannot silently change what the visual pass sees — two runs
  // a month apart should be comparable.
  //
  // NOT a 2.5 id: `gemini-2.5-flash` and `gemini-2.5-pro` return 404 "no longer
  // available to new users" on a recently issued key WHILE STILL APPEARING in
  // GET /v1beta/models. Listing a model is not proof you may call it — the only
  // proof is a generateContent call. When this pin eventually retires the same way,
  // that is the failure to expect, and `gemini-flash-latest` is the safe fallback.
  gemini_model: "gemini-3.5-flash",
  anthropic_model: "claude-sonnet-5",
  brand_context:
    "A TikTok Shop brand. Analyze what makes its top videos sell — the hooks, " +
    "claims, formats, and creator archetypes that convert — and call out what is " +
    "NOT working (ranking-but-low-CVR videos, weak/unsupported claims, single-creator " +
    "dependency, missing CTAs). [VERIFY: replace with the real brand context per shop.]",
  voice_notes:
    "Analytical and direct. Read what the data actually says — name the patterns AND " +
    "the misses. No marketing fluff.",
};

// --------------------------------------------------------------------------- //
// Run options + results
// --------------------------------------------------------------------------- //

export interface DnaRunOptions {
  brand: DnaBrand;
  calibration: DnaCalibration;
  cruvaApiKey: string;
  anthropicApiKey: string | null;
  geminiApiKey: string | null;
  /** Scope to a single product, or null to auto-pick top N. */
  product: ProductScope | null;
  dryRun: boolean;
  noVisual: boolean;
  /** Absolute run-scoped deliverables dir (files land directly inside it). */
  deliverablesDir: string;
  /** Absolute dir for downloaded mp4s (gitignored). */
  dataVideosDir: string;
  /** Window anchor. start = now - window_days; used verbatim by the Cruva builders. */
  now: Date;
  /** Overrides calibration.window_days for this run (used by the trend layer). */
  windowDays?: number;
  /** When true, write products-ranking.json, per-product files, and summary.md. */
  write: boolean;
  log?: (msg: string) => void;
}

export interface ProcessProductResult {
  product: ResolvedProduct;
  cruvaCount: number;
  analyzedCount: number;
  dna: WinningDna | null;
  /** Per-video Cruva + (optional) Gemini analysis — carried so the trend layer can diff attributes. */
  analyzed: AnalyzedVideoLite[];
  productDir: string;
  errors: string[];
}

export interface DnaRunResult {
  results: ProcessProductResult[];
  rawRanking: CruvaProductRow[];
  /** The window (in days) actually used for this run. */
  windowDays: number;
}

export interface ResolvedProduct {
  id: string; // Cruva product id (or synthetic from slug if unknown)
  name: string;
  rank: number; // 1-indexed
  window_gmv: number;
  slug: string; // safe folder name
}

// --------------------------------------------------------------------------- //
// Small utils
// --------------------------------------------------------------------------- //

function ensureDir(p: string): void {
  if (!existsSync(p)) mkdirSync(p, { recursive: true });
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function formatNumber(n: number): string {
  return Math.round(n).toLocaleString();
}

// --------------------------------------------------------------------------- //
// Product resolution
// --------------------------------------------------------------------------- //

async function resolveProducts(args: {
  product: ProductScope | null;
  windowDays: number;
  calibration: DnaCalibration;
  brand: DnaBrand;
  cruvaApiKey: string;
  now: Date;
  log: (m: string) => void;
}): Promise<{ resolved: ResolvedProduct[]; rawRanking: CruvaProductRow[] }> {
  const scope = args.product;

  // Direct id — no lookup needed.
  if (scope?.cruva_product_id) {
    const name = scope.name ?? `product-${scope.cruva_product_id.slice(0, 6)}`;
    return {
      resolved: [{
        id: scope.cruva_product_id,
        name,
        rank: 1,
        window_gmv: 0,
        slug: slugify(name),
      }],
      rawRanking: [],
    };
  }

  // The shop's own catalogue is the source of truth for name -> id.
  // (`POST /timeseries/products` is broken server-side — see cruva-shop-products.ts.)
  args.log("Reading the shop's product catalogue (GET /shop/products)...");
  const catalogue = await fetchShopProducts({
    apiKey: args.cruvaApiKey,
    shopId: args.brand.cruva_shop_id,
  });
  if (catalogue.length === 0) {
    throw new Error(
      "GET /shop/products returned no products for this shop. Check the shop id and the key.",
    );
  }
  args.log(`      → ${catalogue.length} products in the catalogue`);

  const toResolved = (p: ShopProduct, rank: number): ResolvedProduct => ({
    id: p.productId,
    name: p.productName || `(unnamed-${p.productId.slice(0, 6)})`,
    rank,
    // /shop/products carries no GMV. Left at 0 deliberately rather than filled with a
    // price x units_sold guess — real per-SKU GMV comes from the videos rows.
    window_gmv: 0,
    slug: slugify(p.productName || p.productId),
  });

  const listNames = () =>
    catalogue.map((p) => `${p.productName} (id=${p.productId})`).join("\n  - ");

  if (scope) {
    const needle = (scope.name_match ?? scope.name ?? "").trim();
    if (!needle) {
      throw new Error(
        `product scope has no cruva_product_id, name_match, or name — cannot resolve.\n` +
          `This shop sells:\n  - ${listNames()}`,
      );
    }
    const matches = matchProducts(catalogue, needle);
    if (matches.length === 0) {
      throw new Error(
        `No product matched "${needle}".\nThis shop sells:\n  - ${listNames()}`,
      );
    }
    // Ambiguity is the caller's to resolve — never silently pick one.
    if (matches.length > 1) {
      throw new Error(
        `"${needle}" matched ${matches.length} products — be specific (or set ` +
          `product.cruva_product_id):\n  - ` +
          matches.map((p) => `${p.productName} (id=${p.productId})`).join("\n  - "),
      );
    }
    args.log(`Scoped to "${matches[0]!.productName}" (id=${matches[0]!.productId})`);
    return { resolved: [toResolved(matches[0]!, 1)], rawRanking: [] };
  }

  // No scope: fall back to catalogue order by units_sold as a COARSE proxy, and say so.
  // This path exists for shop-wide runs; a creative brief should always name its SKU.
  const topN = args.calibration.top_products;
  args.log(
    `No product scope — taking the top ${topN} by units_sold from the catalogue. ` +
      `NOTE: units_sold is lifetime, not window GMV; name a product for an exact run.`,
  );
  const ranked = [...catalogue].sort((a, b) => b.unitsSold - a.unitsSold).slice(0, topN);
  return { resolved: ranked.map((p, i) => toResolved(p, i + 1)), rawRanking: [] };
}

// --------------------------------------------------------------------------- //
// Anthropic Claude (DNA extractor)
// --------------------------------------------------------------------------- //

const ANTHROPIC_BASE = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
const ANTHROPIC_MAX_TOKENS = 8_000;

async function callClaudeForDna(args: {
  apiKey: string;
  model: string;
  system: string;
  user: string;
}): Promise<{ raw: unknown; rawText: string; usage: unknown }> {
  const res = await fetch(ANTHROPIC_BASE, {
    method: "POST",
    headers: {
      "x-api-key": args.apiKey,
      "anthropic-version": ANTHROPIC_VERSION,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: args.model,
      max_tokens: ANTHROPIC_MAX_TOKENS,
      system: args.system,
      messages: [{ role: "user", content: args.user }],
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Anthropic ${args.model} → HTTP ${res.status}: ${text.slice(0, 500)}`);
  }
  const json = JSON.parse(text) as {
    content: Array<{ type: string; text?: string }>;
    usage: unknown;
  };
  const out = json.content.find((c) => c.type === "text" && c.text)?.text ?? "";
  // Claude sometimes wraps JSON in ```json ... ``` despite instructions.
  const stripped = out.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  return { raw: JSON.parse(stripped), rawText: stripped, usage: json.usage };
}

// --------------------------------------------------------------------------- //
// Per-product pipeline
// --------------------------------------------------------------------------- //

interface ProcessProductArgs {
  product: ResolvedProduct;
  brand: DnaBrand;
  cfg: DnaCalibration;
  windowDays: number;
  dryRun: boolean;
  noVisual: boolean;
  cruvaApiKey: string;
  geminiApiKey: string | null;
  anthropicApiKey: string | null;
  deliverablesDir: string;
  dataVideosDir: string;
  now: Date;
  write: boolean;
  log: (m: string) => void;
}

async function processProduct(args: ProcessProductArgs): Promise<ProcessProductResult> {
  const { log } = args;
  const productDir = join(args.deliverablesDir, args.product.slug);
  if (args.write) ensureDir(productDir);
  const errors: string[] = [];

  // 1. Pull top videos.
  log(`  [${args.product.rank}] ${args.product.name} (id=${args.product.id})`);
  log(`      Pulling top ${args.cfg.top_videos_per_product} videos for this SKU...`);
  // Cruva ignores the product filter, so this pages and matches client-side.
  const pull = await fetchVideosForProduct({
    apiKey: args.cruvaApiKey,
    shopId: args.brand.cruva_shop_id,
    productId: args.product.id,
    windowDays: args.windowDays,
    want: args.cfg.top_videos_per_product,
    metric: args.cfg.metric,
    now: args.now,
    log,
  });
  const videos = pull.videos;
  // Video COUNT is not video CONTENT. Cruva often returns rows with an empty
  // transcript and no hooks; with the visual pass off, such a row contributes almost
  // nothing to the teardown. Counting only rows makes a hollow pull look healthy.
  const usable = videos.filter(
    (v) =>
      (v.enrichment.transcript ?? "").trim().length > 0 ||
      (v.enrichment.hooks ?? []).length > 0,
  ).length;
  if (videos.length > 0 && usable * 2 < videos.length) {
    errors.push(
      `Thin CONTENT: only ${usable}/${videos.length} videos carry a transcript or scored ` +
        `hooks — the rest are metrics-only rows. ` +
        (args.geminiApiKey
          ? "The Gemini visual pass is the main signal for this run."
          : "With no visual pass, the teardown rests on titles alone — set GEMINI_API_KEY " +
            "or treat the output as indicative only."),
    );
  }
  log(`      → ${usable}/${videos.length} videos have transcript or hooks`);

  if (pull.short) {
    // Surfaced, never swallowed: a thin teardown reads identically to a full one.
    errors.push(
      `Only ${videos.length} of ${args.cfg.top_videos_per_product} requested videos exist ` +
        `for this SKU in the last ${args.windowDays}d (scanned ${pull.scanned} rows). ` +
        `The teardown is based on ${videos.length} video(s) — widen --window or lower the count.`,
    );
  }
  if (args.write) {
    await writeFile(join(productDir, "videos.json"), JSON.stringify({
      product: args.product,
      fetched_at: args.now.toISOString(),
      requested: args.cfg.top_videos_per_product,
      returned: videos.length,
      rows_scanned: pull.scanned,
      pages_read: pull.pagesRead,
      short: pull.short,
      videos,
    }, null, 2));
  }

  if (videos.length === 0) {
    return { product: args.product, cruvaCount: 0, analyzedCount: 0, dna: null, analyzed: [], productDir, errors };
  }

  // 2. Per-video Gemini visual analysis (skip on --no-visual / --dry-run).
  const analyzed: AnalyzedVideoLite[] = [];
  const uploadedFiles: GeminiFile[] = [];
  if (!args.noVisual && !args.dryRun && args.geminiApiKey) {
    ensureDir(args.dataVideosDir);
    for (let i = 0; i < videos.length; i++) {
      const v = videos[i];
      if (!v) continue;
      const rank = i + 1;
      log(`      [${rank}/${videos.length}] @${v.creatorHandle || "unknown"} (id=${v.videoId})`);
      try {
        const dl = await downloadVideo({
          videoId: v.videoId,
          mp4Url: v.mp4Url,
          tiktokUrl: v.tiktokUrl,
          destDir: args.dataVideosDir,
        });
        log(`        downloaded ${dl.bytes} bytes via ${dl.source}`);
        const file = await uploadVideo({
          apiKey: args.geminiApiKey,
          filePath: dl.filePath,
          displayName: `${v.videoId}.mp4`,
        });
        uploadedFiles.push(file);
        log(`        uploaded to Gemini: ${file.name}`);
        const raw = await analyzeVideo({
          apiKey: args.geminiApiKey,
          model: args.cfg.gemini_model,
          fileUri: file.uri,
          mimeType: file.mimeType || "video/mp4",
          systemInstruction: VISUAL_SYSTEM,
          userPrompt: buildVisualUserPrompt({
            brand: args.brand.brand,
            brandContext: args.cfg.brand_context,
            video: v,
          }),
          responseSchema: topVideoAnalysisSchema,
        });
        const analysis = parseAnalysis(raw);
        analyzed.push({ rank, video: v, analysis, error: null });
        log(`        analyzed: visual hook ${analysis.visual_hook.hook_score}/10`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        log(`        ERROR: ${msg}`);
        analyzed.push({ rank, video: v, analysis: null, error: msg });
        errors.push(`#${rank}: ${msg}`);
      }
    }
  } else {
    // No-visual / dry-run: still produce AnalyzedVideoLite entries so the DNA
    // extractor and the report can run on Cruva insights alone.
    const reason = args.dryRun
      ? "dry-run"
      : args.noVisual
      ? "no-visual flag"
      : "no GEMINI_API_KEY";
    for (let i = 0; i < videos.length; i++) {
      const v = videos[i];
      if (!v) continue;
      analyzed.push({ rank: i + 1, video: v, analysis: null, error: reason });
    }
  }

  if (args.write) {
    await writeFile(join(productDir, "analyses.json"), JSON.stringify({
      product: args.product,
      generated_at: args.now.toISOString(),
      gemini_model: args.noVisual || args.dryRun ? null : args.cfg.gemini_model,
      videos: analyzed.map((a) => ({
        rank: a.rank,
        video: a.video,
        analysis: a.analysis,
        error: a.error,
      })),
    }, null, 2));
  }

  // 3. DNA extractor (skip on --dry-run, or in keyless mode where the in-session
  //    Claude does the rollup inline as part of answering merge-request.md).
  let dna: WinningDna | null = null;
  if (!args.dryRun && !args.anthropicApiKey) {
    log("      DNA rollup deferred to the in-session merge (no Anthropic key).");
  }
  if (!args.dryRun && args.anthropicApiKey) {
    log(`      Calling Claude (${args.cfg.anthropic_model}) for DNA rollup...`);
    try {
      const userPrompt = buildDnaUserPrompt({
        brand: args.brand.brand,
        brandContext: args.cfg.brand_context,
        voiceNotes: args.cfg.voice_notes,
        product: {
          id: args.product.id,
          name: args.product.name,
          rank: args.product.rank,
          window_gmv: args.product.window_gmv,
        },
        videos: analyzed,
      });
      const sys = `${DNA_SYSTEM_PROMPT}\n\n${DNA_SCHEMA_DESCRIPTION}`;
      const { raw } = await callClaudeForDna({
        apiKey: args.anthropicApiKey,
        model: args.cfg.anthropic_model,
        system: sys,
        user: userPrompt,
      });
      dna = parseWinningDna(raw);
      log(`      ✓ DNA: ${dna.winning_hooks.length} hooks, ${dna.hero_claims.length} hero claims, ${dna.what_is_working.length} working, ${dna.what_is_not_working.length} not-working`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log(`      ERROR (DNA): ${msg}`);
      errors.push(`dna: ${msg}`);
    }
  }

  if (args.write && dna) {
    await writeFile(join(productDir, "dna.json"), JSON.stringify(dna, null, 2));
  }

  // 4. Render report.md.
  if (args.write) {
    const report = renderProductReport({
      brand: args.brand,
      cfg: args.cfg,
      windowDays: args.windowDays,
      noVisual: args.noVisual,
      dryRun: args.dryRun,
      product: args.product,
      analyzed,
      dna,
      generatedAt: args.now.toISOString(),
    });
    await writeFile(join(productDir, "report.md"), report);
  }

  // 5. Clean up Gemini files.
  if (args.geminiApiKey) {
    for (const f of uploadedFiles) {
      try {
        await deleteFile({ apiKey: args.geminiApiKey, name: f.name });
      } catch (err) {
        log(`      WARN: failed to delete ${f.name}: ${(err as Error).message}`);
      }
    }
  }

  return {
    product: args.product,
    cruvaCount: videos.length,
    analyzedCount: analyzed.filter((a) => a.analysis !== null).length,
    dna,
    analyzed,
    productDir,
    errors,
  };
}

// --------------------------------------------------------------------------- //
// Orchestrator
// --------------------------------------------------------------------------- //

export async function runDna(opts: DnaRunOptions): Promise<DnaRunResult> {
  const log = opts.log ?? (() => {});
  const windowDays = opts.windowDays ?? opts.calibration.window_days;
  if (opts.write) ensureDir(opts.deliverablesDir);

  const { resolved, rawRanking } = await resolveProducts({
    product: opts.product,
    windowDays,
    calibration: opts.calibration,
    brand: opts.brand,
    cruvaApiKey: opts.cruvaApiKey,
    now: opts.now,
    log,
  });
  log(`Products to analyze: ${resolved.length}`);
  for (const p of resolved) log(`  #${p.rank} ${p.name} (id=${p.id}) → ${p.slug}`);

  if (opts.write && rawRanking.length) {
    await writeFile(
      join(opts.deliverablesDir, "products-ranking.json"),
      JSON.stringify({
        fetched_at: opts.now.toISOString(),
        window_days: windowDays,
        metric: opts.calibration.metric,
        ranking: rawRanking,
      }, null, 2),
    );
  }

  const results: ProcessProductResult[] = [];
  for (const product of resolved) {
    log(`--- Product #${product.rank}: ${product.name} ---`);
    try {
      const res = await processProduct({
        product,
        brand: opts.brand,
        cfg: opts.calibration,
        windowDays,
        dryRun: opts.dryRun,
        noVisual: opts.noVisual,
        cruvaApiKey: opts.cruvaApiKey,
        geminiApiKey: opts.geminiApiKey,
        anthropicApiKey: opts.anthropicApiKey,
        deliverablesDir: opts.deliverablesDir,
        dataVideosDir: opts.dataVideosDir,
        now: opts.now,
        write: opts.write,
        log,
      });
      results.push(res);
      log(`    → ${res.analyzedCount}/${res.cruvaCount} visual-analyzed${res.dna ? ", DNA OK" : ", no DNA"}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log(`    FATAL: ${msg}`);
      results.push({
        product, cruvaCount: 0, analyzedCount: 0, dna: null, analyzed: [],
        productDir: join(opts.deliverablesDir, product.slug),
        errors: [msg],
      });
    }
  }

  if (opts.write) {
    const summary = renderSummary({
      brand: opts.brand,
      windowDays,
      results,
      rawRanking,
      generatedAt: opts.now.toISOString(),
    });
    await writeFile(join(opts.deliverablesDir, "summary.md"), summary);
  }

  return { results, rawRanking, windowDays };
}

// --------------------------------------------------------------------------- //
// Rendering — per-product report
// --------------------------------------------------------------------------- //

interface RenderProductReportArgs {
  brand: DnaBrand;
  cfg: DnaCalibration;
  windowDays: number;
  noVisual: boolean;
  dryRun: boolean;
  product: ResolvedProduct;
  analyzed: AnalyzedVideoLite[];
  dna: WinningDna | null;
  generatedAt: string;
}

function renderProductReport(args: RenderProductReportArgs): string {
  const lines: string[] = [];
  lines.push(`# ${args.product.name} — Winning Script DNA`);
  lines.push("");
  lines.push(`- Brand: ${args.brand.brand}`);
  lines.push(`- Product rank (shop-wide): #${args.product.rank}`);
  lines.push(`- Window: last ${args.windowDays} days`);
  lines.push(`- Ranking metric: ${args.cfg.metric}`);
  lines.push(`- Videos analyzed: ${args.analyzed.length}`);
  lines.push(`- Generated: ${args.generatedAt}`);
  lines.push(`- Gemini model: ${args.noVisual || args.dryRun ? "—" : args.cfg.gemini_model}`);
  lines.push(`- Claude model: ${args.dryRun ? "—" : args.cfg.anthropic_model}`);
  lines.push("");

  if (args.dna) {
    lines.push("## What's working");
    lines.push("");
    for (const w of args.dna.what_is_working) lines.push(`- ${w}`);
    lines.push("");
    lines.push("## What's NOT working");
    lines.push("");
    for (const w of args.dna.what_is_not_working) lines.push(`- ${w}`);
    lines.push("");
    lines.push("## Winning hooks");
    lines.push("");
    for (const h of args.dna.winning_hooks) {
      lines.push(`### ${h.pattern}  _(${h.frequency} videos${
        h.avg_cruva_hook_score !== null ? `, Cruva avg ${h.avg_cruva_hook_score.toFixed(1)}` : ""
      })_`);
      lines.push("");
      lines.push(`_Why it works:_ ${h.why_it_works}`);
      lines.push("");
      if (h.examples.length) {
        lines.push(`Examples:`);
        for (const e of h.examples) lines.push(`  - "${e}"`);
        lines.push("");
      }
    }
    lines.push("## Hero claims");
    lines.push("");
    for (const c of args.dna.hero_claims) {
      lines.push(`- **${c.claim}** _(${c.evidence_count} videos · evidence: ${c.dominant_demo_style} · ranks: ${c.videos.join(", ")})_`);
    }
    lines.push("");
    lines.push("## Format recipe");
    lines.push("");
    const fr = args.dna.format_recipe;
    lines.push(`- Structure: ${fr.dominant_structure}`);
    lines.push(`- Pacing: ${fr.avg_pacing_cuts_per_sec.toFixed(2)} cuts/sec`);
    lines.push(`- Duration: ~${fr.avg_duration_sec.toFixed(0)}s`);
    lines.push(`- CTA placement: ${fr.dominant_cta_placement}`);
    lines.push(`- Audio: ${fr.dominant_audio_type}`);
    lines.push(`- Lighting: ${fr.dominant_lighting}`);
    lines.push(`- Overlay style: ${fr.overlay_style_notes}`);
    lines.push("");
    lines.push("## Creator archetypes");
    lines.push("");
    for (const a of args.dna.creator_archetype) {
      lines.push(`- **${a.label}** (${a.count}) — ${a.examples.map((h) => "@" + h).join(", ")}`);
    }
    lines.push("");
    lines.push("## Outliers (clones & cautions)");
    lines.push("");
    for (const o of args.dna.outliers) {
      lines.push(`- **#${o.video_rank} @${o.creator_handle}** — ${o.observation}`);
    }
    lines.push("");
    if (args.dna.risk_flags.length) {
      lines.push("## Risk flags");
      lines.push("");
      for (const r of args.dna.risk_flags) {
        lines.push(`- **${r.type}** (ranks ${r.videos.join(", ")}) — ${r.detail}`);
      }
      lines.push("");
    }
  } else {
    lines.push("_DNA rollup was skipped (dry-run, missing key, or extractor error). See `videos.json` / `analyses.json` for raw data._");
    lines.push("");
  }

  lines.push("---");
  lines.push("");
  lines.push(`## Per-video breakdown`);
  lines.push("");
  for (const av of args.analyzed) {
    lines.push(renderVideoSection(av));
    lines.push("");
  }
  return lines.join("\n");
}

function renderVideoSection(av: AnalyzedVideoLite): string {
  const v = av.video;
  const e = v.enrichment;
  const head = `### #${av.rank} — @${v.creatorHandle || "unknown"} — $${formatNumber(v.gmv)} GMV (${formatNumber(v.views)} views)`;

  const cruva: string[] = [
    "**Cruva analytics**",
    "",
    `**Watch:** ${v.tiktokUrl ?? "n/a"}  `,
    `**Posted:** ${v.postedAt ?? "unknown"}  `,
    `**Products tagged:** ${v.productIds.length ? v.productIds.join(", ") : "none surfaced"}`,
    "",
    renderPerf(e.perf),
    "",
    `**Title:** ${e.title ?? "_(none)_"}`,
    "",
    `**Overview:** ${e.contentOverview ?? "_(none)_"}`,
    "",
    "**Cruva-scored spoken hooks:**",
    renderHooks(e.hooks),
    "",
    "**Cruva transcript:**",
    e.transcript ? blockquote(e.transcript) : "  - _(none)_",
  ];

  if (av.error || !av.analysis) {
    cruva.push("", "**Gemini visual analysis**", "", `_Skipped or failed: ${av.error ?? "no analysis"}_`);
    return [head, "", ...cruva].join("\n");
  }

  const a = av.analysis;
  const selling = a.selling_points.map((p) => `  - **${p.claim}** _(${p.evidence_shown}, ${p.timestamp_range})_`).join("\n");
  const formula = a.replicable_formula.map((f) => `  - ${f}`).join("\n");
  const timeline = a.scene_timeline.map((s) => `  - ${s.start_sec.toFixed(0)}-${s.end_sec.toFixed(0)}s: ${s.description}`).join("\n");
  const overlays = a.text_overlays.length
    ? a.text_overlays.map((o) => `  - ${o.start_sec.toFixed(1)}-${o.end_sec.toFixed(1)}s [${o.position}]: "${o.text}"`).join("\n")
    : "  - _(no overlays)_";
  const risks = a.risk_flags.length
    ? a.risk_flags.map((r) => `  - **${r.type}:** ${r.detail}`).join("\n")
    : "  - none";

  const gemini: string[] = [
    "**Gemini visual analysis**",
    "",
    `**Visual hook (0-3s):** ${a.visual_hook.visual_technique}  `,
    `→ driver: ${a.visual_hook.emotional_driver} · score ${a.visual_hook.hook_score}/10 (${a.visual_hook.hook_score_rationale})`,
    "",
    "**Selling points (visually confirmed):**",
    selling || "  - _(none)_",
    "",
    `**Lighting:** ${a.lighting.setup} key from ${a.lighting.key_direction}, ${a.lighting.color_temp} temp, ${a.lighting.contrast} contrast. ${a.lighting.exposure_notes}  `,
    `_Replicate with:_ ${a.lighting.replicability_notes}`,
    "",
    `**Format:** ${a.content_format.structure}, ${a.content_format.pacing_cuts_per_sec.toFixed(1)} cuts/sec, ~${a.content_format.approx_duration_sec.toFixed(0)}s · CTA ${a.content_format.cta_placement} · audio ${a.content_format.audio_type} · overlay: ${a.content_format.text_overlay_style}`,
    "",
    "**Scene timeline:**",
    timeline,
    "",
    "**Text overlays (verbatim):**",
    overlays,
    "",
    "**Replicable formula:**",
    formula,
    "",
    "**Risk flags:**",
    risks,
  ];

  return [head, "", ...cruva, "", ...gemini].join("\n");
}

function renderPerf(p: CruvaVideoPerf): string {
  const cells: string[] = [
    `GMV $${formatNumber(p.gmv)}`,
    `${formatNumber(p.views)} views`,
  ];
  if (p.unitsSold !== null) cells.push(`${formatNumber(p.unitsSold)} units`);
  if (p.conversionRate !== null) cells.push(`CVR ${p.conversionRate.toFixed(3)}%`);
  if (p.avgOrderValue !== null) cells.push(`AOV $${p.avgOrderValue.toFixed(2)}`);
  if (p.engagementRate !== null) cells.push(`ER ${p.engagementRate.toFixed(2)}%`);
  if (p.avgGmvPerView !== null) cells.push(`$/view $${p.avgGmvPerView.toFixed(3)}`);
  if (p.likes !== null) cells.push(`${formatNumber(p.likes)} likes`);
  if (p.comments !== null) cells.push(`${formatNumber(p.comments)} comments`);
  if (p.commission !== null) cells.push(`commission $${formatNumber(p.commission)}`);
  return `**Perf (window):** ${cells.join(" · ")}`;
}

function renderHooks(hooks: CruvaHook[]): string {
  if (!hooks.length) return "  - _(none surfaced)_";
  return hooks
    .map((h) => {
      const score = h.score === null ? "?" : h.score.toString();
      const why = h.explanation ? ` — ${h.explanation}` : "";
      return `  - [${score}] "${h.text}"${why}`;
    })
    .join("\n");
}

function blockquote(text: string): string {
  return text.trim().split("\n").map((l) => `> ${l}`).join("\n");
}

// --------------------------------------------------------------------------- //
// Rendering — cross-product summary
// --------------------------------------------------------------------------- //

export function renderSummary(args: {
  brand: DnaBrand;
  windowDays: number;
  results: ProcessProductResult[];
  rawRanking: CruvaProductRow[];
  generatedAt: string;
}): string {
  const lines: string[] = [];
  lines.push(`# ${args.brand.brand} — Winning DNA portfolio summary`);
  lines.push("");
  lines.push(`- Window: last ${args.windowDays} days`);
  lines.push(`- Products analyzed: ${args.results.length}`);
  lines.push(`- Generated: ${args.generatedAt}`);
  lines.push("");

  lines.push("## Products in scope");
  lines.push("");
  lines.push("| Rank | Product | Window GMV | Videos | Per-product report |");
  lines.push("| ---- | ------- | ---------- | ------ | ------------------ |");
  for (const r of args.results) {
    lines.push(`| #${r.product.rank} | ${r.product.name} | $${formatNumber(r.product.window_gmv)} | ${r.cruvaCount} | \`${r.product.slug}/report.md\` |`);
  }
  lines.push("");

  // Cross-product pattern roll-up — naive frequency mash across DNA outputs.
  const allHooks = new Map<string, number>();
  const allClaims = new Map<string, number>();
  const allArchetypes = new Map<string, number>();
  for (const r of args.results) {
    if (!r.dna) continue;
    for (const h of r.dna.winning_hooks) {
      allHooks.set(h.pattern, (allHooks.get(h.pattern) ?? 0) + h.frequency);
    }
    for (const c of r.dna.hero_claims) {
      allClaims.set(c.claim, (allClaims.get(c.claim) ?? 0) + c.evidence_count);
    }
    for (const a of r.dna.creator_archetype) {
      allArchetypes.set(a.label, (allArchetypes.get(a.label) ?? 0) + a.count);
    }
  }
  const topPairs = (m: Map<string, number>, n: number) =>
    [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);

  if (allHooks.size) {
    lines.push("## Hooks recurring across products");
    lines.push("");
    for (const [k, v] of topPairs(allHooks, 8)) lines.push(`- ${k} _(${v})_`);
    lines.push("");
  }
  if (allClaims.size) {
    lines.push("## Hero claims recurring across products");
    lines.push("");
    for (const [k, v] of topPairs(allClaims, 8)) lines.push(`- ${k} _(${v})_`);
    lines.push("");
  }
  if (allArchetypes.size) {
    lines.push("## Creator archetypes recurring across products");
    lines.push("");
    for (const [k, v] of topPairs(allArchetypes, 8)) lines.push(`- ${k} _(${v})_`);
    lines.push("");
  }
  if (args.rawRanking.length) {
    lines.push("## Top-product ranking (raw)");
    lines.push("");
    lines.push("| Rank | Product | GMV | Units | Affiliate GMV | Video GMV |");
    lines.push("| ---- | ------- | --- | ----- | ------------- | --------- |");
    for (let i = 0; i < Math.min(args.rawRanking.length, 15); i++) {
      const r = args.rawRanking[i]!;
      lines.push(
        `| #${i + 1} | ${r.productName ?? r.productId} | $${formatNumber(r.gmv)} | ${
          r.units !== null ? formatNumber(r.units) : "—"
        } | ${r.affiliateGmv !== null ? "$" + formatNumber(r.affiliateGmv) : "—"} | ${
          r.videoGmv !== null ? "$" + formatNumber(r.videoGmv) : "—"
        } |`,
      );
    }
    lines.push("");
  }
  return lines.join("\n");
}
