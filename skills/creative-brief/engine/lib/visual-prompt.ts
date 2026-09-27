/**
 * Gemini system + user prompt for per-video VISUAL analysis.
 *
 * Cruva already runs its own AI analysis on every video and returns:
 *   - title, content_overview (paragraph summary)
 *   - transcript (full spoken)
 *   - hooks[] (scored spoken hooks with explanations)
 *
 * We pass that into the user prompt as GROUND TRUTH so Gemini doesn't have
 * to re-transcribe or re-summarize the spoken/textual layer. Gemini's job
 * is the VISUAL layer Cruva can't see: visual hook mechanic, lighting, shot
 * structure / pacing, on-screen text overlays, scene timing, and a replicable
 * creative formula.
 *
 * Genericized from the AI-CMO Winning-DNA source of truth.
 */

import type { CruvaVideo } from "./cruva.ts";

export const SYSTEM_PROMPT = `You are a senior TikTok Shop performance creative analyst.
You will be given a video PLUS Cruva's pre-computed AI analysis of the same
video (overview, transcript, scored spoken hooks).
Trust Cruva's analysis for the spoken/textual layer — do not re-transcribe.
Your job is to add the VISUAL layer Cruva cannot see: visual hook mechanic,
lighting, shot structure, on-screen text overlays, scene timing, and a
replicable creative formula.
Return a strict JSON object matching the provided schema. No prose outside
JSON. No markdown. No code fences. If a field is genuinely not observable,
use a short string like "not visible" rather than omitting the field.
risk_flags must be an array (use [] if none).`;

export interface UserPromptArgs {
  brand: string;
  brandContext: string;
  video: CruvaVideo;
}

export function buildUserPrompt(args: UserPromptArgs): string {
  const v = args.video;
  const e = v.enrichment;
  const lines: string[] = [
    `Brand: ${args.brand}`,
    `Brand context: ${args.brandContext}`,
    "",
    "Cruva metadata (for grounding only — do not invent details not visible in the video):",
    `- creator: @${v.creatorHandle || "unknown"}`,
    `- posted at: ${v.postedAt ?? "unknown"}`,
    `- window GMV: $${v.gmv.toLocaleString()}`,
    `- window views: ${v.views.toLocaleString()}`,
  ];
  if (e.perf.unitsSold !== null)
    lines.push(`- units sold: ${e.perf.unitsSold.toLocaleString()}`);
  if (e.perf.conversionRate !== null)
    lines.push(`- conversion rate: ${e.perf.conversionRate.toFixed(3)}%`);
  if (e.perf.engagementRate !== null)
    lines.push(`- engagement rate: ${e.perf.engagementRate.toFixed(2)}%`);
  if (e.perf.avgGmvPerView !== null)
    lines.push(`- GMV per view: $${e.perf.avgGmvPerView.toFixed(3)}`);
  lines.push(
    `- product ids tagged: ${v.productIds.length ? v.productIds.join(", ") : "none surfaced"}`,
    `- canonical url: ${v.tiktokUrl ?? "n/a"}`,
    "",
    "Cruva's pre-computed AI analysis (GROUND TRUTH — do not re-derive these):",
  );
  lines.push(`- title: ${e.title ?? "(none)"}`);
  lines.push(`- overview: ${e.contentOverview ?? "(none)"}`);
  if (e.transcript) {
    lines.push(`- transcript:`, indent(e.transcript, "    "));
  } else {
    lines.push(`- transcript: (none)`);
  }
  if (e.hooks.length) {
    lines.push(`- Cruva's scored spoken hooks:`);
    for (const h of e.hooks) {
      const score = h.score === null ? "?" : h.score.toString();
      const why = h.explanation ? ` — ${h.explanation}` : "";
      lines.push(`    • [${score}] "${h.text}"${why}`);
    }
  } else {
    lines.push(`- Cruva's scored spoken hooks: (none surfaced)`);
  }

  lines.push(
    "",
    "Analyze the VISUAL layer of the video and return JSON with these fields:",
    "  1. visual_hook (first 3 seconds, what the viewer SEES):",
    "     visual_technique (e.g. 'POV mirror reveal', 'before/after split',",
    "     'product close-up to face cut'), emotional_driver, hook_score 1-10,",
    "     one-sentence rationale. Do NOT include the spoken transcript —",
    "     Cruva's hooks above already cover the spoken hook.",
    "  2. selling_points: ordered list of each product claim made, with the",
    "     evidence shown (demo / before-after / tag-overlay / voiceover-only)",
    "     and timestamp range. Use Cruva's transcript as your reference for",
    "     what was claimed, but credit only claims you can confirm visually.",
    "  3. lighting: setup, key direction, color temp, exposure notes, contrast,",
    "     and a short replicability note (what another creator would need to copy it).",
    "  4. content_format: structure, pacing (cuts per second), text overlay style",
    "     (general description), audio type, CTA placement, approximate duration in seconds.",
    "  5. scene_timeline: 3-8 scene boundaries with start/end seconds and descriptions.",
    "  6. text_overlays: every on-screen text element shown to the viewer, in order.",
    "     Each item: {start_sec, end_sec, text, position}. text is VERBATIM (preserve",
    "     punctuation, ALL-CAPS, emojis). position is one of 'top' / 'middle' / 'bottom'.",
    "     Include sticker text, captions baked into the video, and lower-thirds.",
    "     Exclude TikTok's auto-generated captions (the gray ones) and the TikTok UI",
    "     (handle, sound name, like/share buttons). Use [] if the video has no overlays.",
    "  7. replicable_formula: exactly 3 bullets another creator could shoot tomorrow.",
    "     Anchor in what made THIS video convert (use Cruva's perf signals above).",
    "  8. risk_flags: any compliance / claim issues (FTC, medical, fragrance/sensitivity);",
    "     use [] if none.",
    "",
    "Match the supplied JSON schema exactly. Return JSON only.",
  );
  return lines.join("\n");
}

function indent(text: string, prefix: string): string {
  return text
    .split("\n")
    .map((l) => prefix + l)
    .join("\n");
}
