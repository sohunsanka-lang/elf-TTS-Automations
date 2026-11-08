import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { RunResult } from "./run.ts";

export function engineCommit(cwd: string): string | null {
  try {
    const p = Bun.spawnSync(["git", "rev-parse", "--short", "HEAD"], { cwd });
    return p.exitCode === 0 ? p.stdout.toString().trim() : null;
  } catch {
    return null;
  }
}

export interface RunRecord {
  schema: 1;
  date: string;
  startedAt: string;
  finishedAt: string;
  mode: "dry-run" | "live" | "metrics-only";
  model: string;
  mediaResolution: string;
  engineCommit: string | null;
  result: RunResult;
}

export function writeRunRecord(dir: string, rec: RunRecord): string {
  mkdirSync(dir, { recursive: true });
  const p = join(dir, "run.json");
  writeFileSync(p, JSON.stringify(rec, null, 2) + "\n");
  return p;
}
