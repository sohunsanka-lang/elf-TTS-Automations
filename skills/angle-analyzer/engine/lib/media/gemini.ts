/**
 * Gemini generateContent with a video sent inline (base64) or text only, returning token usage.
 * Vendored from CSC-TTS-Automations `lib/media/gemini.ts` (main 2ee6b48), trimmed to the inline
 * and text paths; the Files API upload path is not used here.
 *
 * Auth: the key goes in the `?key=` query string (an `Authorization: Bearer` header 401s, see
 * reference/gemini/gemini-notes.md). Errors never echo the request URL, because it carries the key.
 * Neither function retries; wrap calls in `withRetry` from ./retry.ts.
 */

export const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com";
export const GEMINI_ANALYZE_TIMEOUT_MS = 180_000;

export type MediaResolution = "MEDIA_RESOLUTION_LOW" | "MEDIA_RESOLUTION_MEDIUM" | "MEDIA_RESOLUTION_HIGH";
export type ThinkingLevel = "minimal" | "low" | "medium" | "high";

/** Commercial TikTok Shop video already cleared by TikTok moderation; body close-ups trip the default thresholds. */
export const SAFETY_SETTINGS_OFF = [
  { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
  { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
  { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
  { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
] as const;

export interface GeminiUsage {
  promptTokens: number;
  outputTokens: number;
  thoughtTokens: number;
}

/**
 * Gemini answered (HTTP 200, so the call was billed) but the answer cannot be used: no text part, or
 * text that is not JSON. The usage the API reported travels with the error so the caller can still
 * charge the call to the spend ledger; an answer nobody can read costs the same as one that parses.
 */
export class UnreadableAnswerError extends Error {
  constructor(message: string, readonly usage: GeminiUsage) {
    super(message);
    this.name = "UnreadableAnswerError";
  }
}

export interface GenerateResult {
  json: unknown;
  usage: GeminiUsage;
}

export interface GenerateArgs {
  apiKey: string;
  model: string;
  systemInstruction: string;
  userPrompt: string;
  responseSchema: unknown;
  /** Applies to video input only. */
  mediaResolution?: MediaResolution;
  /** Only sent when set. */
  thinkingLevel?: ThinkingLevel;
  temperature?: number;
  fetcher?: typeof fetch;
}

export interface GenerateFromInlineVideoArgs extends GenerateArgs {
  videoBytes: Uint8Array;
  mimeType?: string;
}

async function generate(args: GenerateArgs, media: { mimeType: string; base64: string } | null): Promise<GenerateResult> {
  const fetcher = args.fetcher ?? fetch;
  const parts: unknown[] = [];
  if (media) parts.push({ inline_data: { mime_type: media.mimeType, data: media.base64 } });
  parts.push({ text: args.userPrompt });
  const generationConfig: Record<string, unknown> = {
    responseMimeType: "application/json",
    responseSchema: args.responseSchema,
    temperature: args.temperature ?? 0,
  };
  if (media) generationConfig.mediaResolution = args.mediaResolution ?? "MEDIA_RESOLUTION_LOW";
  if (args.thinkingLevel) generationConfig.thinkingConfig = { thinkingLevel: args.thinkingLevel };
  const res = await fetcher(`${GEMINI_BASE_URL}/v1beta/models/${args.model}:generateContent?key=${args.apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: args.systemInstruction }] },
      contents: [{ role: "user", parts }],
      safetySettings: SAFETY_SETTINGS_OFF,
      generationConfig,
    }),
    signal: AbortSignal.timeout(GEMINI_ANALYZE_TIMEOUT_MS),
  });
  if (!res.ok) {
    // Never echo the request URL: it carries the key.
    throw new Error(`Gemini generateContent HTTP ${res.status}: ${(await res.text()).slice(0, 500)}`);
  }
  const body = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  };
  const u = body.usageMetadata ?? {};
  const usage = { promptTokens: u.promptTokenCount ?? 0, outputTokens: u.candidatesTokenCount ?? 0, thoughtTokens: u.thoughtsTokenCount ?? 0 };
  const text = body.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof text !== "string") throw new UnreadableAnswerError(`Gemini returned no text part: ${JSON.stringify(body).slice(0, 500)}`, usage);
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (err) {
    throw new UnreadableAnswerError(`Gemini returned non-JSON text: ${text.slice(0, 300)} (${(err as Error).message})`, usage);
  }
  return { json, usage };
}

export function generateFromInlineVideo(args: GenerateFromInlineVideoArgs): Promise<GenerateResult> {
  return generate(args, { mimeType: args.mimeType ?? "video/mp4", base64: Buffer.from(args.videoBytes).toString("base64") });
}

export function generateFromText(args: GenerateArgs): Promise<GenerateResult> {
  return generate(args, null);
}
