/**
 * Schema-drift guard for Cruva API responses.
 *
 * A TypeScript generic on `post<T>()` is a compile-time promise, not a
 * runtime check — if Cruva renames `total_count` to `total`,
 * `post<StatsResponse>()` still returns an object typed as if the old
 * field were there, just `undefined` at that key. Every consumer coalescing
 * with `?? 0` (the scorers do this on load-bearing
 * fields) then scores that metric as a clean zero.
 *
 * This is a WORSE bug shape here than a simple wrong number: per
 * scripts/check-claims.ts's own header, a metric that scores `null`/zero
 * makes its PILLAR RENORMALISE, so a false zero surfaces as a BETTER grade,
 * not a hole. Nothing goes red. The guard exists to make the drift loud at
 * the fetch boundary instead of silent three layers downstream.
 *
 * On a throw here: stop, don't retry the same call, and follow
 * skills/_reference/llm-guardrails.md rule 10 (self-correct: one live probe
 * or one hand-recorded MCP call, adopt what it says, finish the task, then
 * write the correction back per rule 11) — the error message below prints
 * that loop so it reaches the agent at the point it's needed.
 */

export class SchemaDriftError extends Error {
  constructor(context: string, missingKeys: string[], observedKeys: string[]) {
    super(
      `Cruva API drift in ${context}: response was 2xx but missing key(s) [${missingKeys.join(", ")}]. ` +
        `Observed keys instead: [${observedKeys.join(", ")}]. Do not proceed on an undefined/zeroed value. ` +
        `Per llm-guardrails.md rule 10: (1) stop, (2) re-check live — bun scripts/probe-cruva.ts --only <id>, ` +
        `or re-call the one MCP tool by hand, (3) adopt what the live call says over what any doc/type says, ` +
        `(4) finish the task on the corrected basis and disclose the change, (5) write it back per rule 11 — ` +
        `the reference doc, the type here, and reference/DRIFT-LOG.md.`,
    );
    this.name = "SchemaDriftError";
  }
}

/**
 * Assert `keys` are all PRESENT on `obj` (not `undefined`). A `null` VALUE is
 * legal and does not throw — many Cruva fields are documented-nullable
 * (`VideoRow.roi: number | null`); a missing KEY is drift,
 * a null value is a legitimate answer. Pass `optional` to skip keys that are
 * genuinely sometimes-absent by design (not by drift).
 */
export function requireKeys<T extends Record<string, unknown>>(
  obj: T | null | undefined,
  keys: readonly string[],
  context: string,
  opts?: { optional?: readonly string[] },
): T {
  if (obj == null) throw new SchemaDriftError(context, keys as string[], []);
  const optional = new Set(opts?.optional ?? []);
  const missing = keys.filter((k) => !optional.has(k) && !(k in obj));
  if (missing.length) throw new SchemaDriftError(context, missing, Object.keys(obj));
  return obj;
}

/**
 * Same check, on the FIRST ROW of a response array. Catches a whole-response
 * field rename (row 0's key is gone) without flagging a legitimate per-row
 * null on row 4,102 — checking every row would be both slower and wrong,
 * since a genuinely-nullable field being null on some rows is not drift.
 * Returns `rows` unchanged (including any empty array — see expectNonEmpty
 * for when zero rows itself should be treated as suspicious).
 */
export function requireRowKeys<T extends Record<string, unknown>>(
  rows: readonly T[],
  keys: readonly string[],
  context: string,
): readonly T[] {
  if (!rows.length) return rows;
  requireKeys(rows[0], keys, `${context} (row 0 of ${rows.length})`);
  return rows;
}

/**
 * Opt-in only, and rarely the right call in this repo: "an empty window is
 * not an absent field" — most Cruva surfaces legitimately return zero
 * rows for a quiet window. Use this ONLY where zero
 * rows is impossible by construction (e.g. `GET /account/shops` for an
 * account known to have at least one brand), never as a general-purpose
 * "did I get data" check.
 */
export function expectNonEmpty<T>(rows: readonly T[], context: string): readonly T[] {
  if (!rows.length) {
    throw new SchemaDriftError(context, ["<non-empty array expected>"], []);
  }
  return rows;
}
