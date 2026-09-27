#!/usr/bin/env bun
/**
 * creative-brief.ts — the whole creative-brief pipeline in one run.
 *
 * Self-contained: every leg lives beside this file under `lib/` (genericized from
 * the AI-CMO source of truth). Clone this skill folder and it runs — nothing points
 * at an external repo.
 *
 *   Leg 1  DNA        Cruva top products/videos -> mp4 download (direct
 *                     or yt-dlp) -> Gemini per-video visual teardown ->
 *                     Claude Winning-DNA rollup                       -> dna/<product>/dna.json
 *   Leg 1b BASELINE   optional cross-shop /intelligence rows          -> baseline.json
 *   Leg 2  MERGE      Claude turns the DNA into the render's input    -> brief-data.json
 *   Leg 3  RENDER     the brief HTML — driven by SKILL.md through
 *                     scripts/render-brief.ts, not by this engine.
 *
 * There is no research API and no key for one. Market context instead arrives as
 * `research-notes.md` — a cited markdown file Claude writes in-session with its own
 * web search (see SKILL.md step 2). The engine just consumes it if present.
 *
 * Flat client layout. Run from the client working dir (e.g. clients/<client>/):
 *   bun <engine>/creative-brief.ts --config configs/creative-brief.json
 *
 * Reads  <deliverables>/<product_slug>-<YYYY-MM-DD>/research-notes.md  (optional, from
 *         the skill's web-search step; override with --research-notes <path>)
 * Writes  <deliverables>/<product_slug>-<YYYY-MM-DD>/   (--deliverables sets the root;
 *          pass clients/<client>/deliverables when running from the repo root)
 *           { dna/, baseline.json?, brief-data.json }
 *
 * Env:  CRUVA_API_KEY (required), GEMINI_API_KEY (optional), ANTHROPIC_API_KEY (OPTIONAL)
 *   Override var names with --cruva-key-env / --anthropic-key-env
 *   (--api-key-env is an alias for --cruva-key-env, matching the DNA engine it absorbed).
 *
 * KEYLESS MODE: with no ANTHROPIC_API_KEY the engine still fetches and analyses
 * everything, then writes `merge-request.md` — the full merge prompt with every input
 * inlined — instead of calling the API. The in-session Claude answers it and writes
 * brief-data.json. Same brief, no API key, no spend. See SKILL.md step 3b.
 *
 * Flags: --config <path>  --product <name-match>  --window N  --research-notes <path>
 *        --date <YYYY-MM-DD>  --refresh  --no-visual  --no-research  --dry-run
 *
 * Posture: READ-ONLY. Cruva reads are standard-tier /timeseries/* only; the optional
 * baseline uses /intelligence/* (reachable on this key) and degrades on a 403. No DMs,
 * no sample actions, no automation toggles. Writes local files only.
 */

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { attachThumbs } from "./lib/video-thumbs.ts";
import { join } from "node:path";

import { fetchTopVideos } from "./lib/cruva-videos.ts";
import {
  buildBriefData,
  buildMergePrompt,
  buildWinnerCards,
  MERGE_SYSTEM_PROMPT,
  type BuildBriefParams,
} from "./lib/brief-data.ts";
import {
  runDna,
  DEFAULT_CALIBRATION,
  type DnaBrand,
  type DnaCalibration,
  type ProcessProductResult,
  type ProductScope,
} from "./lib/pipeline.ts";

function arg(name: string): string | undefined {
  const i = Bun.argv.indexOf(`--${name}`);
  return i >= 0 ? Bun.argv[i + 1] : undefined;
}
function flag(name: string): boolean {
  return Bun.argv.includes(`--${name}`);
}
async function loadJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, "utf8")) as T;
}
function optEnv(name: string): string | null {
  const v = Bun.env[name];
  return v && v.length > 0 ? v : null;
}
function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

interface CreativeBriefConfig {
  // Identity
  brand: string;
  url?: string;
  default_region?: string;
  // The product this brief is for
  product_slug: string;
  product_name: string;
  product_url?: string;
  positioning_hypothesis?: string;
  // Leg 1 — DNA (the measured spine)
  cruva_shop_id?: string;
  /** Narrows the DNA to this SKU. Defaults to a name-match on product_name. */
  product?: ProductScope;
  calibration?: Partial<DnaCalibration>;
  /** Optional path to the cited web-search notes; defaults to <outDir>/research-notes.md. */
  research_notes?: string;
  // Leg 1b — optional cross-shop baseline
  cruva_brand_id?: string;
  baseline_window_days?: number;
  baseline_top_videos?: number;
}

/**
 * Optional cross-shop baseline: top brand videos from /intelligence/*. This account's
 * key CAN reach those routes (probed 2026-09-04), so set `cruva_brand_id` in the config
 * and this runs. Returns null (and warns) when unconfigured, or on a 403 — which would
 * mean the key lost intelligence access, not that the shop is on the wrong plan.
 * Supplementary either way: the DNA leg is the real performance read.
 */
async function maybeBaseline(
  cfg: CreativeBriefConfig,
  outDir: string,
  refresh: boolean,
): Promise<unknown | null> {
  const baselinePath = join(outDir, "baseline.json");
  if (!refresh && existsSync(baselinePath)) {
    console.log("Found cached baseline.json — reusing.");
    return loadJson<unknown>(baselinePath);
  }
  if (!cfg.cruva_brand_id || !cfg.cruva_shop_id) return null;

  const keyEnv = arg("cruva-key-env") ?? arg("api-key-env") ?? "CRUVA_API_KEY";
  const apiKey = Bun.env[keyEnv];
  if (!apiKey) return null;

  try {
    const r = await fetchTopVideos({
      type: "brand",
      id: cfg.cruva_brand_id,
      shopId: cfg.cruva_shop_id,
      apiKey,
      windowDays: cfg.baseline_window_days ?? 60,
      top: cfg.baseline_top_videos ?? 10,
    });
    const baseline = {
      fetched_at: new Date().toISOString(),
      type: "brand",
      brand_id: cfg.cruva_brand_id,
      window_days: cfg.baseline_window_days ?? 60,
      date_from: r.dateFrom,
      date_to: r.dateTo,
      total_returned: r.totalReturned,
      top_videos: r.videos,
    };
    await mkdir(outDir, { recursive: true });
    await writeFile(baselinePath, JSON.stringify(baseline, null, 2));
    console.log(`OK: cross-shop baseline saved -> ${baselinePath} (top=${r.videos.length})`);
    return baseline;
  } catch (err) {
    console.warn(
      `NOTE: cross-shop baseline skipped (${err instanceof Error ? err.message : String(err)}). ` +
        "Not fatal — the DNA leg is the performance read. If this is a 403, the key lost " +
        "/intelligence/* access it had on 2026-09-04; check with cruva-probe.",
    );
    return null;
  }
}

/**
 * Pick the DNA result this brief is about. With a scoped run there is one result;
 * with an auto-picked run, prefer the product whose name matches the config, else
 * fall back to the top-ranked product that actually produced a rollup.
 */
function pickProductResult(
  results: ProcessProductResult[],
  productName: string,
): ProcessProductResult | null {
  if (results.length === 0) return null;
  const needle = productName.toLowerCase();
  const byName = results.find((r) => r.product.name.toLowerCase().includes(needle));
  if (byName) return byName;
  return results.find((r) => r.dna) ?? results[0] ?? null;
}

async function main(): Promise<void> {
  const configPath = arg("config") ?? "configs/creative-brief.json";
  if (!existsSync(configPath)) {
    throw new Error(
      `No config at ${configPath} — copy config.example.json to configs/creative-brief.json and fill it in.`,
    );
  }
  const cfg = await loadJson<CreativeBriefConfig>(configPath);
  if (!cfg.product_slug || !cfg.product_name) {
    throw new Error(`${configPath} must set product_slug and product_name.`);
  }

  const dryRun = flag("dry-run");
  const noVisual = flag("no-visual");
  const noResearch = flag("no-research");
  const refresh = flag("refresh");

  const date = arg("date") ?? todayIso();
  // LOCAL PATCH (2026-09-04): --deliverables lets a run from the repo root write into
  // the client's own folder. Previously the output path was cwd-relative with no way
  // to redirect it, so following README's "run from the repo root" advice dropped a
  // client's videos and draft brief into a repo-root deliverables/ — outside
  // clients/*/deliverables/, and so outside what .gitignore covered. Backport candidate.
  const outRoot = arg("deliverables") ?? "deliverables";
  const outDir = join(outRoot, `${cfg.product_slug}-${date}`);

  // --- Keys. Only the Cruva key is mandatory; the rest degrade explicitly. ---
  const cruvaKeyEnv = arg("cruva-key-env") ?? arg("api-key-env") ?? "CRUVA_API_KEY";
  const cruvaApiKey = optEnv(cruvaKeyEnv);
  // OPTIONAL: absent -> keyless mode (emit merge-request.md for the in-session Claude).
  const anthropicApiKey = dryRun ? null : optEnv(arg("anthropic-key-env") ?? "ANTHROPIC_API_KEY");
  const geminiApiKey = dryRun || noVisual ? null : optEnv("GEMINI_API_KEY");

  // The teardown is the only grounding this engine has, so its inputs are required —
  // there is no research leg left to fall back to.
  const hasShop = Boolean(cfg.cruva_shop_id && !cfg.cruva_shop_id.startsWith("<"));
  if (!hasShop) {
    throw new Error(
      `${configPath} has no real cruva_shop_id. The video teardown is the only grounding this ` +
        "engine has — without it there is nothing to build a brief from.",
    );
  }
  if (hasShop && !cruvaApiKey) {
    throw new Error(`${cruvaKeyEnv} not set (put it in .env or pass --cruva-key-env <VAR>).`);
  }
  if (!anthropicApiKey && !dryRun) {
    console.log(
      "No ANTHROPIC_API_KEY — running KEYLESS: the engine will fetch and analyse everything, " +
        "then write merge-request.md for the in-session Claude to answer. This is a supported " +
        "mode, not a degraded one; the brief is identical.",
    );
  }
  if (!noVisual && !geminiApiKey && !dryRun) {
    console.warn(
      "WARN: GEMINI_API_KEY not set — the per-video visual pass will be skipped. " +
        "The brief's lighting/framing/pacing fields stay generic.",
    );
  }
  // --- Market context: the cited notes Claude wrote in-session (optional). ---
  // No API is called here — the skill does the searching and leaves the file behind.
  // Resolved BEFORE the teardown so a forgotten research step surfaces up front, not
  // after a long Gemini run.
  const notesPath = arg("research-notes") ?? cfg.research_notes ?? join(outDir, "research-notes.md");
  let researchNotes: string | null = null;
  if (!noResearch && existsSync(notesPath)) {
    researchNotes = (await readFile(notesPath, "utf8")).trim() || null;
  }

  console.log(`Creative brief — ${cfg.brand} — ${cfg.product_name} — ${date}`);
  console.log(
    `Legs: dna=${hasShop ? "on" : "off"} · visual=${geminiApiKey ? "on" : "off"} · ` +
      `research=${researchNotes ? "on" : "off"} · ` +
      `merge=${anthropicApiKey ? "api" : "in-session (keyless)"}`,
  );
  if (noResearch) {
    console.log("Research notes: skipped (--no-research).");
  } else if (researchNotes) {
    console.log(`Research notes: ${notesPath} (${researchNotes.length} chars).`);
  } else {
    console.warn(
      `WARN: no research notes at ${notesPath} — the brief will carry NO market context ` +
        "(no competitor comparisons, category stats, or review counts). Run the skill's " +
        "web-search step first if you want positioning/objection depth.",
    );
  }
  console.log("");

  // --- Leg 1 — the Winning-DNA teardown (the measured spine). ---
  let dnaResult: ProcessProductResult | null = null;
  let visualPresent = false;
  if (hasShop && cruvaApiKey) {
    const brand: DnaBrand = { brand: cfg.brand, cruva_shop_id: cfg.cruva_shop_id! };
    const calibration: DnaCalibration = { ...DEFAULT_CALIBRATION, ...(cfg.calibration ?? {}) };
    const windowDays = arg("window") ? Number(arg("window")) : calibration.window_days;

    // Scope to THIS product — a creative brief is per-SKU, so never auto-pick a
    // different top seller. --product overrides; else the config scope; else the
    // product_name as a name-match.
    const productArg = arg("product");
    const product: ProductScope = productArg
      ? { name: productArg, name_match: productArg }
      : cfg.product ?? { name: cfg.product_name, name_match: cfg.product_name };

    const { results } = await runDna({
      brand,
      calibration,
      cruvaApiKey,
      anthropicApiKey,
      geminiApiKey,
      product,
      dryRun,
      noVisual,
      deliverablesDir: join(process.cwd(), outDir, "dna"),
      dataVideosDir: join(process.cwd(), "data", "videos", `${cfg.product_slug}-${date}`),
      now: new Date(),
      windowDays,
      write: true,
      log: (m) => console.log(m),
    });

    dnaResult = pickProductResult(results, cfg.product_name);
    visualPresent = Boolean(dnaResult?.analyzed.some((a) => a.analysis));
    if (dnaResult) {
      console.log(
        `DNA: ${dnaResult.product.name} — ${dnaResult.cruvaCount} videos, ` +
          `${dnaResult.analyzedCount} analyzed, rollup=${dnaResult.dna ? "yes" : "no"}`,
      );
    } else {
      console.warn("WARN: the DNA leg produced no product result — continuing research-only.");
    }
  }

  // --- Leg 1b — optional cross-shop baseline. ---
  const baseline = dryRun ? null : await maybeBaseline(cfg, outDir, refresh);

  if (dryRun) {
    console.log("\nDRY-RUN: fetch legs only — no merge, no brief-data.json written.");
    return;
  }

  // In keyless mode the rollup is skipped by design, so require the raw winners instead.
  const haveGrounding = Boolean(dnaResult?.dna) || (dnaResult?.analyzed.length ?? 0) > 0;
  if (!haveGrounding) {
    throw new Error(
      "The teardown fetched no winners, and it is the measured spine of the brief. " +
        "Refusing to write a brief-data.json with nothing behind it — check the shop id, the " +
        "product name-match, and the window, then re-run.",
    );
  }

  // --- Leg 2 — merge into the render's input. ---
  const briefPath = join(outDir, "brief-data.json");
  if (!refresh && existsSync(briefPath)) {
    console.log(`OK (cache): ${briefPath} already exists. Pass --refresh to regenerate.`);
    return;
  }

  const mergeParams: BuildBriefParams = {
    brand: cfg.brand,
    region: cfg.default_region ?? "US",
    productName: cfg.product_name,
    productUrl: cfg.product_url,
    positioningHypothesis: cfg.positioning_hypothesis,
    dna: dnaResult?.dna ?? null,
    analyzed: dnaResult?.analyzed ?? [],
    baseline,
    researchNotes,
    visualPresent,
  };

  // --- Keyless merge: emit the request, let the in-session Claude answer it. ---
  if (!anthropicApiKey) {
    const requestPath = join(outDir, "merge-request.md");
    const winners = buildWinnerCards(mergeParams.analyzed);
    // Cover frames for the winner cards. Cruva's thumbnailUrl is null on every
    // row, so these come from TikTok's public oEmbed endpoint and are saved next
    // to the brief; the render inlines them offline. Failures leave the card
    // text-only rather than breaking the build.
    await mkdir(outDir, { recursive: true });
    await attachThumbs(winners, outDir);
    const scaffold = {
      generated_at: "<ISO timestamp — stamp when you write this file>",
      brand: cfg.brand,
      product_slug: cfg.product_slug,
      date,
      model: "in-session (no API key)",
      dna_present: Boolean(dnaResult?.dna) || mergeParams.analyzed.length > 0,
      research_present: Boolean(researchNotes),
      visual_analysis_present: visualPresent,
      baseline_present: Boolean(baseline),
      // Only cite dna.json when the rollup actually wrote one. In keyless mode the
      // rollup is deferred to this merge, so the file does not exist — pointing at it
      // would be a dangling provenance claim.
      dna_source: dnaResult?.dna
        ? join(outDir, "dna", dnaResult.product.slug, "dna.json")
        : null,
      dna_inputs_source: dnaResult
        ? join(outDir, "dna", dnaResult.product.slug, "videos.json")
        : null,
      research_notes_source: researchNotes ? notesPath : null,
      brief: "<the JSON object you produce from the prompt below>",
      winners,
    };

    await mkdir(outDir, { recursive: true });
    await writeFile(
      requestPath,
      [
        `# Merge request — ${cfg.brand} · ${cfg.product_name} · ${date}`,
        "",
        "No `ANTHROPIC_API_KEY` was set, so the engine did NOT call the API. Everything else ran:",
        "the winners are fetched, the visual pass is " +
          (visualPresent ? "done" : "skipped") +
          ", the research notes are " +
          (researchNotes ? "loaded" : "absent") +
          ".",
        "",
        ...(dnaResult?.errors.length
          ? [
              "",
              "## \u26a0\ufe0f Data-quality warnings from the pull — read before answering",
              "",
              ...dnaResult.errors.map((e) => `- ${e}`),
              "",
              "These are not fatal, but they bound what the brief may claim. Do not write a",
              "confident brief on thin inputs — say plainly what is thin, and leave fields generic",
              "rather than inventing specifics to fill them.",
            ]
          : []),
        "",
        "**What to do:** answer the prompt below yourself, then write the result to",
        "`brief-data.json` in this folder using the scaffold — drop your JSON object into",
        "`brief` verbatim and keep `winners` exactly as given (it is built from real Cruva rows,",
        "never model-generated). Then continue to the render step.",
        "",
        "## brief-data.json scaffold",
        "",
        "```json",
        JSON.stringify(scaffold, null, 2),
        "```",
        "",
        "## System prompt",
        "",
        "```",
        MERGE_SYSTEM_PROMPT,
        "```",
        "",
        "## User prompt",
        "",
        "```",
        buildMergePrompt(mergeParams),
        "```",
        "",
      ].join("\n"),
    );

    console.log("");
    console.log(`OK: no Anthropic key — merge request written -> ${requestPath}`);
    console.log(
      `Provenance: dna=${scaffold.dna_present} · visual=${visualPresent} · ` +
        `research=${Boolean(researchNotes)} · baseline=${Boolean(baseline)}`,
    );
    console.log(`Winners for the render: ${winners.length}`);
    console.log("");
    console.log("Next: answer merge-request.md in-session, write brief-data.json, then render.");
    return;
  }

  const result = await buildBriefData({ ...mergeParams, apiKey: anthropicApiKey });

  await mkdir(outDir, { recursive: true });
  const payload = {
    generated_at: new Date().toISOString(),
    brand: cfg.brand,
    product_slug: cfg.product_slug,
    date,
    model: result.model,
    // Provenance — the render reads these to decide what it may assert vs label.
    dna_present: result.dnaPresent,
    research_present: result.researchPresent,
    research_notes_source: result.researchPresent ? notesPath : null,
    visual_analysis_present: result.visualPresent,
    baseline_present: result.baselinePresent,
    dna_source: dnaResult ? join(outDir, "dna", dnaResult.product.slug, "dna.json") : null,
    anthropic_usage: result.usage,
    brief: result.brief,
    winners: result.winners,
  };
  await writeFile(briefPath, JSON.stringify(payload, null, 2));

  console.log("");
  console.log(
    `OK: brief-data saved -> ${briefPath} ` +
      `(in=${result.usage.input_tokens} out=${result.usage.output_tokens} tokens)`,
  );
  console.log(
    `Provenance: dna=${result.dnaPresent} · visual=${result.visualPresent} · ` +
      `research=${result.researchPresent} · baseline=${result.baselinePresent}`,
  );
  console.log(`Winners for the render: ${result.winners.length}`);
  console.log("");
  console.log("Next: render the brief (leg 3) — bun scripts/render-brief.ts <dir>. See the skill's Presentation section.");
}

if (import.meta.main) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
