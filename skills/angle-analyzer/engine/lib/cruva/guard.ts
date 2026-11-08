/**
 * Schema-drift guard for Cruva responses. Vendored from CSC-TTS-Automations `lib/cruva/guard.ts`
 * (main 2ee6b48). A 2xx response missing a key the engine depends on throws here, at the fetch
 * boundary, instead of turning into a silent zero three layers down.
 */

export class SchemaDriftError extends Error {
  constructor(context: string, missingKeys: string[], observedKeys: string[]) {
    super(
      `Cruva API drift in ${context}: response was 2xx but missing key(s) [${missingKeys.join(", ")}]. ` +
        `Observed keys instead: [${observedKeys.join(", ")}]. Stop, re-check the route live, and record the change in reference/cruva/CHANGELOG.md.`,
    );
    this.name = "SchemaDriftError";
  }
}

/** Assert `keys` are all present on `obj`. A null value is legal; a missing key is drift. */
export function requireKeys<T extends Record<string, unknown>>(obj: T | null | undefined, keys: readonly string[], context: string): T {
  if (obj == null) throw new SchemaDriftError(context, keys as string[], []);
  const missing = keys.filter((k) => !(k in obj));
  if (missing.length) throw new SchemaDriftError(context, missing, Object.keys(obj));
  return obj;
}

/** Same check on the first row of a response array. An empty array passes. */
export function requireRowKeys<T extends Record<string, unknown>>(rows: readonly T[], keys: readonly string[], context: string): readonly T[] {
  if (!rows.length) return rows;
  requireKeys(rows[0], keys, `${context} (row 0 of ${rows.length})`);
  return rows;
}
