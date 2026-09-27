/**
 * api-guard — schema-drift guard for vendor API responses (Cruva, Euka, ...).
 *
 * A 2xx response missing an expected field, or an envelope shape nobody
 * recognizes, is NOT the same as that field/row-set being legitimately empty.
 * Vendor APIs have renamed/reshaped fields before without a version bump;
 * silently `?? 0`-ing a missing key or `[]`-ing an unrecognizable envelope
 * produces a clean, confident, WRONG client deliverable instead of an error.
 * Use requireKeys() at the fetch boundary for any field the downstream logic
 * ranks/decides on; `?? 0` stays fine for genuinely-optional fields
 * (documented as such).
 *
 * On a throw here: stop, don't retry the same call, and follow the
 * self-correction loop in reference/FRESHNESS.md §5 — probe the live shape,
 * then write the correction back (§6) before trusting this field or envelope
 * again.
 *
 * Vendored per-engine so this skill folder stays a self-contained
 * copy-and-run unit — see CLAUDE.md's self-containment rule. Named
 * vendor-neutrally (not CruvaSchemaDriftError) because this library ships
 * skills against more than one vendor API.
 */

export class SchemaDriftError extends Error {
  constructor(context: string, detail: string) {
    super(
      `API drift in ${context}: ${detail}. ` +
      `Do not proceed on a zeroed/undefined value or an empty-by-default array. ` +
      `Run /cruva-probe (or the relevant vendor probe / MCP census) to confirm the current shape, ` +
      `then update reference/<vendor>/ per FRESHNESS.md before re-running.`
    );
    this.name = "SchemaDriftError";
  }
}

/** Throws SchemaDriftError if any of `keys` is missing/undefined on `obj`. Returns `obj`. */
export function requireKeys<T extends Record<string, unknown>>(
  obj: T | null | undefined,
  keys: readonly (keyof T)[],
  context: string
): T {
  if (obj == null) {
    throw new SchemaDriftError(
      context,
      `expected an object with keys [${keys.join(", ")}], got ${obj === null ? "null" : "undefined"}`
    );
  }
  const missing = keys.filter((k) => obj[k] === undefined);
  if (missing.length) {
    throw new SchemaDriftError(context, `response was present but missing key(s) [${missing.join(", ")}]`);
  }
  return obj;
}

/** Throws SchemaDriftError if `arr` is empty when the caller expects known-nonzero data. */
export function expectNonEmpty<T>(arr: T[] | null | undefined, context: string): T[] {
  if (!arr || arr.length === 0) {
    throw new SchemaDriftError(
      context,
      `expected a non-empty array but got ${arr ? "an empty one" : "null/undefined"}`
    );
  }
  return arr;
}

/**
 * Thrown by an envelope unwrapper specifically when NO recognized row key
 * exists anywhere in the response — i.e. the shape itself is unrecognized,
 * not merely empty. Distinguish this from a legitimately empty array: a
 * recognized key holding `[]` is a normal answer for many endpoints (an
 * exhausted page, a quiet window) and must NOT throw. A guard that throws on
 * both looks identical in a quick manual check but breaks every
 * legitimately-empty response in production.
 */
export class UnrecognizedEnvelopeError extends SchemaDriftError {
  constructor(context: string, topLevelKeys: string[]) {
    super(
      context,
      `2xx response but no recognized row key found anywhere in the envelope ` +
      `(top-level keys seen: [${topLevelKeys.join(", ") || "<none>"}]) — the envelope shape has ` +
      `likely changed`
    );
  }
}
