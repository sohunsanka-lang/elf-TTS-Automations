/**
 * Storage seam, ported from CSC's angle-tracker `store.ts`. `supabaseStore` is the real one (the
 * client's content database); `memoryStore` backs the tests.
 *
 * Rules the engine relies on:
 *  - upsertVideos writes identity and metric columns only, so a metrics refresh can never reset a
 *    video's status or attempts. A column the caller leaves off a row is not written at all.
 *  - saveAnalysis replaces a video's one analysis row.
 *  - Spend lives in its own append-only `spend_ledger` table, one row per billed call. The weekly
 *    cap is seeded from it, so a fresh clone sees every charge, including rejected answers and
 *    re-judges, which a replaceable analysis row cannot show.
 *  - One live run at a time across every machine: `acquireLock` takes a row in `run_lock` with a
 *    single atomic statement. The local `.lock` file only protects one checkout.
 *  - Every live run gets a `runs` row: inserted at start, closed with exit code and counts at the
 *    end (including a fault), so a downstream job can wait for a run to FINISH. Dry runs write none.
 *  - Every paged read orders by a unique key, because offset paging over an unstable order can
 *    skip or repeat rows.
 */

import { randomUUID } from "node:crypto";
import { insertIgnoringDuplicates, patch, patchReturning, remove, select, upsert, UPSERT_BATCH, type SupabaseConfig } from "./db/supabase.ts";
import type { LedgerEntry } from "./spend.ts";
import type { AnalysisRow, Status, StoredText, VideoRow } from "./types.ts";

export type StoredVideo = VideoRow & { status: Status };

export interface VideoStatus {
  status: Status;
  attempts: number;
}

/** A held run lock. Renew it as work progresses; release it at the end. */
export interface RunLock {
  /** Extend the lease. Resolves false when the lock is no longer ours, which means another run may be working. */
  renew(): Promise<boolean>;
  release(): Promise<void>;
}

export const LOCK_NAME = "angle-analyzer";

export interface Store {
  upsertVideos(rows: Partial<VideoRow>[]): Promise<void>;
  statuses(): Promise<Map<string, VideoStatus>>;
  saveAnalysis(row: AnalysisRow): Promise<void>;
  setStatus(videoId: string, status: Status, extra?: { attempts?: number; lastError?: string | null }): Promise<void>;
  allVideos(sinceDate: string): Promise<StoredVideo[]>;
  allAnalyses(): Promise<AnalysisRow[]>;
  /** Components of earlier analyses, without the raw model JSON. */
  storedText(): Promise<StoredText[]>;
  /** Model cost recorded in the spend ledger at or after `isoFrom`. */
  costSince(isoFrom: string): Promise<number>;
  /** Append billed calls to the spend ledger. */
  recordSpend(entries: LedgerEntry[]): Promise<void>;
  /** Take the shared run lock, or return null when another run holds it and it has not expired. */
  acquireLock(holder: string, ttlMs: number, now?: () => Date): Promise<RunLock | null>;
  /** Insert a `runs` row when a live run starts; returns its id. */
  startRun(row: RunStart): Promise<number>;
  /** Close a `runs` row: finished_at, exit code and counts. */
  finishRun(id: number, row: RunFinish): Promise<void>;
}

export interface RunStart { started_at: string; holder: string; engine_commit: string | null; model: string }
export interface RunFinish {
  finished_at: string; exit_code: number; stop_reason: string | null;
  scanned: number; selected: number; done: number; restricted: number; failed: number; pending: number;
  cost_usd: number;
}

export function supabaseStore(cfg: SupabaseConfig): Store {
  return {
    async startRun(row) {
      const got = await insertIgnoringDuplicates(cfg, "runs", [row as unknown as Record<string, unknown>], "id");
      const id = Number(got[0]?.id);
      if (!Number.isFinite(id)) throw new Error("runs: insert returned no id");
      return id;
    },
    async finishRun(id, row) {
      await patch(cfg, "runs", `id=eq.${id}`, row as unknown as Record<string, unknown>);
    },
    async upsertVideos(rows) {
      await upsert(cfg, "videos", rows as unknown as Record<string, unknown>[], "video_id");
    },
    async statuses() {
      const rows = await select<{ video_id: string; status: Status; attempts: number }>(cfg, "videos", "select=video_id,status,attempts&order=video_id.asc");
      return new Map(rows.map((r) => [r.video_id, { status: r.status, attempts: r.attempts }]));
    },
    async saveAnalysis(row) {
      await upsert(cfg, "video_analyses", [row as unknown as Record<string, unknown>], "video_id");
    },
    async setStatus(videoId, status, extra = {}) {
      await patch(cfg, "videos", `video_id=eq.${encodeURIComponent(videoId)}`, {
        status,
        updated_at: new Date().toISOString(),
        ...(extra.attempts !== undefined ? { attempts: extra.attempts } : {}),
        ...(extra.lastError !== undefined ? { last_error: extra.lastError } : {}),
      });
    },
    async allVideos(sinceDate) {
      return await select<StoredVideo>(cfg, "videos", `select=*&posted_on=gte.${sinceDate}&order=posted_on.asc,video_id.asc`);
    },
    async allAnalyses() {
      return await select<AnalysisRow>(cfg, "video_analyses", "select=*&order=video_id.asc");
    },
    async storedText() {
      return await select<StoredText>(cfg, "video_analyses", "select=video_id,source,transcript,on_screen_text,language,hook,selling_points,content_angle,content_type,tone&order=video_id.asc");
    },
    async costSince(isoFrom) {
      const rows = await select<{ cost_usd: number | string | null }>(cfg, "spend_ledger", `select=cost_usd&at=gte.${encodeURIComponent(isoFrom)}&order=id.asc`);
      return rows.reduce((s, r) => s + (Number(r.cost_usd) || 0), 0);
    },
    async recordSpend(entries) {
      // One row per entry id; a repeated id is skipped by the database, so a retried write is harmless.
      const rows = entries.map((e) => ({ entry_id: e.id ?? randomUUID(), at: e.at, video_id: e.video_id, model: e.model, cost_usd: e.cost_usd }));
      for (let i = 0; i < rows.length; i += UPSERT_BATCH) await insertIgnoringDuplicates(cfg, "spend_ledger", rows.slice(i, i + UPSERT_BATCH), "entry_id");
    },
    async acquireLock(holder, ttlMs, now = () => new Date()) {
      const expiry = () => new Date(now().getTime() + ttlMs).toISOString();
      // Two single statements, each atomic in Postgres. A fresh insert wins only if no row exists;
      // a takeover updates only a row whose lease has run out. Whoever gets a row back holds the lock.
      let got = await insertIgnoringDuplicates(cfg, "run_lock", [{ name: LOCK_NAME, holder, expires_at: expiry() }], "name");
      if (!got.length) {
        got = await patchReturning(cfg, "run_lock", `name=eq.${LOCK_NAME}&expires_at=lt.${encodeURIComponent(now().toISOString())}`, { holder, expires_at: expiry() });
      }
      if (!got.length) return null;
      return {
        // false = the row is no longer ours (the lease lapsed and another run took it over).
        renew: async () => {
          const rows = await patchReturning(cfg, "run_lock", `name=eq.${LOCK_NAME}&holder=eq.${encodeURIComponent(holder)}`, { expires_at: expiry() });
          return rows.length > 0;
        },
        release: async () => {
          await remove(cfg, "run_lock", `name=eq.${LOCK_NAME}&holder=eq.${encodeURIComponent(holder)}`);
        },
      };
    },
  };
}

export interface MemoryStore extends Store {
  videos: Map<string, VideoRow & { status: Status; attempts: number; last_error: string | null }>;
  analyses: Map<string, AnalysisRow & { created_at: string }>;
  spend: LedgerEntry[];
  /** The current lock row, so tests can act as a second machine. */
  lock: { holder: string; expires_at: string } | null;
  runs: Array<{ id: number } & RunStart & Partial<RunFinish>>;
}

export function memoryStore(clock: () => Date = () => new Date()): MemoryStore {
  const videos: MemoryStore["videos"] = new Map();
  const analyses: MemoryStore["analyses"] = new Map();
  const spend: LedgerEntry[] = [];
  const self: MemoryStore = {
    videos,
    analyses,
    spend,
    lock: null,
    runs: [],
    async startRun(row) {
      const id = self.runs.length + 1;
      self.runs.push({ id, ...row });
      return id;
    },
    async finishRun(id, row) {
      const r = self.runs.find((x) => x.id === id);
      if (!r) throw new Error(`finishRun: unknown run ${id}`);
      Object.assign(r, row);
    },
    async upsertVideos(rows) {
      for (const r of rows) {
        const prev = videos.get(r.video_id!);
        videos.set(r.video_id!, { status: "pending", attempts: 0, last_error: null, ...prev, ...r } as MemoryStore["videos"] extends Map<string, infer V> ? V : never);
      }
    },
    async statuses() {
      return new Map([...videos].map(([id, v]) => [id, { status: v.status, attempts: v.attempts }]));
    },
    async saveAnalysis(row) {
      analyses.set(row.video_id, { ...row, created_at: clock().toISOString() });
    },
    async setStatus(id, status, extra = {}) {
      const v = videos.get(id);
      if (!v) throw new Error(`setStatus: unknown video ${id}`);
      v.status = status;
      if (extra.attempts !== undefined) v.attempts = extra.attempts;
      if (extra.lastError !== undefined) v.last_error = extra.lastError;
    },
    async allVideos(sinceDate) {
      return [...videos.values()].filter((v) => v.posted_on >= sinceDate);
    },
    async allAnalyses() {
      return [...analyses.values()];
    },
    async storedText() {
      return [...analyses.values()];
    },
    async costSince(isoFrom) {
      return spend.filter((e) => e.at >= isoFrom).reduce((s, e) => s + e.cost_usd, 0);
    },
    async recordSpend(entries) {
      // Same contract as the database: one row per id, a repeated id is ignored.
      for (const e of entries) if (!e.id || !spend.some((s) => s.id === e.id)) spend.push(e);
    },
    async acquireLock(holder, ttlMs, now = clock) {
      const expiry = () => new Date(now().getTime() + ttlMs).toISOString();
      if (self.lock && self.lock.expires_at >= now().toISOString()) return null;
      self.lock = { holder, expires_at: expiry() };
      return {
        renew: async () => {
          if (self.lock?.holder !== holder) return false;
          self.lock.expires_at = expiry();
          return true;
        },
        release: async () => {
          if (self.lock?.holder === holder) self.lock = null;
        },
      };
    },
  };
  return self;
}
