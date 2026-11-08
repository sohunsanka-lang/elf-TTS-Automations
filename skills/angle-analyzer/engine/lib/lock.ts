import { closeSync, openSync, readFileSync, statSync, unlinkSync, writeSync } from "node:fs";

const pidAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** A takeover guard older than this belongs to a starter that died mid-takeover. */
const GUARD_STALE_MS = 10_000;

function create(path: string): (() => void) | null {
  try {
    const fd = openSync(path, "wx");
    writeSync(fd, String(process.pid));
    closeSync(fd);
    return () => {
      try { unlinkSync(path); } catch { /* already gone */ }
    };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    return null;
  }
}

/**
 * Take this checkout's run lock, or return null when another live run holds it. The file is
 * created with the exclusive flag, so two near-simultaneous starts cannot both succeed.
 *
 * Replacing a lock left by a dead process is the delicate step: two starters can both read the dead
 * pid, and the second one's unlink would otherwise delete the lock the first one just took. So a
 * takeover first needs the exclusive `<path>.takeover` guard, and re-reads the lock under that guard
 * before removing it. Only one starter holds the guard at a time, so only one can replace the lock.
 *
 * This protects one checkout only. Runs on different machines are kept apart by the database lock
 * (`Store.acquireLock`).
 */
export function acquireLock(path: string, isAlive: (pid: number) => boolean = pidAlive): (() => void) | null {
  const first = create(path);
  if (first) return first;

  const guardPath = `${path}.takeover`;
  let releaseGuard = create(guardPath);
  if (!releaseGuard) {
    // Someone else is mid-takeover, or died doing it. A guard that old is stale: clear it once.
    try {
      if (Date.now() - statSync(guardPath).mtimeMs > GUARD_STALE_MS) unlinkSync(guardPath);
    } catch { /* gone already */ }
    releaseGuard = create(guardPath);
    if (!releaseGuard) return null;
  }
  try {
    // Under the guard: is the lock still held by a live process? (It may have been replaced or released since our first look.)
    let pid = NaN;
    try { pid = Number(readFileSync(path, "utf8")); } catch { /* removed since: fall through and create */ }
    if (Number.isFinite(pid) && isAlive(pid)) return null;
    try { unlinkSync(path); } catch { /* already gone */ }
    return create(path);
  } finally {
    releaseGuard();
  }
}
