/** Where the engine reads Cruva. Wrapped in an interface so tests run without the network. Ported from CSC's angle-tracker `fetch.ts`. */

import { ymd, type CruvaConfig } from "./cruva/client.ts";
import { productsInWindow } from "./cruva/products.ts";
import { loadVideoHistory, videosByIds, type HistVideo } from "./cruva/video-history.ts";
import type { AnalyzerConfig } from "./types.ts";

/** Time allowed for one request attempt, matching the Cruva client's own per-request timeout. */
export const ATTEMPT_TIMEOUT_MS = 90_000;
/** Time allowed for one logical request including every wait and retry. The waits below total 315 s. */
export const OVERALL_TIMEOUT_MS = 10 * 60_000;

/**
 * A fetch that waits and retries when Cruva answers 429. Other statuses pass through untouched.
 *
 * The caller's `signal` is a 90 s timer started when the request was first built. Reused on a retry,
 * it would already have expired after the first three waits (15 + 30 + 60 = 105 s) and the retry
 * would fail instead of retrying. So every attempt gets a fresh per-attempt timeout, and one explicit
 * overall deadline bounds the whole sequence.
 */
export function backoffOn429(
  base: typeof fetch = fetch,
  waitsMs: number[] = [15_000, 30_000, 60_000, 90_000, 120_000],
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  onRetry: () => void = () => {},
  limits: { attemptMs?: number; overallMs?: number } = {},
): typeof fetch {
  const attemptMs = limits.attemptMs ?? ATTEMPT_TIMEOUT_MS;
  const overallMs = limits.overallMs ?? OVERALL_TIMEOUT_MS;
  return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const overall = AbortSignal.timeout(overallMs);
    for (let i = 0; ; i++) {
      const signal = AbortSignal.any([AbortSignal.timeout(attemptMs), overall]);
      const res = await base(input, { ...init, signal });
      if (res.status !== 429 || i >= waitsMs.length) return res;
      onRetry();
      await sleep(waitsMs[i]!);
    }
  }) as typeof fetch;
}

export interface CruvaStats {
  /** Requests sent, retries included. */
  requests: number;
  /** Times Cruva answered 429 and the run waited. */
  retried429: number;
  /** Most requests that started inside any one-second window. */
  peakPerSecond: number;
}

/**
 * Spaces every request at least 1/maxPerSecond apart, however many callers there are, and records
 * the busiest second. CAKES' key bursts at about 3 requests a second and the repo's scripts
 * serialise at about 2.5 (CLAUDE.md, "Cruva access"), so the config holds this run to 2.5.
 */
export function paced(
  base: typeof fetch,
  maxPerSecond: number,
  stats: CruvaStats,
  now: () => number = () => Date.now(),
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): typeof fetch {
  const gap = 1000 / maxPerSecond;
  let next = 0;
  const starts: number[] = [];
  return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const t = now();
    const slot = Math.max(t, next);
    next = slot + gap;
    if (slot > t) await sleep(slot - t);
    const start = now();
    stats.requests++;
    starts.push(start);
    while (starts.length && starts[0]! <= start - 1000) starts.shift();
    stats.peakPerSecond = Math.max(stats.peakPerSecond, starts.length);
    return base(input, init);
  }) as typeof fetch;
}

/** Pacing first, so a retry after a 429 is paced like any other request. */
export function cruvaFetcher(maxPerSecond: number): { fetcher: typeof fetch; stats: CruvaStats } {
  const stats: CruvaStats = { requests: 0, retried429: 0, peakPerSecond: 0 };
  const fetcher = backoffOn429(paced(fetch, maxPerSecond, stats), undefined, undefined, () => { stats.retried429++; });
  return { fetcher, stats };
}

export interface Sources {
  /** Every tracked-month video, metrics refreshed. */
  history(): Promise<HistVideo[]>;
  /** product id → name, best effort. */
  productNames(): Promise<Map<string, string>>;
  /** Raw /affiliate/videos/list rows by id, for Cruva's own analysis text. */
  cruvaRows(ids: string[]): Promise<Map<string, Record<string, unknown>>>;
}

/** Months from `startDate`'s month through `today`'s, at least 1. Every one is re-pulled each run. */
export function monthsSpanned(startDate: string, today: string): number {
  const [sy, sm] = startDate.split("-").map(Number) as [number, number];
  const [ty, tm] = today.split("-").map(Number) as [number, number];
  return Math.max(1, (ty - sy) * 12 + (tm - sm) + 1);
}

export function cruvaSources(cfg: CruvaConfig, config: AnalyzerConfig, today: Date, cacheDir: string, log: (s: string) => void): Sources {
  const t = ymd(today);
  return {
    async history() {
      const r = await loadVideoHistory(cfg, {
        startMonth: config.startDate.slice(0, 7),
        through: t,
        cacheDir,
        // Every tracked month, not just the current one, or October's numbers freeze on Nov 1.
        refreshMonths: monthsSpanned(config.startDate, t),
        log,
      });
      return r.videos;
    },
    async productNames() {
      const tomorrow = ymd(new Date(today.getTime() + 86_400_000));
      const rows = await productsInWindow(cfg, { from: config.startDate, to: tomorrow });
      return new Map(rows.map((p) => [String(p.product_id), p.product_name]));
    },
    async cruvaRows(ids) {
      return (await videosByIds(cfg, ids, log)) as Map<string, Record<string, unknown>>;
    },
  };
}
