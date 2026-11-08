import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { briefTag, briefTagOf, checkThemes, CONTENT_TYPES, loadBrief, promptVersion, responseSchema, systemInstruction, themeKeys, userPrompt } from "../lib/prompt.ts";
import { BRIEFS, config, NO_BRIEFS } from "./helpers.ts";

const c = config();
const brief = loadBrief("2026-10", BRIEFS)!;

describe("prompt, themes only", () => {
  test("opens with the client's brand line and lists every configured theme", () => {
    const s = systemInstruction(c, null, "video");
    expect(s.startsWith(c.brand_line)).toBe(true);
    for (const k of themeKeys(c)) expect(s).toContain(`- ${k}: ${c.themes[k]}`);
  });

  test("no brief: no angle list and no verdict fields", () => {
    for (const mode of ["video", "text"] as const) {
      expect(systemInstruction(c, null, mode)).not.toMatch(/ANGLE "|BRIEF:/);
      const props = Object.keys((responseSchema(c, null, mode) as any).properties);
      for (const k of ["brief_angle", "brief_match", "confidence", "evidence"]) expect(props).not.toContain(k);
    }
  });

  test("video mode asks for every component; text mode for the theme only", () => {
    const v: any = responseSchema(c, null, "video");
    expect(v.required).toEqual(["theme", "transcript", "on_screen_text", "language", "hook", "selling_points", "content_angle", "content_type", "tone"]);
    expect(v.properties.theme.enum).toEqual(themeKeys(c));
    expect(v.properties.content_type.enum).toEqual([...CONTENT_TYPES]);
    expect(Object.keys((responseSchema(c, null, "text") as any).properties)).toEqual(["theme"]);
    expect(userPrompt("text", "TRANSCRIPT: x")).toContain("TRANSCRIPT: x");
  });

  test("theme list is validated", () => {
    expect(() => checkThemes({ only: "one" }, "cfg")).toThrow(/at least two/);
    expect(() => checkThemes({ "Bad Key": "x", ok: "y" }, "cfg")).toThrow(/snake_case/);
    expect(() => checkThemes({ a: "", b: "y" }, "cfg")).toThrow(/no description/);
    expect(() => checkThemes(c.themes, "cfg")).not.toThrow();
  });
});

describe("prompt, brief mode", () => {
  test("a month with a brief carries every angle in the brief's own words, plus the verdict fields", () => {
    const s = systemInstruction(c, brief, "text");
    for (const a of brief.angles) {
      expect(s).toContain(`ANGLE "${a.key}": ${a.name} (product: ${a.product})`);
      expect(s).toContain(a.concept);
    }
    const schema: any = responseSchema(c, brief, "text");
    expect(schema.properties.brief_angle.enum).toEqual(["night_routine", "glow_test", "none"]);
    expect(schema.required).toEqual(["theme", "brief_angle", "brief_match", "confidence", "evidence"]);
  });

  test("loadBrief: missing month is null; a wrong month or a 'none' key is refused", () => {
    expect(loadBrief("2026-11", BRIEFS)).toBeNull();
    expect(loadBrief("2026-10", NO_BRIEFS)).toBeNull();
    const d = mkdtempSync(join(tmpdir(), "briefs-"));
    writeFileSync(join(d, "2026-12.json"), JSON.stringify({ ...brief, month: "2026-11" }));
    expect(() => loadBrief("2026-12", d)).toThrow(/expected "2026-12"/);
    writeFileSync(join(d, "2027-01.json"), JSON.stringify({ ...brief, month: "2027-01", angles: [{ ...brief.angles[0], key: "none" }] }));
    expect(() => loadBrief("2027-01", d)).toThrow(/never "none"/);
  });

  test("version: stable; the brief tag changes when the brief arrives or is edited, the prompt hash when themes change", () => {
    expect(promptVersion(c, null)).toBe(promptVersion(c, null));
    expect(promptVersion(c, null)).toMatch(/^angle-v1:[0-9a-f]{8}:no-brief$/);
    expect(promptVersion(c, brief)).toMatch(/^angle-v1:[0-9a-f]{8}:2026-10:[0-9a-f]{8}$/);
    expect(briefTagOf(promptVersion(c, brief))).toBe(briefTag(brief));
    const edited = { ...brief, overview: "changed" };
    expect(briefTag(edited)).not.toBe(briefTag(brief));
    const base = (v: string) => v.split(":")[1];
    expect(base(promptVersion(c, brief))).toBe(base(promptVersion(c, null)));
    expect(base(promptVersion({ ...c, themes: { ...c.themes, extra: "x" } }, null))).not.toBe(base(promptVersion(c, null)));
  });
});
