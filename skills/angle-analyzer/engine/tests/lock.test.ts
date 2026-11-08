import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acquireLock } from "../lib/lock.ts";

const lockPath = () => join(mkdtempSync(join(tmpdir(), "lock-")), ".lock");

describe("acquireLock", () => {
  test("only one of two starts gets the lock, and releasing lets the next in", () => {
    const p = lockPath();
    const first = acquireLock(p);
    expect(first).not.toBeNull();
    expect(readFileSync(p, "utf8")).toBe(String(process.pid));
    expect(acquireLock(p)).toBeNull(); // our own pid is alive
    first!();
    expect(existsSync(p)).toBe(false);
    expect(acquireLock(p)).not.toBeNull();
  });

  test("a lock left by a dead process is taken over, and the takeover guard is cleaned up", () => {
    const p = lockPath();
    writeFileSync(p, "999999");
    const got = acquireLock(p, (pid) => pid !== 999999);
    expect(got).not.toBeNull();
    expect(readFileSync(p, "utf8")).toBe(String(process.pid));
    expect(existsSync(`${p}.takeover`)).toBe(false);
  });

  test("a lock held by a live process is respected", () => {
    const p = lockPath();
    writeFileSync(p, "4242");
    expect(acquireLock(p, () => true)).toBeNull();
    expect(readFileSync(p, "utf8")).toBe("4242");
  });

  test("a second starter that read the same dead pid cannot delete the lock the first one just took", () => {
    const p = lockPath();
    writeFileSync(p, "999999");
    // Starter B arrives while A is mid-takeover (A holds the guard): B must not touch the lock.
    writeFileSync(`${p}.takeover`, "1");
    expect(acquireLock(p, (pid) => pid !== 999999)).toBeNull();
    expect(readFileSync(p, "utf8")).toBe("999999"); // untouched by B
    // A finishes (guard released after it took the lock) and the lock now names a live owner: B backs off.
    writeFileSync(p, "4242");
    unlinkSync(`${p}.takeover`);
    expect(acquireLock(p, (pid) => pid === 4242)).toBeNull();
    expect(readFileSync(p, "utf8")).toBe("4242");
  });

  test("the lock is re-read under the guard: a starter whose dead-pid read is stale backs off", () => {
    const p = lockPath();
    writeFileSync(p, "999999");
    // The pid is dead on the first check only; by the time the guard is held, a live run owns the lock.
    let calls = 0;
    const isAlive = (pid: number) => {
      calls++;
      if (pid === 999999) return false;
      return true;
    };
    writeFileSync(p, "4242"); // a live starter took it between our look and our guard
    expect(acquireLock(p, isAlive)).toBeNull();
    expect(readFileSync(p, "utf8")).toBe("4242");
    expect(calls).toBeGreaterThan(0);
  });

  test("a takeover guard left by a dead starter is cleared once it is old", () => {
    const p = lockPath();
    writeFileSync(p, "999999");
    writeFileSync(`${p}.takeover`, "1");
    const old = new Date(Date.now() - 60_000);
    utimesSync(`${p}.takeover`, old, old);
    expect(acquireLock(p, (pid) => pid !== 999999)).not.toBeNull();
    expect(existsSync(`${p}.takeover`)).toBe(false);
  });
});
