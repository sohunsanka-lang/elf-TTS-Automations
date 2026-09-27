/**
 * Unit tests for the vendored api-guard.ts schema-drift guard.
 *
 * This module is the enforcement point for FRESHNESS.md §4 ("success with the
 * wrong shape IS a failure") — if requireKeys/expectNonEmpty stop distinguishing
 * a missing key from a legitimate falsy value, a renamed API field silently
 * becomes a zero again, which is the exact bug this convention exists to catch.
 */

import { test, expect, describe } from "bun:test";
import {
  SchemaDriftError,
  UnrecognizedEnvelopeError,
  requireKeys,
  expectNonEmpty,
} from "../lib/api-guard.ts";

describe("requireKeys", () => {
  test("throws SchemaDriftError when a required key is missing (undefined)", () => {
    const row = { ad_spend: 120, orders: 4 };
    expect(() => requireKeys(row, ["ad_spend", "orders", "cost_per_order"] as any, "test row")).toThrow(
      SchemaDriftError
    );
  });

  test("the thrown error names the missing key(s)", () => {
    const row = { ad_spend: 120 };
    try {
      requireKeys(row, ["ad_spend", "orders", "cost_per_order"] as any, "test row");
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(SchemaDriftError);
      expect((e as Error).message).toContain("orders");
      expect((e as Error).message).toContain("cost_per_order");
      expect((e as Error).message).not.toContain("ad_spend, orders"); // ad_spend was present, must not be listed as missing
    }
  });

  test("does NOT throw when a key is present but 0", () => {
    const row = { ad_spend: 0, orders: 0 };
    expect(() => requireKeys(row, ["ad_spend", "orders"] as any, "test row")).not.toThrow();
  });

  test("does NOT throw when a key is present but null", () => {
    const row = { cost_per_order: null };
    expect(() => requireKeys(row, ["cost_per_order"] as any, "test row")).not.toThrow();
  });

  test("does NOT throw when a key is present but empty string", () => {
    const row = { handle: "" };
    expect(() => requireKeys(row, ["handle"] as any, "test row")).not.toThrow();
  });

  test("does NOT throw when a key is present but false", () => {
    const row = { is_active: false };
    expect(() => requireKeys(row, ["is_active"] as any, "test row")).not.toThrow();
  });

  test("returns the object unchanged when all keys are present", () => {
    const row = { a: 1, b: 2 };
    expect(requireKeys(row, ["a", "b"] as any, "test row")).toBe(row);
  });

  test("throws when the object itself is null or undefined", () => {
    expect(() => requireKeys(null as any, ["a"] as any, "test row")).toThrow(SchemaDriftError);
    expect(() => requireKeys(undefined as any, ["a"] as any, "test row")).toThrow(SchemaDriftError);
  });
});

describe("expectNonEmpty", () => {
  test("throws SchemaDriftError on an empty array", () => {
    expect(() => expectNonEmpty([], "test list")).toThrow(SchemaDriftError);
  });

  test("throws on null/undefined", () => {
    expect(() => expectNonEmpty(null as any, "test list")).toThrow(SchemaDriftError);
    expect(() => expectNonEmpty(undefined as any, "test list")).toThrow(SchemaDriftError);
  });

  test("does NOT throw on a populated array, and returns it unchanged", () => {
    const rows = [{ id: 1 }, { id: 2 }];
    expect(expectNonEmpty(rows, "test list")).toBe(rows);
  });
});

describe("SchemaDriftError", () => {
  test("is a real Error subclass with name SchemaDriftError", () => {
    const err = new SchemaDriftError("ctx", "k1 went missing");
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("SchemaDriftError");
    expect(err.message).toContain("ctx");
    expect(err.message).toContain("k1");
  });
});

describe("UnrecognizedEnvelopeError", () => {
  test("is a SchemaDriftError subclass, so a single catch handles both", () => {
    const err = new UnrecognizedEnvelopeError("fetchThing", ["foo", "bar"]);
    expect(err).toBeInstanceOf(SchemaDriftError);
    expect(err).toBeInstanceOf(Error);
  });

  test("keeps name SchemaDriftError — instanceof is the discriminator, not name", () => {
    const err = new UnrecognizedEnvelopeError("fetchThing", ["foo"]);
    expect(err.name).toBe("SchemaDriftError");
  });

  test("names the context and the OBSERVED top-level keys", () => {
    const err = new UnrecognizedEnvelopeError("fetchThing", ["foo", "bar"]);
    expect(err.message).toContain("fetchThing");
    expect(err.message).toContain("foo");
    expect(err.message).toContain("bar");
  });

  test("renders an empty key list readably rather than as blank", () => {
    const err = new UnrecognizedEnvelopeError("fetchThing", []);
    expect(err.message).toContain("<none>");
  });
});
