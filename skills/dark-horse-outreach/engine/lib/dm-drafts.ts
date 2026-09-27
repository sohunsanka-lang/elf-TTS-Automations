/**
 * dm-drafts: 2-3 DM variants per creator tier, as a DRAFT for human review.
 *
 * Keyed: the Anthropic call below (`callAnthropic` + its four constants) is
 * lifted VERBATIM from the library outreach skill (engine/lib/outreach-copy.ts).
 * Only the prompt changed.
 *
 * Keyless: no ANTHROPIC_API_KEY -> `writeMergeRequest()` writes merge-request.md
 * (system prompt + user prompt, one section per non-empty tier) for the
 * in-session model to answer into dm-drafts.md. Mirrors creative-brief.
 *
 * Nothing here sends anything, and nothing here talks to the shop platform.
 */

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { TIER_LABEL, TIER_ORDER, type Tier } from "./tiers.ts";
import type { Prospect } from "./dark-horses.ts";
import type { ScoutWindows } from "./windows.ts";
import { weekLabel } from "./windows.ts";
import { fmtCompact, fmtMoney, pct } from "./metrics.ts";

// ---- lifted verbatim from the library outreach engine -------------------- //
const ANTHROPIC_BASE = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
const ANTHROPIC_MODEL = "claude-sonnet-5";
const MAX_TOKENS = 3_000;
// -------------------------------------------------------------------------- //

export const MAX_DM_CHARS = 450;
/** Handles listed per tier in the prompt. */
export const TOP_PER_TIER = 8;

export interface Offer {
  product_name: string;
  brand_one_liner: string;
  sample_offer: string;
  commission_pct: number | null;
}

export interface DraftParams {
  brand: string;
  offer: Offer;
  windows: ScoutWindows;
  tiers: Record<Tier, Prospect[]>;
}

export const DM_SYSTEM_PROMPT = `You are a senior creator-outreach copywriter for a TikTok Shop brand.
You write short direct messages the brand's team sends BY HAND to creators who are
ramping fast on a similar product in the same category. Every message is a draft a
human reviews before anything is sent.

Voice rules:
- Sound like a thoughtful person at the brand, plain and human.
- Lead with why this creator: they are growing fast in this category right now.
- One clear ask and one simple next step. Cut all filler.
- Each variant takes a different approach: one short and direct, one
  warm and personal, one offer-led around the sample.
- Match the tier: micro creators get warmth and a low-effort yes; mid creators get
  momentum and a partnership frame; big creators get brevity and respect for their time.

Hard rules (a draft that breaks one is rejected):
- Body at most 450 characters.
- Use the token {{handle}} for the creator's handle. Never type a real handle.
- Never name a competitor brand or product. Refer to the category instead.
- Never name any software vendor, tool or platform other than TikTok.
- No health, medical, weight, energy, hydration or performance claims. Describe the
  product only with the one-liner you are given.
- Mention commission only if a commission rate is given; never invent one.
- No em-dashes. No "X, not Y" constructions. No emojis.

Output is plain markdown in the exact structure the user message gives. No JSON, no
code fences, no preamble.`;

function tierLines(rows: Prospect[]): string[] {
  return rows.slice(0, TOP_PER_TIER).map((r) =>
    `- @${r.handle}: ${fmtCompact(r.follower_cnt)} followers, ${fmtMoney(r.week1_gmv)} to ${fmtMoney(r.week2_gmv)} ` +
    `(+${pct(r.growth)}) on a competitor product, ` +
    `categories: ${r.category.slice(0, 3).join(", ") || "n/a"}`,
  );
}

export function nonEmptyTiers(tiers: Record<Tier, Prospect[]>): Tier[] {
  return TIER_ORDER.filter((t) => tiers[t].length > 0);
}

/** Deterministic: same params in, same prompt out. */
export function buildDraftPrompt(p: DraftParams): string {
  const tiers = nonEmptyTiers(p.tiers);
  const commission = p.offer.commission_pct == null
    ? "not set (do not mention a rate)"
    : `${p.offer.commission_pct}%`;
  const out: string[] = [
    `Brand: ${p.brand}`,
    `Product: ${p.offer.product_name}`,
    `One-liner (the only product description you may use): ${p.offer.brand_one_liner}`,
    `Sample offer: ${p.offer.sample_offer}`,
    `Commission: ${commission}`,
    `Windows: week 1 ${weekLabel(p.windows.week1)}, week 2 ${weekLabel(p.windows.week2)}`,
    "",
    "The creators below grew their sales of a competitor's product week over week.",
    "Write 2 or 3 variants PER TIER. Each variant body must work for every creator in",
    "that tier, so use {{handle}} and never a real handle.",
    "",
  ];
  for (const t of tiers) {
    out.push(`## Tier: ${TIER_LABEL[t]}, ${p.tiers[t].length} creators`, "", ...tierLines(p.tiers[t]), "");
  }
  out.push(
    "Produce exactly this markdown (one tier block per tier listed above, in the same order):",
    "",
    `# ${tiers.length * 3} DM drafts for ${p.brand}: ${p.offer.product_name}`,
    "",
    "## <tier label>",
    "",
    "### Variant 1: Short and direct",
    "When to use: <one line>",
    "",
    "Body:",
    "<message body, at most 450 characters, uses {{handle}}>",
    "",
    "### Variant 2: Warm and personal",
    "When to use: <one line>",
    "",
    "Body:",
    "<message body>",
    "",
    "### Variant 3: Sample-led",
    "When to use: <one line>",
    "",
    "Body:",
    "<message body, must mention the sample offer>",
    "",
    "## Send notes",
    "- <which tier to start with and why, from the numbers above>",
    "- <what never to claim>",
    "- <when to follow up if no reply>",
  );
  return out.join("\n");
}

// ---- lifted verbatim from the library outreach engine -------------------- //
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
// -------------------------------------------------------------------------- //

/** Keyed path: returns the drafts markdown (a DRAFT; the pipeline never sends it). */
export async function genDmDrafts(p: DraftParams, apiKey: string): Promise<{ markdown: string; model: string }> {
  const prompt = buildDraftPrompt(p);
  console.log(`Calling ${ANTHROPIC_MODEL} for DM drafts...`);
  const resp = await callAnthropic(apiKey, DM_SYSTEM_PROMPT, prompt);
  const text = resp.content.find((c) => c.type === "text" && c.text)?.text;
  if (!text) throw new Error("Anthropic returned no text content.");
  return { markdown: text.trim(), model: ANTHROPIC_MODEL };
}

/** Keyless path: the request the in-session model answers into dm-drafts.md. */
export function buildMergeRequest(p: DraftParams): string {
  const tiers = nonEmptyTiers(p.tiers);
  return [
    `# Merge request: ${p.brand} DM drafts, ${tiers.length} tier(s), week ending ${p.windows.lastSat}`,
    "",
    "No `ANTHROPIC_API_KEY` was set, so the engine did NOT call the API. The scout ran and",
    "the poach list is written next to this file.",
    "",
    "**What to do:** answer the prompt below yourself and write the markdown to",
    "`dm-drafts.md` in this folder. 2 or 3 variants per tier, each body at most 450",
    "characters, `{{handle}}` token, no em-dashes, no health claims, no vendor or",
    "competitor names. Nothing is sent: a human reviews every draft.",
    "",
    "## System prompt",
    "",
    "```",
    DM_SYSTEM_PROMPT,
    "```",
    "",
    "## User prompt",
    "",
    "```",
    buildDraftPrompt(p),
    "```",
    "",
  ].join("\n");
}

export async function writeMergeRequest(p: DraftParams, outDir: string): Promise<string> {
  await mkdir(outDir, { recursive: true });
  const path = join(outDir, "merge-request.md");
  await writeFile(path, buildMergeRequest(p));
  return path;
}

// ---- draft lint: the copy rules, checked -------------------------------- //

/** Checked across the whole file. */
const BANNED_ANYWHERE: Array<[RegExp, string]> = [
  [/\u2014/, "em-dash"],
  [/cruva/i, "vendor name"],
];
/** Checked in message bodies only (send notes may say what never to claim). */
const BANNED_IN_BODY: Array<[RegExp, string]> = [
  [/\b(hydrat\w*|recover\w*|muscle\w*|energ\w*|weight|fat[- ]?burn\w*|immun\w*|boost\w*|detox\w*|heal\w*|cure\w*)\b/i, "health or performance claim"],
];

/** Every `Body:` block in a drafts markdown file. */
export function extractBodies(markdown: string): string[] {
  const out: string[] = [];
  const lines = markdown.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]!.trim() !== "Body:") continue;
    const body: string[] = [];
    for (let j = i + 1; j < lines.length && !/^(#{1,3} |Body:\s*$|When to use:)/.test(lines[j]!); j++) body.push(lines[j]!);
    out.push(body.join("\n").trim());
  }
  return out;
}

/** Problems with a drafts file; empty = clean. */
export function lintDrafts(markdown: string): string[] {
  const problems: string[] = [];
  const bodies = extractBodies(markdown);
  if (bodies.length === 0) problems.push("no Body: blocks found");
  bodies.forEach((b, i) => {
    if (b.length > MAX_DM_CHARS) problems.push(`body ${i + 1}: ${b.length} chars (max ${MAX_DM_CHARS})`);
    if (!b.includes("{{handle}}")) problems.push(`body ${i + 1}: missing {{handle}}`);
    for (const [re, what] of BANNED_IN_BODY) {
      const m = re.exec(b);
      if (m) problems.push(`body ${i + 1}: ${what}: "${m[0]}"`);
    }
  });
  for (const [re, what] of BANNED_ANYWHERE) {
    const m = re.exec(markdown);
    if (m) problems.push(`${what}: "${m[0]}"`);
  }
  return problems;
}
