/**
 * The run: refresh every tracked video's metrics, pick the unanalysed ones, analyse them (Cruva's
 * own analysis first, Gemini only when Cruva has not analysed the video), store the result.
 * CAKES' content-analyzer `run.ts` (the review-hardened base) with CSC's angle-tracker brief mode
 * put back: a month with a brief gets a verdict per video, and a brief that arrives or changes
 * sends that month's done videos back to pending, judged again from their stored text.
 * All I/O arrives through `Deps`, so the tests drive it with fakes.
 */

import { mapLimit } from "./cruva/client.ts";
import type { HistVideo } from "./cruva/video-history.ts";
import { DownloadError } from "./media/video-download.ts";
import { QuotaExhaustedError } from "./media/retry.ts";
import { briefTag, briefTagOf, loadBrief, promptVersion } from "./prompt.ts";
import { classify, ClassifyError, type ClassifyCtx, type Outcome } from "./classify.ts";
import { contentFromRow, cruvaComponents, cruvaText, hasCruvaAnalysis, hasStoredText, storedTextBlock } from "./cruva-analysis.ts";
import type { Sources } from "./fetch.ts";
import { SpendCapError, SpendGuard, type SpendLedger } from "./spend.ts";
import type { Store } from "./store.ts";
import type { AnalysisRow, AnalyzerConfig, Brief, Components, ModelAnswer, Source, Status, StoredText, VideoRow } from "./types.ts";

/**
 * Default wall-clock budget for one run, in minutes (config `maxRunMinutes`). A cloud routine's command is
 * moved to the background when the Bash tool's timeout passes (10 minutes at most) and killed 30 minutes
 * after that, and a killed run writes no run.json (Clean Skin Club, 2026-11-30: killed mid-batch, the run
 * read as a crash). 25 leaves room for the calls in flight and the output files.
 */
export const DEFAULT_MAX_RUN_MINUTES = 25;
/** Share of the budget for starting new videos. The rest is kept for the calls in flight and the output files. */
export const ANALYSE_SHARE = 0.8;

/** What stopped the analysis early. The entry file and the owner alert read this, never the message text. */
export type StopKind = "spend-cap" | "gemini-quota" | "fault" | "time";

export interface Deps {
  config: AnalyzerConfig;
  store: Store;
  ledger: SpendLedger;
  sources: Sources;
  /** clients/<client>/configs/briefs: <YYYY-MM>.json per month. A missing file means themes only for that month. */
  briefsDir: string;
  /** Download one video and return its bytes. The file must be deleted before this returns. Throws DownloadError. */
  download(video: { id: string; url: string }): Promise<Uint8Array>;
  geminiKey: string;
  geminiFetcher?: typeof fetch;
  retry?: ClassifyCtx["retry"];
  now(): Date;
  /** Milliseconds since the run began, on a real clock (`now()` is fixed for the whole run). Default: since `run()` was called. */
  elapsedMs?: () => number;
  log(line: string): void;
  /** Called after each video finishes, pass or fail: the caller flushes billed calls to the spend ledger and renews the run lock. */
  onVideoDone?(): Promise<void>;
  /** Checked before each video starts. A reason means a fault the run cannot work through (the spend ledger is unreachable, or the run lock was lost): stop, exit 1. */
  halt?(): string | null;
}

export interface Opts {
  dryRun: boolean;
  limit: number | null;
  since: string | null;
  metricsOnly: boolean;
  /** Re-classify videos whose stored prompt version is not the current one. */
  rejudge: boolean;
  /** With --rejudge: watch the videos Gemini already watched once, instead of reading their stored text. */
  rewatch?: boolean;
}

export interface RunResult {
  /** 0 finished · 3 stopped early on the spend cap, the Gemini quota or the run time budget (not a fault) · 1 stopped on a fault (see `stopReason`). */
  exitCode: 0 | 1 | 3;
  stopReason: string | null;
  /** Why the analysis stopped early; null when it ran to the end of its batch. */
  stopKind: StopKind | null;
  scanned: number;
  selected: number;
  done: number;
  restricted: number;
  failed: number;
  pending: number;
  source: Record<Source, number>;
  costUsd: number;
  weekCostUsd: number;
  degraded: string[];
  dryRunEstimateUsd: number | null;
  /** Videos the confirm model re-judged (brief mode with models.confirm only). */
  confirmCalls: number;
  /** Done videos sent back to pending because their month's brief arrived or changed. */
  briefRepended: number;
  /** Filled in by the caller that owns the Cruva fetcher. */
  cruva?: { requests: number; retried429: number; peakPerSecond: number };
}

/**
 * One metrics row. `names` is null when the product-name lookup failed: the product_name column is
 * then left out of every row, so an outage cannot blank the names already stored. Metrics Cruva did
 * not return stay null, never zero.
 */
const toRow = (v: HistVideo, names: Map<string, string> | null, nowIso: string): Partial<VideoRow> => ({
  video_id: v.id,
  handle: v.handle,
  url: v.url,
  caption: v.title,
  posted_on: v.posted,
  ...(names ? { product_name: (v.product && names.get(String(v.product))) || null } : {}),
  views: v.views,
  gmv: v.gmv,
  units: v.units,
  metrics_at: nowIso,
  updated_at: nowIso,
});

export async function run(deps: Deps, opts: Opts): Promise<RunResult> {
  const { config, store, sources, log } = deps;
  const began = Date.now();
  const elapsed = deps.elapsedMs ?? (() => Date.now() - began);
  const budgetMs = (config.maxRunMinutes ?? DEFAULT_MAX_RUN_MINUTES) * 60_000;
  const analyseUntilMs = budgetMs * ANALYSE_SHARE;
  const now = deps.now();
  const result: RunResult = {
    exitCode: 0, stopReason: null, stopKind: null, scanned: 0, selected: 0, done: 0, restricted: 0, failed: 0, pending: 0,
    source: { cruva: 0, gemini: 0, caption: 0 }, costUsd: 0, weekCostUsd: 0, degraded: [], dryRunEstimateUsd: null, confirmCalls: 0, briefRepended: 0,
  };

  // 1. Fetch every tracked video, metrics fresh.
  const since = opts.since && opts.since > config.startDate ? opts.since : config.startDate;
  const all = await sources.history();
  // A row whose post date Cruva did not return cannot be placed in a month or stored (posted_on is
  // required), so it is left out, and said so, rather than dropped without a word.
  const undated = all.filter((v) => !v.posted).length;
  if (undated) result.degraded.push(`${undated} video(s) skipped: Cruva returned no usable post date`);
  const history = all.filter((v) => v.posted && v.posted >= since);
  const briefs = new Map<string, Brief | null>();
  const briefFor = (month: string): Brief | null => {
    if (!briefs.has(month)) {
      const b = loadBrief(month, deps.briefsDir);
      log(b ? `brief ${month}: ${b.angles.length} angle(s), verdicts on` : `no brief for ${month}: themes only, no verdict`);
      briefs.set(month, b);
    }
    return briefs.get(month)!;
  };
  const monthOf = (v: { posted: string }) => v.posted.slice(0, 7);
  const versionOf = (v: { posted: string }) => promptVersion(config, briefFor(monthOf(v)));
  result.scanned = history.length;
  let names: Map<string, string> | null = null;
  try {
    names = await sources.productNames();
  } catch (e) {
    result.degraded.push(`product names unavailable, stored names kept: ${e instanceof Error ? e.message : String(e)}`);
  }

  // The week's spend so far, read from the ledger the guard sees (seeded from the database).
  const guard = new SpendGuard(deps.ledger, config.spend.maxUsdPerWeek, config.spend.pricesPerMTok, deps.now);
  const spentBefore = guard.total;
  result.weekCostUsd = spentBefore;

  // 2. Metrics for every video, every run. Status columns are not touched.
  if (!opts.dryRun) await store.upsertVideos(history.map((v) => toRow(v, names, now.toISOString())));
  if (opts.metricsOnly) return result;

  // 3. Re-classify. Only a video that is currently DONE starts again (back to pending, attempts 0).
  // One that is already pending or failed keeps its attempts and `maxAttempts` still ends it, so
  // repeated runs cannot keep re-buying the same failing video.
  //  - Every run: a video whose month's brief arrived, changed or went away since it was judged.
  //    That is a text-only re-judge from stored components; nothing is downloaded again.
  //  - With --rejudge: also any video whose prompt (brand line, themes, schema) has changed.
  // The set is worked out in dry runs too; only a live run changes the saved status.
  const statuses = await store.statuses();
  const startRejudge = new Set<string>();
  {
    const tracked = new Map(history.map((v) => [v.id, v]));
    for (const a of await store.allAnalyses()) {
      const v = tracked.get(a.video_id);
      if (!v || a.source === "caption" || statuses.get(a.video_id)?.status !== "done") continue;
      const want = versionOf(v);
      const briefChanged = briefTagOf(a.prompt_version) !== briefTag(briefFor(monthOf(v)));
      if (briefChanged) result.briefRepended++;
      if (briefChanged || (opts.rejudge && a.prompt_version !== want)) startRejudge.add(a.video_id);
    }
    if (!opts.dryRun) {
      for (const id of startRejudge) {
        await store.setStatus(id, "pending", { attempts: 0, lastError: null });
        statuses.set(id, { status: "pending", attempts: 0 });
      }
    }
  }

  // 4. Select work: not done, not restricted, not out of attempts. Oldest first.
  const cap = Math.min(opts.limit ?? Infinity, config.maxNewPerRun);
  const eligible = history
    .filter((v) => {
      if (startRejudge.has(v.id)) return true; // dry run: would be reset to pending
      const s = statuses.get(v.id);
      if (!s) return true;
      if (s.status === "done" || s.status === "restricted") return false;
      return !(s.status === "failed" && s.attempts >= config.maxAttempts);
    })
    .sort((a, b) => a.posted.localeCompare(b.posted) || a.id.localeCompare(b.id));
  const work = eligible.slice(0, cap);
  result.selected = work.length;

  // 5. Cruva-first: one id lookup for the batch we are about to process.
  const rows = config.cruvaFirst && work.length ? await sources.cruvaRows(work.map((v) => v.id)) : new Map<string, Record<string, unknown>>();
  const cruvaOf = (id: string) => {
    const c = contentFromRow(rows.get(id));
    return hasCruvaAnalysis(c) ? c : undefined;
  };

  // A video Gemini watched once keeps its transcript, on-screen text and overview. Classifying it
  // again reads those, so a theme-list edit does not mean downloading and re-watching it.
  const stored = new Map<string, StoredText>();
  if (!opts.rewatch && work.length) for (const p of await store.storedText()) if (hasStoredText(p)) stored.set(p.video_id, p);
  const storedOf = (id: string) => (cruvaOf(id) ? undefined : stored.get(id));

  if (opts.dryRun) {
    const viaText = work.filter((v) => cruvaOf(v.id) || storedOf(v.id)).length;
    const viaVideo = work.length - viaText;
    result.source.cruva = viaText;
    result.source.gemini = viaVideo;
    // Primary calls only: confirm calls (brief mode with models.confirm) depend on the verdicts and are not estimated.
    result.dryRunEstimateUsd = viaVideo * guard.estimate(config.models.primary, "video") + viaText * guard.estimate(config.models.primary, "text");
    result.weekCostUsd = spentBefore;
    result.pending = eligible.length;
    return result;
  }

  // 6. Analyse.
  let stop: string | null = null;
  let stopKind: StopKind | null = null;
  let fault = false;
  // The wall-clock budget: no new video starts once the analysis share is used. Videos in flight finish.
  let timeUp = false;
  const attemptsOf = (id: string) => statuses.get(id)?.attempts ?? 0;

  await mapLimit(work, config.concurrency, async (v) => {
    if (stop) return;
    const halted = deps.halt?.();
    if (halted) {
      stop = halted;
      stopKind = "fault";
      fault = true;
      log(`STOP ${halted}`);
      return; // left pending, attempts untouched
    }
    if (timeUp || elapsed() >= analyseUntilMs) {
      timeUp = true;
      return; // left pending, attempts untouched
    }
    const month = monthOf(v);
    const brief = briefFor(month);
    const version = versionOf(v);
    const ctx: ClassifyCtx = { apiKey: deps.geminiKey, config, brief, guard, videoId: v.id, fetcher: deps.geminiFetcher, retry: deps.retry };
    try {
      let outcome: Outcome | null = null;
      let components: Components | null = null;
      let source: Source;
      let status: Status = "done";
      const cruva = cruvaOf(v.id);

      if (cruva) {
        source = "cruva";
        components = cruvaComponents(cruva);
        outcome = await classify({ kind: "text", text: cruvaText(cruva, v.title) }, ctx);
      } else if (storedOf(v.id)) {
        const prior = storedOf(v.id)!;
        source = "gemini";
        components = prior;
        outcome = await classify({ kind: "text", text: storedTextBlock(prior, v.title) }, ctx);
      } else {
        let bytes: Uint8Array | null = null;
        try {
          bytes = await deps.download({ id: v.id, url: v.url });
        } catch (e) {
          if (!(e instanceof DownloadError)) throw e;
          // A post TikTok will not serve, or a file over the cap, is judged from its caption and never retried.
          // An address block is retried on later runs; only when this was the last allowed attempt does it fall back to the caption too.
          const lastAttempt = attemptsOf(v.id) + 1 >= config.maxAttempts;
          if (e.kind !== "restricted" && e.kind !== "too_large" && !(e.kind === "blocked" && lastAttempt)) throw e;
        }
        if (bytes) {
          source = "gemini";
          outcome = await classify({ kind: "video", bytes }, ctx);
        } else {
          // No video to watch (a post-level restriction, or a file over the size cap). Theme from the caption only, never retried.
          source = "caption";
          status = "restricted";
          if (v.title.trim()) outcome = await classify({ kind: "text", text: `CAPTION: ${v.title}` }, ctx);
        }
      }

      const answer: ModelAnswer = outcome?.answer ?? {};
      // A verdict judged from the caption alone is capped: a caption rarely carries the whole idea.
      const confidence =
        source === "caption" && typeof answer.confidence === "number" ? Math.min(answer.confidence, config.captionConfidenceCap) : answer.confidence ?? null;
      const verdictless = !brief || !outcome;
      const c = components ?? (source === "gemini" ? answer : {});
      const row: AnalysisRow = {
        video_id: v.id,
        model: outcome?.model ?? "none",
        prompt_version: version,
        transcript: c.transcript ?? null,
        on_screen_text: c.on_screen_text ?? null,
        language: c.language ?? null,
        hook: c.hook ?? null,
        selling_points: c.selling_points ?? null,
        content_angle: c.content_angle ?? null,
        theme: answer.theme ?? null,
        content_type: c.content_type ?? null,
        tone: c.tone ?? null,
        brief_month: brief ? month : null,
        brief_angle: verdictless ? null : answer.brief_angle ?? null,
        brief_match: verdictless ? null : answer.brief_match ?? null,
        confidence: verdictless ? null : confidence,
        evidence: verdictless ? (brief && source === "caption" ? "restricted post: no video or caption to judge" : null) : answer.evidence ?? null,
        source,
        cost_usd: outcome?.costUsd ?? 0,
        raw: outcome ? { answer: outcome.answer, usage: outcome.usage, ...outcome.raw } : null,
      };
      await store.saveAnalysis(row);
      await store.setStatus(v.id, status, { lastError: null });
      result.source[source]++;
      if (outcome?.raw.confirm) result.confirmCalls++;
      if (status === "restricted") result.restricted++;
      else result.done++;
    } catch (e) {
      if (e instanceof SpendCapError || e instanceof QuotaExhaustedError) {
        if (stop) return; // the first stop keeps its reason and kind
        stopKind = e instanceof SpendCapError ? "spend-cap" : "gemini-quota";
        stop = e.message;
        log(`STOP ${stop}`);
        return; // left pending, attempts untouched
      }
      const msg = e instanceof Error ? e.message : String(e);
      const kind = e instanceof DownloadError ? `download ${e.kind}` : e instanceof ClassifyError ? "classify" : "error";
      log(`FAIL ${v.id} (${kind}): ${msg.slice(0, 200)}`);
      await store.setStatus(v.id, "failed", { attempts: attemptsOf(v.id) + 1, lastError: `${kind}: ${msg}`.slice(0, 500) });
      result.failed++;
    } finally {
      // Billed calls reach the spend ledger and the run lock is renewed whether the video passed, failed or stopped the run.
      await deps.onVideoDone?.();
    }
  });

  // The last video's own bookkeeping can be the one that fails; a fault is not reported only if a later video would have started.
  const lastFault = stop ? null : deps.halt?.();
  if (lastFault) {
    stop = lastFault;
    stopKind = "fault";
    fault = true;
    log(`STOP ${lastFault}`);
  }

  // Reported from the ledger, so a rejected answer (billed, nothing stored) still counts.
  result.weekCostUsd = guard.total;
  result.costUsd = result.weekCostUsd - spentBefore;
  // Everything still waiting: what this batch did not finish plus the eligible videos outside the batch.
  result.pending = eligible.length - result.done - result.restricted - result.failed;
  if (!stop && timeUp && result.pending > 0) {
    stopKind = "time";
    stop = `run time budget reached (${Math.round(analyseUntilMs / 60_000)} of ${Math.round(budgetMs / 60_000)} minutes are for analysis): ${result.pending} video(s) left for the next run.`;
    log(`STOP ${stop}`);
  }
  if (stop) {
    result.exitCode = fault ? 1 : 3;
    result.stopReason = stop;
    result.stopKind = stopKind;
  }
  return result;
}
