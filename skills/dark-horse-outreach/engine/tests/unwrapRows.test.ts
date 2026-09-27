/**
 * Integration tests for unwrapRows() — the REAL export from fetchers.ts, not a
 * reimplementation.
 *
 * This is the layer whose absence let a real bug ship green: the guard's own
 * unit tests passed while unwrapRows still returned `[]` on an unrecognized
 * envelope at 12 of its 13 call sites. Testing the primitive in isolation
 * proved the primitive worked; it proved nothing about whether anything
 * actually called it.
 *
 * The one rule that must never regress: an EMPTY array under a RECOGNIZED key
 * is a legitimate answer (end of pagination, a shop with zero rows this
 * window) and must NOT throw. Only an envelope with NO recognized key anywhere
 * is schema drift. A "simplification" that throws on both looks correct in a
 * quick manual check and breaks every legitimately-empty response in
 * production.
 */

import { test, expect, describe } from "bun:test";
import { unwrapRows } from "../lib/fetchers.ts";
import { UnrecognizedEnvelopeError, SchemaDriftError } from "../lib/api-guard.ts";

describe("unwrapRows — recognized envelopes (must not throw)", () => {
  test("bare array", () => {
    expect(unwrapRows([{ id: 1 }], "ctx")).toEqual([{ id: 1 }]);
  });

  test("bare EMPTY array", () => {
    expect(unwrapRows([], "ctx")).toEqual([]);
  });

  test("top-level recognized key: { data: [...] }", () => {
    expect(unwrapRows({ data: [{ id: 1 }] }, "ctx")).toEqual([{ id: 1 }]);
  });

  test("CRITICAL: a recognized key holding an EMPTY array does not throw", () => {
    // End-of-pagination looks exactly like this. paginate() breaks on
    // rows.length === 0, so a throw here would break every paginating fetcher
    // on its final page.
    expect(() => unwrapRows({ data: [] }, "ctx")).not.toThrow();
    expect(unwrapRows({ data: [] }, "ctx")).toEqual([]);
  });

  test("nested: { data: { results: [...] } }, including empty", () => {
    expect(unwrapRows({ data: { results: [{ id: 1 }] } }, "ctx")).toEqual([{ id: 1 }]);
    expect(unwrapRows({ data: { results: [], has_more: false } }, "ctx")).toEqual([]);
  });

  test("triple-nested inbox shape: { data: { data: { messages: [...] } } }", () => {
    expect(unwrapRows({ data: { data: { messages: [{ id: 1 }] }, success: true } }, "ctx")).toEqual([{ id: 1 }]);
  });

  test("the other recognized row keys", () => {
    expect(unwrapRows({ affiliates: [{ handle: "a" }] }, "ctx")).toEqual([{ handle: "a" }]);
    expect(unwrapRows({ videos: [] }, "ctx")).toEqual([]);
    expect(unwrapRows({ stats: [{ key: "gmv" }] }, "ctx")).toEqual([{ key: "gmv" }]);
  });
});

describe("unwrapRows — unrecognized envelopes (must throw)", () => {
  test("no recognized key anywhere", () => {
    expect(() => unwrapRows({ totally_new_field: [{ id: 1 }] }, "ctx")).toThrow(UnrecognizedEnvelopeError);
  });

  test("null and non-object bodies", () => {
    expect(() => unwrapRows(null, "ctx")).toThrow(UnrecognizedEnvelopeError);
    expect(() => unwrapRows("a string", "ctx")).toThrow(UnrecognizedEnvelopeError);
    expect(() => unwrapRows(42, "ctx")).toThrow(UnrecognizedEnvelopeError);
  });

  test("empty object with no recognized keys", () => {
    expect(() => unwrapRows({}, "ctx")).toThrow(UnrecognizedEnvelopeError);
  });

  test("UnrecognizedEnvelopeError is catchable as SchemaDriftError", () => {
    // Callers that only care "did the shape drift" shouldn't need to know the
    // subclass — e.g. launch-plan's catch branches on SchemaDriftError.
    expect(() => unwrapRows({ nope: 1 }, "ctx")).toThrow(SchemaDriftError);
  });

  test("the error names the calling context and the observed top-level keys", () => {
    let message = "";
    try {
      unwrapRows({ weird_new_shape: 1, also_weird: 2 }, "fetchShopStats");
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain("fetchShopStats");
    expect(message).toContain("weird_new_shape");
    expect(message).toContain("also_weird");
  });
});
