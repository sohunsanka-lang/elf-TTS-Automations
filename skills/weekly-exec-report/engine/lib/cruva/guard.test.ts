import { describe, expect, test } from "bun:test";
import { SchemaDriftError, requireKeys, requireRowKeys, expectNonEmpty } from "./guard.ts";

describe("requireKeys", () => {
  test("throws SchemaDriftError when a key is genuinely missing", () => {
    const obj = { totalAffiliateGMV: 100, activeCreators: 5 };
    expect(() => requireKeys(obj, ["totalAffiliateGMV", "activeCreators", "videoConvRate"], "test context")).toThrow(
      SchemaDriftError,
    );
  });

  test("names the missing key(s) in the thrown error message", () => {
    const obj = { a: 1 };
    try {
      requireKeys(obj, ["a", "b", "c"], "test context");
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(SchemaDriftError);
      expect((e as Error).message).toContain("b");
      expect((e as Error).message).toContain("c");
      expect((e as Error).message).toContain("test context");
    }
  });

  test("does NOT throw when a key's value is 0 — a false absence is the exact bug this guard prevents", () => {
    const obj = { totalAffiliateGMV: 0, activeCreators: 0 };
    expect(() => requireKeys(obj, ["totalAffiliateGMV", "activeCreators"], "zero-value test")).not.toThrow();
  });

  test("does NOT throw when a key's value is null (documented-nullable field)", () => {
    const obj = { impressions: null as number | null };
    expect(() => requireKeys(obj, ["impressions"], "null-value test")).not.toThrow();
  });

  test("does NOT throw when a key's value is an empty string", () => {
    const obj = { note: "" };
    expect(() => requireKeys(obj, ["note"], "empty-string test")).not.toThrow();
  });

  test("does NOT throw when a key's value is false", () => {
    const obj = { requireApproval: false };
    expect(() => requireKeys(obj, ["requireApproval"], "false-value test")).not.toThrow();
  });

  test("does NOT throw when a key is explicitly set to undefined (key present, value absent — `in` sees the key)", () => {
    const obj = { a: undefined as unknown };
    expect(() => requireKeys(obj, ["a"], "explicit-undefined test")).not.toThrow();
  });

  test("DOES throw when the key was never set at all (drift, not a legitimate value)", () => {
    const obj = {} as Record<string, unknown>;
    expect(() => requireKeys(obj, ["neverSet"], "truly-absent test")).toThrow(SchemaDriftError);
  });

  test("skips keys named in opts.optional", () => {
    const obj = { required: 1 };
    expect(() => requireKeys(obj, ["required", "sometimesAbsent"], "optional test", { optional: ["sometimesAbsent"] })).not.toThrow();
  });

  test("throws when obj itself is null or undefined", () => {
    expect(() => requireKeys(null, ["a"], "null-obj test")).toThrow(SchemaDriftError);
    expect(() => requireKeys(undefined, ["a"], "undefined-obj test")).toThrow(SchemaDriftError);
  });

  test("returns obj unchanged when all keys are present", () => {
    const obj = { a: 1, b: 2 };
    expect(requireKeys(obj, ["a", "b"], "pass-through test")).toBe(obj);
  });
});

describe("requireRowKeys", () => {
  test("checks only row 0 — a legitimate null on a later row does not throw", () => {
    const rows = [
      { id: "1", gmv: 100 },
      { id: "2", gmv: null as number | null },
      { id: "3", gmv: 50 },
    ];
    expect(() => requireRowKeys(rows, ["id", "gmv"], "later-row-null test")).not.toThrow();
  });

  test("throws when row 0 is missing a required key (whole-response rename)", () => {
    const rows = [{ id: "1", revenue: 100 }]; // "gmv" renamed to "revenue"
    expect(() => requireRowKeys(rows, ["id", "gmv"], "renamed-field test")).toThrow(SchemaDriftError);
  });

  test("the thrown error names the row count in its context", () => {
    const rows = [{ id: "1" }, { id: "2" }, { id: "3" }];
    try {
      requireRowKeys(rows, ["id", "missing"], "row-count test");
      throw new Error("should have thrown");
    } catch (e) {
      expect((e as Error).message).toContain("row 0 of 3");
    }
  });

  test("an empty array passes through without throwing (empty ≠ drift, see expectNonEmpty)", () => {
    const rows: Record<string, unknown>[] = [];
    expect(requireRowKeys(rows, ["id"], "empty-array test")).toBe(rows);
  });

  test("returns rows unchanged when row 0 has all required keys", () => {
    const rows = [{ id: "1", gmv: 100 }];
    expect(requireRowKeys(rows, ["id", "gmv"], "pass-through test")).toBe(rows);
  });
});

describe("expectNonEmpty", () => {
  test("throws SchemaDriftError on an empty array", () => {
    expect(() => expectNonEmpty([], "empty test")).toThrow(SchemaDriftError);
  });

  test("does NOT throw and returns the array unchanged when populated", () => {
    const rows = [{ id: "1" }, { id: "2" }];
    expect(expectNonEmpty(rows, "populated test")).toBe(rows);
  });

  test("a single-element array does not throw", () => {
    const rows = [{ id: "only" }];
    expect(() => expectNonEmpty(rows, "single-element test")).not.toThrow();
  });
});

describe("SchemaDriftError", () => {
  test("is a proper Error subclass with name set", () => {
    const err = new SchemaDriftError("ctx", ["missing1"], ["observed1"]);
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(SchemaDriftError);
    expect(err.name).toBe("SchemaDriftError");
  });

  test("message includes context, missing keys, and observed keys", () => {
    const err = new SchemaDriftError("my context", ["missingA", "missingB"], ["observedX"]);
    expect(err.message).toContain("my context");
    expect(err.message).toContain("missingA");
    expect(err.message).toContain("missingB");
    expect(err.message).toContain("observedX");
  });

  test("message includes the self-correction loop from llm-guardrails rule 10", () => {
    const err = new SchemaDriftError("ctx", ["a"], []);
    expect(err.message).toContain("rule 10");
    expect(err.message).toContain("rule 11");
  });
});
