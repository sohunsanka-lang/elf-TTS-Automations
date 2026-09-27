import { describe, expect, test } from "bun:test";
import { expectNonEmpty, requireKeys, SchemaDriftError, UnrecognizedEnvelopeError } from "./api-guard.ts";

describe("api-guard", () => {
  test("requireKeys passes a complete object through", () => {
    const o = { a: 1, b: 0 };
    expect(requireKeys(o, ["a", "b"], "ctx")).toBe(o);
  });
  test("requireKeys treats 0 and null as present, undefined as missing", () => {
    expect(() => requireKeys({ a: 0, b: null } as Record<string, unknown>, ["a", "b"], "ctx")).not.toThrow();
    expect(() => requireKeys({ a: 1 } as Record<string, unknown>, ["a", "b"], "ctx")).toThrow(SchemaDriftError);
  });
  test("requireKeys throws on null/undefined objects", () => {
    expect(() => requireKeys(null, ["a"], "ctx")).toThrow(/got null/);
    expect(() => requireKeys(undefined, ["a"], "ctx")).toThrow(/got undefined/);
  });
  test("expectNonEmpty throws on empty, passes non-empty", () => {
    expect(() => expectNonEmpty([], "ctx")).toThrow(SchemaDriftError);
    expect(expectNonEmpty([1], "ctx")).toEqual([1]);
  });
  test("UnrecognizedEnvelopeError is a SchemaDriftError naming the keys seen", () => {
    const e = new UnrecognizedEnvelopeError("POST /x", ["foo", "bar"]);
    expect(e).toBeInstanceOf(SchemaDriftError);
    expect(e.message).toContain("foo, bar");
  });
});
