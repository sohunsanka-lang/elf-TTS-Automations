/**
 * run-record — provenance for every real run. Keep it.
 *
 * Two files are written beside every deliverable, on every run that is not a dry run:
 *
 *   <base>.inputs.json   the raw pulled data, exactly as the vendor returned it
 *   <base>.run.json      this record: what config, which window, what degraded, which files
 *
 * Why both are required and not optional flags: a closed reporting window is revised later by the
 * vendor (Cruva recounts a closed /shop/stats window; Euka re-attributes GMV). Without the snapshot
 * a number that went to a client cannot be reproduced, and without the record nobody knows which
 * fallback the page actually used. Only the engine knows what reached the page, so the record is
 * written by the same code path that rendered, never re-derived from the HTML afterwards.
 *
 * Rules this module enforces:
 *   - the record refuses to write if the inputs snapshot is not on disk (a record that points at a
 *     snapshot that does not exist is worse than no record);
 *   - `degraded` is the closed list of every optional dependency that was skipped or fell back, so
 *     a quiet degrade is visible in the file even when the page looks fine;
 *   - the schema is versioned, so a reader of an old record knows which fields to expect.
 *
 * Add fields as the engine grows (cohort chosen, strategies source, page count) but never remove
 * one without bumping RUN_RECORD_SCHEMA_VERSION.
 */
import { existsSync, writeFileSync } from "node:fs";

export const RUN_RECORD_SCHEMA_VERSION = 1;

/** One optional dependency that did not do its job. `fallback` says what the page shows instead. */
export interface Degraded {
  step: string;
  reason: string;
  fallback: string;
}

export interface RunRecord {
  schemaVersion: typeof RUN_RECORD_SCHEMA_VERSION;
  skill: string;
  client: string;
  /** The config values that shaped the run, copied in so the record stands alone. */
  config: Record<string, unknown>;
  /** ISO timestamps. `pulledAt` is when the vendor was read; `preparedAt` is when the files were written. */
  pulledAt: string;
  preparedAt: string;
  /** `git rev-parse --short HEAD` of the engine, or null when not in a checkout. */
  engineCommit: string | null;
  /** True when the run rendered from a fixture instead of a live pull. */
  fixtureReplay: boolean;
  degraded: Degraded[];
  files: {
    inputs: string;
    deliverables: string[];
  };
}

export type RunRecordInput = Omit<RunRecord, "schemaVersion" | "preparedAt" | "engineCommit"> & {
  engineCommit?: string | null;
};

/** Reads the engine commit once. Injectable so tests never shell out. */
export function engineCommit(run: (cmd: string[]) => string | null = runGit): string | null {
  return run(["git", "rev-parse", "--short", "HEAD"]);
}

function runGit(cmd: string[]): string | null {
  try {
    const out = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "ignore" });
    const text = new TextDecoder().decode(out.stdout).trim();
    return out.exitCode === 0 && text ? text : null;
  } catch {
    return null;
  }
}

/** Builds the record. Pure: no clock, no fs. `now` is injected so a test can pin it. */
export function buildRunRecord(input: RunRecordInput, now: () => Date = () => new Date()): RunRecord {
  return {
    schemaVersion: RUN_RECORD_SCHEMA_VERSION,
    skill: input.skill,
    client: input.client,
    config: input.config,
    pulledAt: input.pulledAt,
    preparedAt: now().toISOString(),
    engineCommit: input.engineCommit ?? null,
    fixtureReplay: input.fixtureReplay,
    degraded: input.degraded,
    files: input.files,
  };
}

/**
 * Writes `<base>.run.json`. Throws if the inputs snapshot the record points at is missing, because
 * a record must never claim provenance it cannot show.
 */
export function writeRunRecord(recordPath: string, record: RunRecord): void {
  if (!existsSync(record.files.inputs)) {
    throw new Error(`run record refused: inputs snapshot ${record.files.inputs} is missing`);
  }
  writeFileSync(recordPath, JSON.stringify(record, null, 2) + "\n");
}

/** Writes `<base>.inputs.json`. Call this before the record, with the raw vendor payloads untouched. */
export function writeInputsSnapshot(inputsPath: string, raw: unknown): void {
  writeFileSync(inputsPath, JSON.stringify(raw, null, 2) + "\n");
}
