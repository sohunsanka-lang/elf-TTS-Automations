// lib/brief-data.ts — turn the Winning-DNA teardown (+ optional cross-shop Cruva
// baseline) into the brief-data the render consumes (stage 3).
//
// Self-contained: imports only node builtins + sibling types. READ-ONLY: hits
// Anthropic only. The Anthropic key is passed in as `apiKey` (default var
// ANTHROPIC_API_KEY).
//
// The DNA object is the PERFORMANCE grounding: real winning hooks, hero claims, the
// format recipe, and the what's-working / what's-not read derived from actual videos
// (Cruva metrics + transcripts + the Gemini visual pass).
//
// Market context arrives as `researchNotes` — a markdown file Claude writes IN SESSION
// using its own web search, every claim carrying an inline source. There is no research
// API and no key for it: the skill does the searching, the engine just consumes the
// notes. Notes are cited, so they can back a brief claim; the operator's
// `positioning_hypothesis` / `brand_context` are declared intent and cannot.

import type { WinningDna, AnalyzedVideoLite } from "./dna-prompt.ts";

const ANTHROPIC_BASE = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
// Sonnet tier (cost-appropriate for high-volume copy work); current id.
const ANTHROPIC_MODEL = "claude-sonnet-5";
const MAX_TOKENS = 8_000;

/** A winner card for the render's "STUDY THE WINNERS" zone, cited back to real rows. */
export interface WinnerCard {
  rank: number;
  handle: string;
  gmv: number;
  views: number;
  watch_url: string | null;
  thumbnail_url: string | null;
  /** Named by the Gemini visual pass when it ran; null when it did not. */
  pattern_name: string | null;
  why_it_won: string | null;
  /** The visual pass's step-by-step "how to copy this" list; empty when it did not run. */
  replicable_formula: string[];
  visual_analysis_present: boolean;
}

export interface BuildBriefParams {
  brand: string;
  region: string;
  productName: string;
  productUrl?: string;
  positioningHypothesis?: string;
  /** The scoped product's Winning-DNA rollup. Null when the DNA leg was skipped. */
  dna: WinningDna | null;
  /** The analyzed winners behind that DNA (Cruva rows + optional Gemini analysis). */
  analyzed: AnalyzedVideoLite[];
  /** Optional cross-shop /intelligence baseline. Null when cruva_brand_id is unset. */
  baseline: unknown | null;
  /**
   * Market-context notes gathered in-session by Claude's web search (markdown, each
   * claim carrying an inline source). Null when the research step was skipped.
   */
  researchNotes: string | null;
  /** True when the Gemini per-video visual pass actually ran. */
  visualPresent: boolean;
  /** Required only to CALL Anthropic. Omit when you just want the prompt built. */
  apiKey?: string;
}

export interface BuildBriefResult {
  brief: unknown;
  winners: WinnerCard[];
  model: string;
  dnaPresent: boolean;
  baselinePresent: boolean;
  visualPresent: boolean;
  researchPresent: boolean;
  usage: { input_tokens: number; output_tokens: number };
}

export const MERGE_SYSTEM_PROMPT = `You are a senior creator-marketing strategist for a
TikTok Shop agency. Your job is to turn a Winning-DNA teardown of the shop's OWN
top-performing videos into a single per-product creative brief that a creator
actually receives as a one-page visual.

Source hierarchy, strictly:
1. THE DNA — measured. Real videos, real GMV, real transcripts, and (when the
   visual pass ran) a frame-level teardown of what the winners actually do. This
   is the spine of the brief and the source of most lines in it.
2. THE RESEARCH NOTES — cited. Market positioning, objections, and competitor
   context gathered by web search, where each claim carries its source inline. Use
   these to fill gaps the DNA leaves. When you use one, carry its source through
   into the evidence string — the render prints it as a citation.
3. THE OPERATOR CONTEXT — declared. The brand context and positioning hypothesis
   the operator wrote by hand. Stated intent, NOT evidence: it may shape tone and
   framing, but it never becomes a cited claim.
   (A supplementary raw-rows baseline may also be present.)

When the DNA and the research disagree, THE DNA WINS — it is this shop's measured
reality, the notes are the wider market.

If the research notes are absent, you have NO basis for competitor comparisons,
category statistics, review counts, or claims about what shoppers generally believe.
DO NOT produce them from memory. Where a field would need outside knowledge you were
not given, derive it from the DNA or leave it generic — an honest generic line is
correct, an invented specific one is a defect.

Every hero selling point and the winning hook must be traceable to the DNA or to a
cited research note. The evidence must name its basis (top-video GMV, a recurring
hook pattern, a claim recurring across winners, or the note's source). Never invent
a metric and never cite a source that is not in your inputs.

Bias toward sharpness, not coverage. Pick the strongest few inputs, drop the rest.

Output a SINGLE JSON object matching the schema in the user message. No prose,
no markdown fences, no commentary — just the JSON.`;

/**
 * Build the merge user-prompt. Exported so the CLI can write it to `merge-request.md`
 * when no Anthropic key is set — the in-session Claude answers it instead of the API.
 */
export function buildMergePrompt(p: BuildBriefParams): string {
  const dnaBlock = p.dna
    ? `WINNING DNA (measured — the shop's own top videos for this product):\n\`\`\`json\n${JSON.stringify(p.dna, null, 2)}\n\`\`\``
    : p.analyzed.length
      ? `WINNING DNA ROLLUP: not run (no Anthropic key was set when the engine fetched). ` +
        `This is NOT missing data — the raw winners below are fully measured (real GMV, real ` +
        `transcripts${p.visualPresent ? ", plus the Gemini visual teardown" : ""}). Derive the ` +
        `winning hooks, hero claims, format recipe, and creator archetype yourself from them, ` +
        `and set \`dna_present: true\` — you are doing the rollup inline.`
      : `WINNING DNA: not available, and no winners were fetched either. ` +
        `Mark \`dna_present: false\` and lean on the research notes alone, keeping the ` +
        `format recipe to category norms rather than asserting a measured pattern.`;

  const winnersBlock = p.analyzed.length
    ? `THE WINNERS BEHIND THAT DNA (rank-ordered; \`analysis\` is the Gemini visual ` +
      `teardown and is null when the visual pass did not run):\n\`\`\`json\n${JSON.stringify(
        p.analyzed.map((a) => ({
          rank: a.rank,
          handle: a.video.creatorHandle,
          gmv: a.video.gmv,
          views: a.video.views,
          url: a.video.tiktokUrl,
          transcript: a.video.enrichment?.transcript ?? null,
          hooks: a.video.enrichment?.hooks ?? null,
          visual: a.analysis,
        })),
        null,
        2,
      )}\n\`\`\``
    : `THE WINNERS: none fetched.`;

  const researchBlock = p.researchNotes
    ? `RESEARCH NOTES (gathered by web search in this session; each claim carries its ` +
      `source — carry that source through into any evidence you draw from it):\n` +
      `${p.researchNotes}`
    : `RESEARCH NOTES: none gathered for this run. You have no market-context input — do ` +
      `not produce competitor comparisons, category statistics, or review counts from memory.`;

  const baselineBlock = p.baseline
    ? `SUPPLEMENTARY BASELINE (cross-shop /intelligence rows):\n\`\`\`json\n${JSON.stringify(p.baseline, null, 2)}\n\`\`\``
    : `SUPPLEMENTARY BASELINE: not provided (standard-tier key or not configured). ` +
      `This is expected and is NOT a gap — the DNA above is the real performance read.`;

  const visualNote = p.visualPresent
    ? `The Gemini visual pass RAN. You may assert visual specifics (lighting, framing, ` +
      `text overlays, scene pacing) — they are observed from the actual clips.`
    : `The Gemini visual pass DID NOT run. Do NOT assert lighting, framing, overlay, or ` +
      `pacing specifics as observed. Derive the format recipe from transcripts and hooks ` +
      `only, and keep those fields explicitly generic.`;

  return [
    `Brand: ${p.brand} (${p.region})`,
    `Product: ${p.productName}${p.productUrl ? ` — ${p.productUrl}` : ""}`,
    `Positioning hypothesis: ${p.positioningHypothesis ?? "(none provided)"}`,
    "",
    visualNote,
    "",
    dnaBlock,
    "",
    winnersBlock,
    "",
    researchBlock,
    "",
    baselineBlock,
    "",
    "Produce a single JSON object with these fields, exactly:",
    "",
    "{",
    `  "dna_present": <boolean>,`,
    `  "research_present": <boolean>,`,
    `  "baseline_present": <boolean>,`,
    `  "visual_analysis_present": <boolean>,`,
    // price/rating are RENDERED (the product band under the hook). They were read
    // by scripts/render-brief.ts but never requested here, so an API-key run shipped
    // two empty lines where a hand-filled run had them.
    `  "product": { "name": <string>, "url": <string|null>, "positioning": <string>,`,
    `               "price": <string|null — e.g. "$54 · 22 servings · $2.45/serving">,`,
    `               "rating": <string|null — e.g. "4.7 from 1,919 reviews (brand site, YYYY-MM-DD)">;`,
    `               both null unless a source states them — never estimate a price or a rating> },`,
    `  "winning_hook": <string — the single sharpest hook, <=120 chars, voice-ready.`,
    `                   Ground it in the DNA's winning_hooks when present>,`,
    `  "winning_hook_evidence": <string <=140 chars — the measured basis for that hook`,
    `                   (which winner(s), what metric). The render prints this as a citation>,`,
    `  "hero_selling_points": [    // <=4, ranked by what actually converted`,
    `    { "claim": <string <=80 chars>,`,
    `      "evidence": <string <=140 chars — name the source: a DNA hero_claim, a winner's`,
    `                   GMV, a pattern recurring across winners, or a cited research note`,
    `                   (carry the note's source into this string)>,`,
    `      "source": "dna" | "research" | "baseline" }`,
    `  ],`,
    `  "creator_archetype": <string — one short sentence describing who this brief targets;`,
    `                        ground in the DNA's creator_archetype when present>,`,
    `  "format_recipe": {`,
    `    "structure": <string — e.g. "Problem->Demo->Payoff" or "POV->Reveal">,`,
    `    "pacing":    <string — e.g. "fast cuts, ~1.5 cuts/sec">,`,
    `    "lighting":  <string — only specific if the visual pass ran; else category-generic>,`,
    `    "cta":       <string — e.g. "end-card with shop link + free-sample hook">,`,
    `    "length":    <string — e.g. "22-35s">,`,
    `    "location":  <string>,`,
    `    "angle":     <string>`,
    `  },`,
    `  "shot_list": [   // 3-5 shots, ORDERED. The render prints these as a numbered list.`,
    `    <string <=100 chars — one concrete shot direction per entry>`,
    `  ],`,
    `  "what_to_avoid": [   // <=3, from the DNA's what_is_not_working + any cited objections`,
    `    <string <=100 chars>`,
    `  ],`,
    `  "objection_handlers": [   // <=3, hardest objections only`,
    `    { "objection": <string <=80 chars>, "rebuttal": <string <=140 chars> }`,
    `  ],`,
    `  "tips": {   // the render's LIGHT / FRAME / CUT strip — one short grounded line each`,
    `    "light": <string <=90 chars>, "frame": <string <=90 chars>, "cut": <string <=90 chars>`,
    `  },`,
    `  "notes_for_copywriter": <string — 2-3 sentences on tone, what NOT to say, sensitivities>`,
    "}",
    "",
    "Return ONLY the JSON object. No markdown fences. No commentary.",
  ].join("\n");
}

interface AnthropicResponse {
  content: Array<{ type: string; text?: string }>;
  usage: { input_tokens: number; output_tokens: number };
}

async function callAnthropic(
  apiKey: string,
  system: string,
  user: string,
): Promise<AnthropicResponse> {
  const res = await fetch(ANTHROPIC_BASE, {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": ANTHROPIC_VERSION,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: ANTHROPIC_MODEL,
      max_tokens: MAX_TOKENS,
      system,
      messages: [{ role: "user", content: user }],
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Anthropic ${ANTHROPIC_MODEL} -> HTTP ${res.status}: ${text.slice(0, 500)}`);
  }
  return JSON.parse(text) as AnthropicResponse;
}

function extractJson(raw: string): unknown {
  let s = raw.trim();
  if (s.startsWith("```")) {
    s = s.replace(/^```(?:json)?\s*\n?/, "").replace(/\n?```\s*$/, "");
  }
  return JSON.parse(s);
}

/**
 * Build the top-3 winner cards the render's "STUDY THE WINNERS" zone prints.
 * Pulled straight from the analyzed rows — never model-generated — so every card
 * carries a real handle, a real metric, and a real watch link.
 */
export function buildWinnerCards(analyzed: AnalyzedVideoLite[], limit = 3): WinnerCard[] {
  return analyzed
    .filter((a) => a.video)
    .slice(0, limit)
    .map((a) => ({
      rank: a.rank,
      handle: a.video.creatorHandle,
      gmv: a.video.gmv,
      views: a.video.views,
      watch_url: a.video.tiktokUrl,
      thumbnail_url: a.video.thumbnailUrl,
      pattern_name: a.analysis?.visual_hook?.visual_technique ?? null,
      why_it_won: a.analysis?.visual_hook?.hook_score_rationale ?? null,
      replicable_formula: a.analysis?.replicable_formula ?? [],
      visual_analysis_present: Boolean(a.analysis),
    }));
}

/**
 * Ask Claude to turn the Winning-DNA teardown (+ cited research notes, + optional baseline)
 * into the single per-product brief object the render consumes. Returns the parsed
 * brief, the real winner cards, and usage/model metadata. The caller persists it.
 */
export async function buildBriefData(p: BuildBriefParams): Promise<BuildBriefResult> {
  if (!p.apiKey) {
    throw new Error(
      "buildBriefData needs an Anthropic key. For the keyless path, build the prompt with " +
        "buildMergePrompt() and have the in-session Claude answer it.",
    );
  }
  const prompt = buildMergePrompt(p);
  console.log(`Calling ${ANTHROPIC_MODEL} for the brief merge...`);
  const resp = await callAnthropic(p.apiKey!, MERGE_SYSTEM_PROMPT, prompt);

  const textBlock = resp.content.find((c) => c.type === "text" && c.text)?.text;
  if (!textBlock) throw new Error("Anthropic returned no text content.");

  const brief = extractJson(textBlock);
  return {
    brief,
    winners: buildWinnerCards(p.analyzed),
    model: ANTHROPIC_MODEL,
    dnaPresent: Boolean(p.dna),
    baselinePresent: Boolean(p.baseline),
    researchPresent: Boolean(p.researchNotes),
    visualPresent: p.visualPresent,
    usage: resp.usage,
  };
}
