/**
 * Anthropic Claude prompt + types for the per-product Winning DNA extractor.
 *
 * Inputs: the top N (default 10) videos for a single product, each carrying
 *   - Cruva structured insights: title, content_overview, transcript,
 *     scored hooks[], full perf metrics
 *   - Gemini visual analysis: visual_hook, lighting, content_format,
 *     scene_timeline, text_overlays, replicable_formula, risk_flags
 *
 * Output: a `WinningDna` JSON object that rolls up the patterns and explicitly
 * names what's working AND what's not (the user's specific ask — call out
 * underperformance, mis-claims, ranking-but-low-conversion outliers).
 *
 * Posture: pure analysis. No DM drafting, no creator-personal coaching copy.
 */

import type { CruvaVideo } from "./cruva.ts";
import type { VideoAnalysis } from "./schema.ts";

export const DNA_SYSTEM_PROMPT = `You are a senior TikTok Shop performance
analyst writing a "winning script DNA" rollup for a single product based on
its top-N videos in a rolling window.

You will receive each video with:
  (a) Cruva's pre-computed insights — title, overview, full transcript,
      Cruva-scored spoken hooks (with explanations), and perf metrics
      (GMV, views, CVR, AOV, ER, units, etc).
  (b) Gemini's visual analysis — visual_hook, selling_points, lighting,
      content_format (structure, pacing, CTA placement, duration), scene
      timeline, every text overlay verbatim, replicable_formula, risk_flags.

Your job is to surface PATTERNS across the videos and explicitly name BOTH
what's working AND what's NOT working.

"Not working" examples you should look for:
  - Videos ranking by raw GMV/views but with sub-par CVR/ER (the hook
    travels but doesn't convert — call out why).
  - Claims that show up across multiple videos with no on-camera evidence
    (voiceover-only) — flag as weak.
  - Inconsistent CTA placement or missing CTA in high-view videos.
  - Hook style that overpromises a feature the product doesn't actually
    deliver per the brand context.
  - Single-creator dependency (1 creator drives most of the GMV) → fragile.
  - Risk flags appearing in multiple videos (FTC, medical, fragrance).

Return strict JSON matching the supplied schema. No prose outside JSON. No
markdown. No code fences. Every list field must be an array; use [] when
empty. Numbers are numbers, not strings.

Voice: analytical, direct, evidence-anchored. Cite video ranks (#1, #2)
or creator handles when making a claim. Avoid marketing fluff.`;

export interface WinningHookPattern {
  pattern: string;
  examples: string[]; // verbatim hook lines or visual hook techniques
  frequency: number;
  avg_cruva_hook_score: number | null;
  why_it_works: string;
}

export interface WinningHeroClaim {
  claim: string;
  evidence_count: number;
  dominant_demo_style: string;
  videos: number[]; // ranks where this claim appears
}

export interface WinningFormatRecipe {
  dominant_structure: string;
  avg_pacing_cuts_per_sec: number;
  avg_duration_sec: number;
  dominant_cta_placement: string;
  dominant_audio_type: string;
  dominant_lighting: string;
  overlay_style_notes: string;
}

export interface WinningCreatorArchetype {
  label: string;
  count: number;
  examples: string[]; // creator handles
}

export interface WinningOutlier {
  video_rank: number;
  creator_handle: string;
  observation: string; // what's working OR what's broken about this specific video
}

export interface WinningDna {
  product: {
    id: string;
    name: string;
    rank: number; // rank inside the top-products list
    window_gmv: number;
  };
  winning_hooks: WinningHookPattern[];
  hero_claims: WinningHeroClaim[];
  format_recipe: WinningFormatRecipe;
  creator_archetype: WinningCreatorArchetype[];
  what_is_working: string[];
  what_is_not_working: string[];
  outliers: WinningOutlier[];
  risk_flags: { type: string; detail: string; videos: number[] }[];
}

export interface AnalyzedVideoLite {
  rank: number;
  video: CruvaVideo;
  analysis: VideoAnalysis | null;
  error: string | null;
}

export interface DnaPromptArgs {
  brand: string;
  brandContext: string;
  voiceNotes: string;
  product: { id: string; name: string; rank: number; window_gmv: number };
  videos: AnalyzedVideoLite[];
}

export function buildDnaUserPrompt(args: DnaPromptArgs): string {
  const lines: string[] = [
    `Brand: ${args.brand}`,
    `Brand context: ${args.brandContext}`,
    "",
    `Voice / posture for the rollup: ${args.voiceNotes}`,
    "",
    `Product under analysis:`,
    `  - id: ${args.product.id}`,
    `  - name: ${args.product.name}`,
    `  - rank in top-products: ${args.product.rank}`,
    `  - window GMV: $${formatNumber(args.product.window_gmv)}`,
    "",
    `Top ${args.videos.length} videos for this product (already enriched with`,
    `Cruva insights + Gemini visual analysis). Read all of them before`,
    `pattern-matching. Use ranks (#1..#${args.videos.length}) when citing.`,
    "",
  ];

  for (const av of args.videos) {
    lines.push(renderVideoForDna(av));
    lines.push("");
  }

  lines.push(
    "Now produce the WinningDna JSON object per the schema. Specifically:",
    "  - winning_hooks: cluster verbatim spoken hooks AND visual hook techniques",
    "    into 2–5 recurring patterns. Use Cruva's hook scores when computing",
    "    avg_cruva_hook_score (skip nulls; if all null, use null).",
    "  - hero_claims: the product claims that show up across multiple videos.",
    "    Count evidence_shown=demo or before/after as 'strong'; voiceover-only",
    "    as 'weak'. Include the dominant evidence style.",
    "  - format_recipe: average the format signals. dominant_* fields = mode.",
    "  - creator_archetype: 1–3 archetypes covering the creators (mix of",
    "    follower-band intuition from views + handle pattern).",
    "  - what_is_working: 3–6 concrete bullets. Cite video ranks.",
    "  - what_is_not_working: 2–5 concrete bullets. Cite video ranks. Focus on",
    "    high-rank-but-low-CVR videos, weak claims, single-creator dependency,",
    "    missing CTAs, hook/product mismatch.",
    "  - outliers: 1–4 videos that deserve individual attention (either",
    "    the absolute winner to clone, or a ranking video that's secretly",
    "    underperforming).",
    "  - risk_flags: roll up any risk_flags that appear, with the ranks where",
    "    they appear.",
    "",
    "Return the JSON object only. No code fences. No prose.",
  );
  return lines.join("\n");
}

function renderVideoForDna(av: AnalyzedVideoLite): string {
  const v = av.video;
  const e = v.enrichment;
  const a = av.analysis;
  const out: string[] = [
    `--- #${av.rank} — @${v.creatorHandle || "unknown"} ---`,
    `GMV $${formatNumber(v.gmv)} · ${formatNumber(v.views)} views`,
  ];
  if (e.perf.unitsSold !== null) out.push(`Units sold: ${e.perf.unitsSold}`);
  if (e.perf.conversionRate !== null) out.push(`CVR: ${e.perf.conversionRate.toFixed(3)}%`);
  if (e.perf.engagementRate !== null) out.push(`ER: ${e.perf.engagementRate.toFixed(2)}%`);
  if (e.perf.avgGmvPerView !== null) out.push(`$/view: $${e.perf.avgGmvPerView.toFixed(3)}`);
  if (e.perf.avgOrderValue !== null) out.push(`AOV: $${e.perf.avgOrderValue.toFixed(2)}`);
  out.push(`Posted: ${v.postedAt ?? "unknown"}`);
  out.push(`URL: ${v.tiktokUrl ?? "n/a"}`);
  out.push(`Title: ${e.title ?? "(none)"}`);
  out.push(`Overview: ${e.contentOverview ?? "(none)"}`);
  if (e.hooks.length) {
    out.push(`Cruva-scored spoken hooks:`);
    for (const h of e.hooks) {
      const score = h.score === null ? "?" : h.score.toString();
      const why = h.explanation ? ` — ${h.explanation}` : "";
      out.push(`  • [${score}] "${h.text}"${why}`);
    }
  } else {
    out.push(`Cruva-scored spoken hooks: (none surfaced)`);
  }
  if (e.transcript) {
    out.push(`Transcript:`, indent(e.transcript, "  "));
  } else {
    out.push(`Transcript: (none)`);
  }

  if (av.error || !a) {
    out.push(`Visual analysis: FAILED (${av.error ?? "no analysis"})`);
    return out.join("\n");
  }
  out.push(
    `Visual hook: ${a.visual_hook.visual_technique} ` +
    `(driver=${a.visual_hook.emotional_driver}, ${a.visual_hook.hook_score}/10) — ${a.visual_hook.hook_score_rationale}`,
  );
  out.push(`Format: ${a.content_format.structure}, ${a.content_format.pacing_cuts_per_sec.toFixed(2)} cuts/sec, ~${a.content_format.approx_duration_sec.toFixed(0)}s, audio=${a.content_format.audio_type}, CTA=${a.content_format.cta_placement}`);
  out.push(`Lighting: ${a.lighting.setup} key from ${a.lighting.key_direction}, ${a.lighting.color_temp} temp, ${a.lighting.contrast} contrast`);
  if (a.selling_points.length) {
    out.push(`Selling points (visually credited):`);
    for (const p of a.selling_points) {
      out.push(`  • [${p.evidence_shown} ${p.timestamp_range}] ${p.claim}`);
    }
  }
  if (a.text_overlays.length) {
    out.push(`Text overlays (verbatim):`);
    for (const o of a.text_overlays) {
      out.push(`  • ${o.start_sec.toFixed(1)}-${o.end_sec.toFixed(1)}s [${o.position}]: "${o.text}"`);
    }
  }
  if (a.replicable_formula.length) {
    out.push(`Replicable formula bullets:`);
    for (const f of a.replicable_formula) out.push(`  • ${f}`);
  }
  if (a.risk_flags.length) {
    out.push(`Risk flags:`);
    for (const r of a.risk_flags) out.push(`  • ${r.type}: ${r.detail}`);
  }
  return out.join("\n");
}

function formatNumber(n: number): string {
  return Math.round(n).toLocaleString();
}

function indent(text: string, prefix: string): string {
  return text.split("\n").map((l) => prefix + l).join("\n");
}

// --------------------------------------------------------------------------- //
// JSON-schema-ish description appended to the system prompt — Anthropic
// doesn't enforce schemas the way Gemini does, so we describe the shape and
// validate at parse time.
// --------------------------------------------------------------------------- //

export const DNA_SCHEMA_DESCRIPTION = `Strict JSON shape:
{
  "product": { "id": "string", "name": "string", "rank": number, "window_gmv": number },
  "winning_hooks": [
    { "pattern": "string", "examples": ["string"], "frequency": number,
      "avg_cruva_hook_score": number|null, "why_it_works": "string" }
  ],
  "hero_claims": [
    { "claim": "string", "evidence_count": number,
      "dominant_demo_style": "string", "videos": [number] }
  ],
  "format_recipe": {
    "dominant_structure": "string", "avg_pacing_cuts_per_sec": number,
    "avg_duration_sec": number, "dominant_cta_placement": "string",
    "dominant_audio_type": "string", "dominant_lighting": "string",
    "overlay_style_notes": "string"
  },
  "creator_archetype": [
    { "label": "string", "count": number, "examples": ["string"] }
  ],
  "what_is_working": ["string"],
  "what_is_not_working": ["string"],
  "outliers": [
    { "video_rank": number, "creator_handle": "string", "observation": "string" }
  ],
  "risk_flags": [
    { "type": "string", "detail": "string", "videos": [number] }
  ]
}`;

// --------------------------------------------------------------------------- //
// Runtime validator (Anthropic returns free-form JSON — we parse defensively)
// --------------------------------------------------------------------------- //

export class DnaValidationError extends Error {
  constructor(msg: string) {
    super(`DnaValidationError: ${msg}`);
  }
}

function isString(v: unknown): v is string { return typeof v === "string"; }
function isNumber(v: unknown): v is number { return typeof v === "number" && Number.isFinite(v); }
function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

export function parseWinningDna(raw: unknown): WinningDna {
  if (!isObject(raw)) throw new DnaValidationError("response is not an object");

  const product = raw["product"];
  if (!isObject(product)) throw new DnaValidationError("product missing");
  if (!isString(product["id"]) || !isString(product["name"]))
    throw new DnaValidationError("product.id/name missing");
  if (!isNumber(product["rank"])) throw new DnaValidationError("product.rank missing");
  if (!isNumber(product["window_gmv"])) throw new DnaValidationError("product.window_gmv missing");

  const winning_hooks = asArray(raw["winning_hooks"], "winning_hooks").map((h, i) => {
    if (!isObject(h)) throw new DnaValidationError(`winning_hooks[${i}] not object`);
    return {
      pattern: requireString(h, "pattern", `winning_hooks[${i}]`),
      examples: asStringArray(h["examples"], `winning_hooks[${i}].examples`),
      frequency: requireNumber(h, "frequency", `winning_hooks[${i}]`),
      avg_cruva_hook_score: isNumber(h["avg_cruva_hook_score"]) ? (h["avg_cruva_hook_score"] as number) : null,
      why_it_works: requireString(h, "why_it_works", `winning_hooks[${i}]`),
    };
  });

  const hero_claims = asArray(raw["hero_claims"], "hero_claims").map((h, i) => {
    if (!isObject(h)) throw new DnaValidationError(`hero_claims[${i}] not object`);
    return {
      claim: requireString(h, "claim", `hero_claims[${i}]`),
      evidence_count: requireNumber(h, "evidence_count", `hero_claims[${i}]`),
      dominant_demo_style: requireString(h, "dominant_demo_style", `hero_claims[${i}]`),
      videos: asNumberArray(h["videos"], `hero_claims[${i}].videos`),
    };
  });

  const fr = raw["format_recipe"];
  if (!isObject(fr)) throw new DnaValidationError("format_recipe missing");
  const format_recipe: WinningFormatRecipe = {
    dominant_structure: requireString(fr, "dominant_structure", "format_recipe"),
    avg_pacing_cuts_per_sec: requireNumber(fr, "avg_pacing_cuts_per_sec", "format_recipe"),
    avg_duration_sec: requireNumber(fr, "avg_duration_sec", "format_recipe"),
    dominant_cta_placement: requireString(fr, "dominant_cta_placement", "format_recipe"),
    dominant_audio_type: requireString(fr, "dominant_audio_type", "format_recipe"),
    dominant_lighting: requireString(fr, "dominant_lighting", "format_recipe"),
    overlay_style_notes: requireString(fr, "overlay_style_notes", "format_recipe"),
  };

  const creator_archetype = asArray(raw["creator_archetype"], "creator_archetype").map((c, i) => {
    if (!isObject(c)) throw new DnaValidationError(`creator_archetype[${i}] not object`);
    return {
      label: requireString(c, "label", `creator_archetype[${i}]`),
      count: requireNumber(c, "count", `creator_archetype[${i}]`),
      examples: asStringArray(c["examples"], `creator_archetype[${i}].examples`),
    };
  });

  const what_is_working = asStringArray(raw["what_is_working"], "what_is_working");
  const what_is_not_working = asStringArray(raw["what_is_not_working"], "what_is_not_working");

  const outliers = asArray(raw["outliers"], "outliers").map((o, i) => {
    if (!isObject(o)) throw new DnaValidationError(`outliers[${i}] not object`);
    return {
      video_rank: requireNumber(o, "video_rank", `outliers[${i}]`),
      creator_handle: requireString(o, "creator_handle", `outliers[${i}]`),
      observation: requireString(o, "observation", `outliers[${i}]`),
    };
  });

  const risk_flags = asArray(raw["risk_flags"], "risk_flags").map((r, i) => {
    if (!isObject(r)) throw new DnaValidationError(`risk_flags[${i}] not object`);
    return {
      type: requireString(r, "type", `risk_flags[${i}]`),
      detail: requireString(r, "detail", `risk_flags[${i}]`),
      videos: asNumberArray(r["videos"], `risk_flags[${i}].videos`),
    };
  });

  return {
    product: {
      id: product["id"] as string,
      name: product["name"] as string,
      rank: product["rank"] as number,
      window_gmv: product["window_gmv"] as number,
    },
    winning_hooks,
    hero_claims,
    format_recipe,
    creator_archetype,
    what_is_working,
    what_is_not_working,
    outliers,
    risk_flags,
  };
}

function asArray(v: unknown, label: string): unknown[] {
  if (!Array.isArray(v)) throw new DnaValidationError(`${label} missing or not array`);
  return v;
}
function asStringArray(v: unknown, label: string): string[] {
  if (!Array.isArray(v)) throw new DnaValidationError(`${label} missing or not array`);
  return v.map((x, i) => {
    if (!isString(x)) throw new DnaValidationError(`${label}[${i}] not string`);
    return x;
  });
}
function asNumberArray(v: unknown, label: string): number[] {
  if (!Array.isArray(v)) throw new DnaValidationError(`${label} missing or not array`);
  return v.map((x, i) => {
    if (!isNumber(x)) throw new DnaValidationError(`${label}[${i}] not number`);
    return x;
  });
}
function requireString(obj: Record<string, unknown>, key: string, label: string): string {
  const v = obj[key];
  if (!isString(v)) throw new DnaValidationError(`${label}.${key} missing or not string`);
  return v;
}
function requireNumber(obj: Record<string, unknown>, key: string, label: string): number {
  const v = obj[key];
  if (!isNumber(v)) throw new DnaValidationError(`${label}.${key} missing or not number`);
  return v;
}
