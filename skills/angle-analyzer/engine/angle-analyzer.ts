#!/usr/bin/env bun
/**
 * /angle-analyzer: every affiliate video a client's shop has had since the config startDate,
 * analysed once (transcript, on-screen text, hook, selling points, creative idea, content type,
 * tone, one theme from the client's fixed list) and stored in the client's own content database.
 * When a month has a creative brief (clients/<client>/configs/briefs/<YYYY-MM>.json) each video of
 * that month also gets a verdict: which brief angle it follows, strong or partial, with evidence.
 * Merged from CAKES' content-analyzer (base) and CSC's angle-tracker (brief mode).
 *
 *   bun skills/angle-analyzer/engine/angle-analyzer.ts --client <slug> [--dry-run] [--limit N]
 *       [--since YYYY-MM-DD] [--metrics-only] [--rejudge] [--rewatch] [--out <dir>] [--config <file>]
 *
 *   --client SLUG   Required. Reads clients/<slug>/configs/angle-analyzer.json and briefs/, writes
 *                   clients/<slug>/data/angle-analyzer/ and clients/<slug>/deliverables/.
 *   --dry-run       Read Cruva and the database, write nothing to the database, call no model. Prints
 *                   what a live run would do and a cost estimate. Works without the database or
 *                   Gemini keys (assumes nothing is analysed yet). Still writes the local summary files.
 *   --limit N       Analyse at most N videos this run (also capped by config maxNewPerRun).
 *   --since DATE    Only videos posted on or after DATE (never earlier than the config startDate).
 *   --metrics-only  Refresh views, GMV and units for every tracked video; analyse nothing.
 *   --rejudge       Also send done videos back to pending when the prompt or theme list has changed
 *                   (a brief arriving or changing does this on every run). Re-judged from stored text.
 *   --rewatch       With --rejudge: watch the videos Gemini watched before.
 *
 * Exit codes: 0 finished · 1 error (or a lasting fault: the spend ledger unreachable, the run lock lost, charges left unrecorded)
 *             · 3 stopped early on the weekly spend cap, the Gemini quota or the run time budget `maxRunMinutes`
 *               (not a fault); the rest stay pending. run.json `result.stopKind` says which. A spend-cap stop with
 *               videos waiting also writes owner-alert.txt for the routine to DM.
 * Read-only on Cruva and TikTok. Writes only to the database named by the config's supabase env
 * vars, plus clients/<slug>/data/ and clients/<slug>/deliverables/ (both gitignored).
 */

import { mkdirSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join, resolve } from "node:path";
import { loadCruvaConfig, ymd } from "./lib/cruva/client.ts";
import { loadSupabaseConfig } from "./lib/db/supabase.ts";
import { canonicalTikTokUrl, downloadVideo } from "./lib/media/video-download.ts";
import { downloadWithFallback } from "./lib/media/tiktok-page.ts";
import { cruvaFetcher, cruvaSources } from "./lib/fetch.ts";
import { angleRollupCsv, buildAngleRollup, buildRollup, join as joinRows, rollupCsv, summaryMd, videosCsv } from "./lib/rollup.ts";
import { ownerAlert } from "./lib/owner-alert.ts";
import { checkThemes } from "./lib/prompt.ts";
import { engineCommit, writeRunRecord } from "./lib/run-record.ts";
import { DEFAULT_MAX_RUN_MINUTES, run, type Deps, type Opts } from "./lib/run.ts";
import { acquireLock } from "./lib/lock.ts";
import { fileLedger, isoWeekStart, seededLedger } from "./lib/spend.ts";
import { spendRecorder, type SpendRecorder } from "./lib/spend-recorder.ts";
import { memoryStore, supabaseStore, type RunFinish, type RunLock, type Store } from "./lib/store.ts";
import type { AnalyzerConfig } from "./lib/types.ts";

/** The shared database lock lapses 30 minutes after its last renewal (one renewal per finished video). */
const LOCK_TTL_MS = 30 * 60_000;

const ROOT = resolve(import.meta.dir, "../../..");

export interface Args extends Opts {
  client: string;
  out: string | null;
  config: string | null;
}

export function parseArgs(argv: string[]): Args {
  const a: Args = { client: "", dryRun: false, limit: null, since: null, metricsOnly: false, rejudge: false, rewatch: false, out: null, config: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]!;
    const v = () => {
      const x = argv[++i];
      if (!x) throw new Error(`${k} needs a value`);
      return x;
    };
    if (k === "--dry-run") a.dryRun = true;
    else if (k === "--metrics-only") a.metricsOnly = true;
    else if (k === "--rejudge") a.rejudge = true;
    else if (k === "--rewatch") a.rewatch = true;
    else if (k === "--limit") {
      const n = Number(v());
      if (!Number.isInteger(n) || n < 1) throw new Error("--limit needs a positive integer");
      a.limit = n;
    } else if (k === "--since") {
      const d = v();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error("--since needs YYYY-MM-DD");
      a.since = d;
    } else if (k === "--out") a.out = v();
    else if (k === "--config") a.config = v();
    else if (k === "--client") {
      const c = v();
      if (!/^[a-z0-9][a-z0-9-]*$/.test(c)) throw new Error("--client needs a client slug (lowercase, hyphens)");
      a.client = c;
    }
    else throw new Error(`unknown flag ${k}`);
  }
  if (!a.client) throw new Error("--client <slug> is required");
  return a;
}

export function loadConfig(path: string): AnalyzerConfig {
  const c = JSON.parse(readFileSync(path, "utf8")) as AnalyzerConfig;
  if (!c.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(c.startDate)) throw new Error(`${path}: startDate must be set as YYYY-MM-DD`);
  for (const k of ["brand", "brand_line"] as const) if (typeof c[k] !== "string" || !c[k].trim()) throw new Error(`${path}: ${k} must be set`);
  if (!/^[0-9a-f]{24}$/.test(c.cruva_shop_id ?? "")) throw new Error(`${path}: cruva_shop_id must be the 24-hex Cruva shop id`);
  checkThemes(c.themes, path);
  if (!c.supabase?.url_env || !c.supabase?.key_env) throw new Error(`${path}: supabase.url_env and supabase.key_env must name the env vars for this client's database`);
  if (!c.spend.pricesPerMTok[c.models.primary]) throw new Error(`${path}: no price for model "${c.models.primary}"`);
  if (c.models.confirm) {
    if (!c.spend.pricesPerMTok[c.models.confirm]) throw new Error(`${path}: no price for confirm model "${c.models.confirm}"`);
    if (!c.confirmWhen) throw new Error(`${path}: models.confirm is set but confirmWhen is not`);
  }
  if (typeof c.captionConfidenceCap !== "number" || c.captionConfidenceCap < 0 || c.captionConfidenceCap > 1) throw new Error(`${path}: captionConfidenceCap must be 0..1`);
  if (c.maxRunMinutes !== undefined && (typeof c.maxRunMinutes !== "number" || !(c.maxRunMinutes >= 1 && c.maxRunMinutes <= DEFAULT_MAX_RUN_MINUTES))) {
    throw new Error(`${path}: maxRunMinutes must be a number from 1 to 25 (a cloud routine kills the command 30 minutes after it goes to the background, and the calls in flight and the output files need the rest)`);
  }
  return c;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const CLIENT = join(ROOT, "clients", args.client);
  const DATA = join(CLIENT, "data/angle-analyzer");
  const config = loadConfig(args.config ?? join(CLIENT, "configs/angle-analyzer.json"));
  const geminiKey = Bun.env.GEMINI_API_KEY ?? process.env.GEMINI_API_KEY;
  if (!geminiKey && !args.dryRun && !args.metricsOnly) throw new Error("GEMINI_API_KEY is not set in the root .env.");

  const { fetcher: cruvaFetch, stats: cruvaStats } = cruvaFetcher(config.cruvaMaxRequestsPerSecond);
  const cruva = loadCruvaConfig(config.cruva_shop_id, { fetcher: cruvaFetch });
  const now = new Date();
  const log = (s: string) => console.log(s);
  let store: Store;
  try {
    store = supabaseStore(loadSupabaseConfig(config.supabase));
  } catch (e) {
    // A dry run writes nothing, so it can still show the plan before the database keys exist.
    if (!args.dryRun) throw e;
    log("The content database is not configured: this dry run assumes no video has been analysed yet.");
    store = memoryStore();
  }
  mkdirSync(DATA, { recursive: true });
  const release = acquireLock(join(DATA, ".lock"));
  if (!release) {
    console.log("another angle-analyzer run is in progress. Exiting.");
    return;
  }

  let dbLock: RunLock | null = null;
  let recorder: SpendRecorder | null = null;
  // The `runs` row for this live run, and its outcome once known. A run that throws is closed as exit 1.
  let runId: number | null = null;
  let runOutcome: RunFinish | null = null;
  try {
    // The local .lock only protects this checkout. A live run also takes the shared database lock
    // before it reads the week's spend or selects work, so two machines (the routine and a local
    // run, or two routine runs) can never analyse the same videos or spend the same budget twice.
    if (!args.dryRun) {
      dbLock = await store.acquireLock(`${hostname()}:${process.pid}:${now.toISOString()}`, LOCK_TTL_MS);
      if (!dbLock) {
        console.log("another angle-analyzer run holds the database lock (it expires after 30 minutes without progress). Exiting.");
        return;
      }
      if (!args.metricsOnly) {
        runId = await store.startRun({ started_at: now.toISOString(), holder: `${hostname()}:${process.pid}`, engine_commit: engineCommit(ROOT), model: config.models.primary });
      }
    }

    // The local file alone resets every run in a fresh cloud clone; seed it with the week's spend in the database ledger.
    const weekStart = isoWeekStart(now).toISOString();
    let recorded = 0;
    try {
      recorded = await store.costSince(weekStart);
    } catch (e) {
      // A dry run can read a database whose tables do not exist yet.
      if (!args.dryRun) throw e;
      log(`The content database could not be read (${e instanceof Error ? e.message : String(e)}): this dry run assumes no video has been analysed yet.`);
      store = memoryStore();
    }
    // Every billed call goes to the local file and is queued, with a unique id, for the database's
    // spend ledger. Writing the charges and renewing the lock are separate steps (lib/spend-recorder.ts).
    recorder = spendRecorder(fileLedger(join(DATA, "spend.jsonl")), store, () => dbLock, log);
    const ledger = seededLedger(recorder.ledger, weekStart, recorded);
    const flush = recorder.flush;
    const startedAt = new Date().toISOString();
    // A run that is killed writes nothing, so an older run.json or owner note from today must not speak for it.
    const out = args.out ?? join(CLIENT, `deliverables/angle-analyzer-${ymd(now)}`);
    if (!args.dryRun) for (const f of ["run.json", "owner-alert.txt"]) rmSync(join(out, f), { force: true });

    const tmp = join(DATA, "tmp");
    const deps: Deps = {
      config,
      store,
      ledger,
      briefsDir: join(CLIENT, "configs/briefs"),
      sources: cruvaSources(cruva, config, now, join(CLIENT, "data/cruva/video-history"), log),
      geminiKey: geminiKey ?? "",
      now: () => now,
      // Since the process started, so the budget also covers the history pull that comes before the analysis.
      elapsedMs: () => performance.now(),
      log,
      onVideoDone: flush,
      halt: () => recorder?.haltReason() ?? null,
      async download({ id, url }) {
        const maxBytes = config.maxVideoMiB * 1024 * 1024;
        try {
          // The TikTok page first (a deleted post is restricted, not retried), then yt-dlp, then the page's playAddr.
          // Same as Cakesbody-TTS-Automations content-analyzer (PR #36, 2026-11-12).
          return await downloadWithFallback({
            url: canonicalTikTokUrl(url),
            maxBytes,
            videoId: id,
            log,
            ytDlp: async () => {
              const r = await downloadVideo({ videoId: id, tiktokUrl: url, destDir: tmp, maxBytes });
              return new Uint8Array(await Bun.file(r.filePath).arrayBuffer());
            },
          });
        } finally {
          // Success or failure, nothing of this video stays on disk, partial files included.
          try {
            for (const f of readdirSync(tmp)) if (f.startsWith(`${id}.`)) unlinkSync(join(tmp, f));
          } catch { /* tmp not created yet */ }
        }
      },
    };

    const result = await run(deps, args);
    await flush();
    // That last flush can be the one that finds the fault (ledger unreachable, lock taken over).
    const lateFault = recorder?.haltReason();
    if (lateFault && result.exitCode !== 1) {
      result.exitCode = 1;
      result.stopKind = "fault";
      result.stopReason = result.stopReason ? `${result.stopReason}; ${lateFault}` : lateFault;
      log(`STOP ${lateFault}`);
    }
    result.cruva = { ...cruvaStats };
    runOutcome = {
      finished_at: new Date().toISOString(), exit_code: result.exitCode, stop_reason: result.stopReason,
      scanned: result.scanned, selected: result.selected, done: result.done, restricted: result.restricted,
      failed: result.failed, pending: result.pending, cost_usd: result.costUsd,
    };

    // Summary files for a human. The database is the output; these are a convenience.
    const date = ymd(now);
    mkdirSync(out, { recursive: true });
    const joined = joinRows(await store.allVideos(config.startDate), await store.allAnalyses());
    const rollup = buildRollup(joined);
    const angles = buildAngleRollup(joined);
    writeFileSync(join(out, "videos.csv"), videosCsv(joined));
    writeFileSync(join(out, "rollup.csv"), rollupCsv(rollup));
    if (angles.length) writeFileSync(join(out, "angles.csv"), angleRollupCsv(angles));
    const weekCost = ledger.since(weekStart);
    const note = args.dryRun
      ? `DRY RUN. Nothing was written and no model was called. A live run would analyse ${result.selected} videos (${result.source.cruva} from text, Cruva's analysis or an earlier watch; ${result.source.gemini} watched by Gemini), estimated $${(result.dryRunEstimateUsd ?? 0).toFixed(2)}.`
      : result.stopReason ? `${result.exitCode === 1 ? "RUN ENDED WITH A FAULT (exit 1)" : "STOPPED EARLY"}: ${result.stopReason}` : undefined;
    writeFileSync(join(out, "summary.md"), summaryMd({ date, joined, rollup, angles, weekCostUsd: weekCost, runCostUsd: result.costUsd, counts: result, note }));
    writeRunRecord(out, {
      schema: 1,
      date,
      startedAt,
      finishedAt: new Date().toISOString(),
      mode: args.dryRun ? "dry-run" : args.metricsOnly ? "metrics-only" : "live",
      model: config.models.primary,
      mediaResolution: config.models.mediaResolution,
      engineCommit: engineCommit(ROOT),
      result,
    });

    // The owner's note for a spend-cap stall (lib/owner-alert.ts). The routine DMs it when the file exists.
    const alertFile = join(out, "owner-alert.txt");
    const alert = args.dryRun ? null : ownerAlert({ result, brand: config.brand, client: args.client, capUsd: config.spend.maxUsdPerWeek });
    if (alert) writeFileSync(alertFile, alert + "\n");
    else rmSync(alertFile, { force: true });

    log(`\nscanned ${result.scanned} · selected ${result.selected} · done ${result.done} · restricted ${result.restricted} · failed ${result.failed} · pending ${result.pending}`);
    log(`source: cruva ${result.source.cruva} · gemini ${result.source.gemini} · caption ${result.source.caption}`);
    if (result.briefRepended) log(`brief arrived or changed: ${result.briefRepended} done video(s) ${args.dryRun ? "would go" : "went"} back to pending`);
    if (result.confirmCalls) log(`confirm model re-judged ${result.confirmCalls} video(s)`);
    if (args.dryRun) log(`estimate for a live run: $${(result.dryRunEstimateUsd ?? 0).toFixed(2)}`);
    log(`cost this run $${result.costUsd.toFixed(4)} · week to date $${weekCost.toFixed(2)} of $${config.spend.maxUsdPerWeek}`);
    log(`cruva: ${cruvaStats.requests} requests, peak ${cruvaStats.peakPerSecond}/s (ceiling ${config.cruvaMaxRequestsPerSecond}/s), ${cruvaStats.retried429} rate-limit waits`);
    if (result.degraded.length) log(`degraded: ${result.degraded.join("; ")}`);
    if (alert) log(`owner alert: wrote ${alertFile} (spend cap reached with ${result.pending} video(s) waiting)`);
    log(`wrote ${out}`);
    process.exitCode = result.exitCode;
  } finally {
    // Even when the run threw, charges already incurred reach the ledger, then the shared lock is released.
    const left = recorder?.pending() ?? [];
    if (left.length) {
      try {
        await store.recordSpend(left);
      } catch (e) {
        // Fail loudly: a fresh cloud clone will not know about this spend. The charges are also in the
        // local spend.jsonl, and the exit code below tells the routine the run did not finish cleanly.
        const total = left.reduce((n, x) => n + x.cost_usd, 0);
        console.error(`ERROR ${left.length} billed call(s), $${total.toFixed(4)}, could not be written to the spend ledger and the next run will not see them: ${e instanceof Error ? e.message : String(e)}`);
        process.exitCode = 1;
      }
    }
    if (runId !== null) {
      const outcome: RunFinish = runOutcome ?? {
        finished_at: new Date().toISOString(), exit_code: 1, stop_reason: "the run threw before it finished",
        scanned: 0, selected: 0, done: 0, restricted: 0, failed: 0, pending: 0, cost_usd: 0,
      };
      // The spend ledger write above can turn a clean run into exit 1.
      if (process.exitCode === 1) outcome.exit_code = 1;
      try {
        await store.finishRun(runId, outcome);
      } catch (e) {
        console.error(`WARNING could not close runs row ${runId} (it stays open with no finished_at): ${e instanceof Error ? e.message : String(e)}`);
        process.exitCode = 1;
      }
    }
    try {
      await dbLock?.release();
    } catch (e) {
      console.error(`WARNING could not release the database lock (it expires on its own after 30 minutes): ${e instanceof Error ? e.message : String(e)}`);
    }
    release();
  }
}

if (import.meta.main) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
