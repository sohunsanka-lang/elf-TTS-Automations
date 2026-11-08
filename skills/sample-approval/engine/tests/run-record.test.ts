/**
 * Provenance tests. These prove the two rules the run record exists for: it is never written
 * without the snapshot it points at, and a quiet degrade is visible in the file.
 */
import { test, expect, describe, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  RUN_RECORD_SCHEMA_VERSION,
  buildRunRecord,
  engineCommit,
  writeInputsSnapshot,
  writeRunRecord,
  type Degraded,
} from "../lib/run-record.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "run-record-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function record(inputs: string, degraded: Degraded[] = []) {
  return buildRunRecord(
    {
      skill: "example",
      client: "example-client",
      config: { window_days: 14 },
      pulledAt: "2026-01-03T00:00:00Z",
      fixtureReplay: false,
      degraded,
      files: { inputs, deliverables: [join(dir, "example.html")] },
    },
    () => new Date("2026-01-03T12:00:00Z")
  );
}

describe("run record", () => {
  test("refuses to write when the inputs snapshot it points at is missing", () => {
    const rec = record(join(dir, "missing.inputs.json"));
    expect(() => writeRunRecord(join(dir, "example.run.json"), rec)).toThrow(/inputs snapshot .* is missing/);
    expect(existsSync(join(dir, "example.run.json"))).toBe(false);
  });

  test("writes once the snapshot exists, and the file round-trips with the schema version", () => {
    const inputs = join(dir, "example.inputs.json");
    writeInputsSnapshot(inputs, { rows: [{ gmv: 1 }] });
    const rec = record(inputs);
    writeRunRecord(join(dir, "example.run.json"), rec);
    const back = JSON.parse(readFileSync(join(dir, "example.run.json"), "utf8"));
    expect(back.schemaVersion).toBe(RUN_RECORD_SCHEMA_VERSION);
    expect(back.preparedAt).toBe("2026-01-03T12:00:00.000Z");
    expect(back.files.inputs).toBe(inputs);
  });

  test("a degraded optional step is recorded, never dropped", () => {
    const inputs = join(dir, "example.inputs.json");
    writeFileSync(inputs, "{}");
    const rec = record(inputs, [{ step: "thumbnails", reason: "sips not installed", fallback: "no cover frames" }]);
    writeRunRecord(join(dir, "example.run.json"), rec);
    const back = JSON.parse(readFileSync(join(dir, "example.run.json"), "utf8"));
    expect(back.degraded).toHaveLength(1);
    expect(back.degraded[0].step).toBe("thumbnails");
  });

  test("the inputs snapshot is the raw payload, untouched", () => {
    const inputs = join(dir, "example.inputs.json");
    const raw = { envelope: { data: [{ a: 0, b: null }] } };
    writeInputsSnapshot(inputs, raw);
    expect(JSON.parse(readFileSync(inputs, "utf8"))).toEqual(raw);
  });

  test("engine commit is null outside a checkout rather than a thrown error", () => {
    expect(engineCommit(() => null)).toBeNull();
    expect(engineCommit(() => "abc1234")).toBe("abc1234");
  });
});
