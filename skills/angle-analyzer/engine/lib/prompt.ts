/**
 * The analysis prompt and Gemini's structured-output schema, built from the client config (brand
 * line, theme list) and, when the video's month has one, that month's creative brief. Merged from
 * CAKES' content-analyzer `prompt.ts` (components + theme) and CSC's angle-tracker `brief.ts`
 * (brief angles + verdict). The angle text is the brief's own words; nothing here adds an angle.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { AnalyzerConfig, Brief, BriefMatch, Mode } from "./types.ts";

/** Bump when the instructions change in a way the hashes below would not capture. */
export const PROMPT_BASE_VERSION = "angle-v1";

export const CONTENT_TYPES = ["talking head", "demo", "greenscreen", "voiceover", "text only", "skit", "unboxing", "try-on", "other"] as const;
export const MATCHES: BriefMatch[] = ["strong", "partial", "none"];

type PromptConfig = Pick<AnalyzerConfig, "brand_line" | "themes">;

export const themeKeys = (c: Pick<AnalyzerConfig, "themes">) => Object.keys(c.themes);

/** Refuse a theme list the schema cannot carry. */
export function checkThemes(themes: Record<string, string>, where: string): void {
  const keys = Object.keys(themes ?? {});
  if (keys.length < 2) throw new Error(`${where}: themes needs at least two keys`);
  for (const k of keys) {
    if (!/^[a-z][a-z0-9_]*$/.test(k)) throw new Error(`${where}: theme key "${k}" must be snake_case`);
    if (!themes[k]?.trim()) throw new Error(`${where}: theme "${k}" has no description`);
  }
}

export function loadBrief(month: string, dir: string): Brief | null {
  const p = join(dir, `${month}.json`);
  if (!existsSync(p)) return null;
  const b = JSON.parse(readFileSync(p, "utf8")) as Brief;
  if (b.month !== month) throw new Error(`${p}: month is "${b.month}", expected "${month}"`);
  if (!Array.isArray(b.angles) || b.angles.length === 0) throw new Error(`${p}: no angles`);
  const keys = b.angles.map((a) => a.key);
  if (new Set(keys).size !== keys.length || keys.includes("none")) throw new Error(`${p}: angle keys must be unique and never "none"`);
  return b;
}

function angleBlock(a: Brief["angles"][number]): string {
  return [
    `ANGLE "${a.key}": ${a.name} (product: ${a.product})`,
    `  Angle: ${a.angle}`,
    `  Concept: ${a.concept}`,
    `  Hook ideas: ${a.hookIdeas.map((h) => `"${h}"`).join(" | ")}`,
    ...(a.visualHook ? [`  Visual hook: ${a.visualHook}`] : []),
    `  What to show: ${a.whatToShow}`,
    `  CTA: ${a.cta}`,
  ].join("\n");
}

export function systemInstruction(c: PromptConfig, brief: Brief | null, mode: Mode): string {
  const lines: string[] = [
    mode === "video"
      ? `${c.brand_line} You are given the video itself: its speech, its on-screen text and its visuals.`
      : `${c.brand_line} You are given text only: what the video says and shows, as transcribed or described, plus its caption.`,
  ];
  if (mode === "video") {
    lines.push(
      "Report what the video contains, in the creator's own words where you can: the transcript (verbatim speech, in the language spoken; empty string if there is no speech), the on-screen text, the hook (the first few seconds, spoken or shown), the selling points made, the creative idea of the video in one sentence, the content type and the tone.",
    );
  }
  lines.push("", "theme: pick the one key that best describes what the video is about:", ...themeKeys(c).map((k) => `- ${k}: ${c.themes[k]}`));
  if (brief) {
    lines.push("", `BRIEF: ${brief.title}`, brief.overview, "", "The brief's angles, in the brief's own words:", ...brief.angles.map(angleBlock), "");
    lines.push(
      "Decide whether the video follows one of these angles.",
      "- Match the IDEA, not the words. Creators paraphrase, speak another language, or carry the idea visually or in on-screen text only. All of that counts.",
      '- brief_angle is the angle key the video follows, or "none" when it follows none of them (a general review, haul, unboxing, routine, or any other idea).',
      '- brief_match: "strong" when the angle is the video\'s main message; "partial" when the angle is present but is not the main message; "none" when brief_angle is "none".',
      "- A video follows an angle only when it carries that angle as the brief describes it. Judge each angle against its own Angle and Concept text above.",
      "- confidence is 0 to 1: how sure you are of brief_angle and brief_match.",
      '- evidence is at most 25 words. When the video follows an angle, quote what was said or shown (transcript or on-screen text). When brief_angle is "none", say in one short sentence what the video is actually about.',
    );
  }
  return lines.join("\n");
}

export function userPrompt(mode: Mode, text?: string): string {
  return mode === "video" ? "Analyse this video and return the JSON." : `Analyse this video from the text below and return the JSON.\n\n${text ?? ""}`;
}

const S = (description: string) => ({ type: "STRING", description });

/** Text mode asks for the theme (and the verdict) only: the components come from Cruva or an earlier watch. */
export function responseSchema(c: PromptConfig, brief: Brief | null, mode: Mode): unknown {
  const properties: Record<string, unknown> = { theme: { type: "STRING", enum: themeKeys(c) } };
  const required: string[] = ["theme"];
  if (mode === "video") {
    Object.assign(properties, {
      transcript: S("Verbatim speech in the language spoken. Empty string if no speech."),
      on_screen_text: S("All readable on-screen text, joined with ' / '. Empty string if none."),
      language: S("ISO 639-1 code of the spoken language, e.g. en, es. Empty string if no speech."),
      hook: S("The first few seconds, spoken or shown, in one short line."),
      selling_points: { type: "ARRAY", items: { type: "STRING" }, description: "Product selling points the video makes." },
      content_angle: S("The creative idea of the video in one sentence."),
      content_type: { type: "STRING", enum: [...CONTENT_TYPES] },
      tone: S("Tone in one or two words."),
    });
    required.push("transcript", "on_screen_text", "language", "hook", "selling_points", "content_angle", "content_type", "tone");
  }
  if (brief) {
    Object.assign(properties, {
      brief_angle: { type: "STRING", enum: [...brief.angles.map((a) => a.key), "none"] },
      brief_match: { type: "STRING", enum: [...MATCHES] },
      confidence: { type: "NUMBER", description: "0 to 1" },
      evidence: S("At most 25 words quoting what was said or shown."),
    });
    required.push("brief_angle", "brief_match", "confidence", "evidence");
  }
  return { type: "OBJECT", properties, required };
}

const h8 = (x: unknown) => createHash("sha1").update(JSON.stringify(x)).digest("hex").slice(0, 8);

/** The brief half of a version: "no-brief", or "<month>:<hash of the brief>". */
export const briefTag = (brief: Brief | null) => (brief ? `${brief.month}:${h8(brief)}` : "no-brief");

/**
 * Stored on every analysis row: `angle-v1:<prompt hash>:<brief tag>`. The prompt hash covers the
 * brand line, theme list and schema; the brief tag changes when a month's brief arrives or is edited.
 */
export function promptVersion(c: PromptConfig, brief: Brief | null): string {
  const base = h8([systemInstruction(c, null, "video"), systemInstruction(c, null, "text"), responseSchema(c, null, "video"), responseSchema(c, null, "text")]);
  return `${PROMPT_BASE_VERSION}:${base}:${briefTag(brief)}`;
}

/** The brief tag of a stored version string (everything after the prompt hash). */
export const briefTagOf = (version: string) => version.split(":").slice(2).join(":");
