/**
 * Cruva-first rule, ported unchanged from CSC's angle-tracker: when Cruva has already analysed a
 * video, its transcript, on-screen text, hooks, selling points and overview are stored as they are.
 * The video is not downloaded and Gemini never watches it; Gemini only reads that text to pick the
 * theme.
 */

import { toContent, type ContentAnalysis } from "./cruva/content.ts";
import type { Components, StoredText } from "./types.ts";

/** Analysed means Cruva stamped analysis_time AND produced something to read (speech or on-screen text). */
export function hasCruvaAnalysis(c: ContentAnalysis | undefined): c is ContentAnalysis {
  return !!c && !!c.analysis_time && !!(c.transcript?.trim() || c.on_screen_text?.trim());
}

export const contentFromRow = (row: Record<string, unknown> | undefined): ContentAnalysis | undefined => (row ? toContent(row) : undefined);

/** The components Cruva supplies, stored verbatim. Content type is left null: Cruva has no field that stands in for it. */
export function cruvaComponents(c: ContentAnalysis): Components {
  const topHook = [...c.hooks].sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
  return {
    transcript: c.transcript,
    on_screen_text: c.on_screen_text,
    language: c.language,
    hook: topHook?.hook ?? null,
    selling_points: c.top_selling_points.length ? c.top_selling_points.map((s) => s.selling_point) : null,
    content_angle: c.content_overview,
    content_type: null,
    tone: c.tone,
  };
}

/** The text block the model reads to pick the theme. */
export function cruvaText(c: ContentAnalysis, caption: string): string {
  const parts: string[] = [];
  if (c.transcript) parts.push(`TRANSCRIPT: ${c.transcript}`);
  if (c.on_screen_text) parts.push(`ON-SCREEN TEXT: ${c.on_screen_text}`);
  const hook = cruvaComponents(c).hook;
  if (hook) parts.push(`HOOK: ${hook}`);
  if (c.top_selling_points.length) parts.push(`SELLING POINTS: ${c.top_selling_points.map((s) => s.selling_point).join("; ")}`);
  if (c.content_overview) parts.push(`OVERVIEW: ${c.content_overview}`);
  if (caption) parts.push(`CAPTION: ${caption}`);
  return parts.join("\n");
}

/** A Gemini analysis worth classifying again from text: the video was watched once and its components are stored. */
export const hasStoredText = (p: StoredText | undefined): p is StoredText =>
  !!p && p.source === "gemini" && !!(p.transcript?.trim() || p.on_screen_text?.trim());

/** The text block for classifying a watched video again without watching it. */
export function storedTextBlock(p: StoredText, caption: string): string {
  const parts: string[] = [];
  if (p.transcript) parts.push(`TRANSCRIPT: ${p.transcript}`);
  if (p.on_screen_text) parts.push(`ON-SCREEN TEXT: ${p.on_screen_text}`);
  if (p.hook) parts.push(`HOOK: ${p.hook}`);
  if (p.selling_points?.length) parts.push(`SELLING POINTS: ${p.selling_points.join("; ")}`);
  if (p.content_angle) parts.push(`OVERVIEW: ${p.content_angle}`);
  if (caption) parts.push(`CAPTION: ${caption}`);
  return parts.join("\n");
}
