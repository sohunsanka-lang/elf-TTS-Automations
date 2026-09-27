/**
 * Gemini Files API + generateContent helpers.
 *
 *  1. uploadVideo(file)            — POSTs an mp4 to the File API; polls until ACTIVE.
 *  2. analyzeVideo({fileUri, ...}) — calls generateContent with the prompt + structured output schema.
 *  3. deleteFile(name)             — cleans up after the run.
 *
 * Endpoints (v1beta):
 *   POST   /upload/v1beta/files
 *   GET    /v1beta/files/{name}
 *   POST   /v1beta/models/{model}:generateContent
 *   DELETE /v1beta/files/{name}
 *
 * Docs: https://ai.google.dev/gemini-api/docs/files
 *       https://ai.google.dev/gemini-api/docs/structured-output
 *
 * Genericized from the AI-CMO Winning-DNA source of truth.
 */

import { readFileSync } from "node:fs";

export const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com";
export const GEMINI_UPLOAD_TIMEOUT_MS = 120_000;
export const GEMINI_ANALYZE_TIMEOUT_MS = 180_000;
export const GEMINI_POLL_INTERVAL_MS = 2_000;
export const GEMINI_POLL_MAX_ATTEMPTS = 60;

export type Fetcher = typeof fetch;

export interface GeminiFile {
  name: string;
  uri: string;
  mimeType: string;
  state: "PROCESSING" | "ACTIVE" | "FAILED";
  sizeBytes?: string;
}

export interface UploadVideoArgs {
  apiKey: string;
  filePath: string;
  displayName: string;
  fetcher?: Fetcher;
  sleeper?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function uploadVideo(args: UploadVideoArgs): Promise<GeminiFile> {
  const fetcher = args.fetcher ?? fetch;
  const sleep = args.sleeper ?? defaultSleep;

  const fileBytes = readFileSync(args.filePath);
  const numBytes = fileBytes.byteLength;

  const startRes = await fetcher(
    `${GEMINI_BASE_URL}/upload/v1beta/files?key=${args.apiKey}`,
    {
      method: "POST",
      headers: {
        "X-Goog-Upload-Protocol": "resumable",
        "X-Goog-Upload-Command": "start",
        "X-Goog-Upload-Header-Content-Length": String(numBytes),
        "X-Goog-Upload-Header-Content-Type": "video/mp4",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ file: { display_name: args.displayName } }),
      signal: AbortSignal.timeout(GEMINI_UPLOAD_TIMEOUT_MS),
    },
  );
  if (!startRes.ok) {
    throw new Error(
      `Gemini upload start failed: HTTP ${startRes.status} ${await startRes.text()}`,
    );
  }
  const uploadUrl = startRes.headers.get("x-goog-upload-url");
  if (!uploadUrl) {
    throw new Error("Gemini upload start: missing x-goog-upload-url header");
  }

  const finalizeRes = await fetcher(uploadUrl, {
    method: "POST",
    headers: {
      "Content-Length": String(numBytes),
      "X-Goog-Upload-Offset": "0",
      "X-Goog-Upload-Command": "upload, finalize",
    },
    body: new Uint8Array(fileBytes),
    signal: AbortSignal.timeout(GEMINI_UPLOAD_TIMEOUT_MS),
  });
  if (!finalizeRes.ok) {
    throw new Error(
      `Gemini upload finalize failed: HTTP ${finalizeRes.status} ${await finalizeRes.text()}`,
    );
  }
  const finalizeBody = (await finalizeRes.json()) as { file?: GeminiFile };
  const file = finalizeBody.file;
  if (!file?.name || !file.uri) {
    throw new Error(`Gemini upload: malformed response ${JSON.stringify(finalizeBody)}`);
  }

  let current = file;
  for (let i = 0; i < GEMINI_POLL_MAX_ATTEMPTS; i++) {
    if (current.state === "ACTIVE") return current;
    if (current.state === "FAILED") {
      throw new Error(`Gemini file ${current.name} entered FAILED state`);
    }
    await sleep(GEMINI_POLL_INTERVAL_MS);
    const pollRes = await fetcher(
      `${GEMINI_BASE_URL}/v1beta/${current.name}?key=${args.apiKey}`,
      { signal: AbortSignal.timeout(GEMINI_UPLOAD_TIMEOUT_MS) },
    );
    if (!pollRes.ok) {
      throw new Error(`Gemini file poll HTTP ${pollRes.status} ${await pollRes.text()}`);
    }
    current = (await pollRes.json()) as GeminiFile;
  }
  throw new Error(`Gemini file ${current.name} did not become ACTIVE in time`);
}

export type MediaResolution =
  | "MEDIA_RESOLUTION_UNSPECIFIED"
  | "MEDIA_RESOLUTION_LOW"
  | "MEDIA_RESOLUTION_MEDIUM"
  | "MEDIA_RESOLUTION_HIGH";

export const DEFAULT_MEDIA_RESOLUTION: MediaResolution = "MEDIA_RESOLUTION_MEDIUM";

/**
 * Safety thresholds disabled for all categories.
 *
 * Beauty/CPG product demos involve face/body close-ups
 * and shimmer/glow framing that Gemini's default BLOCK_MEDIUM_AND_ABOVE
 * threshold sometimes flags as `OTHER`. Content is commercial TikTok Shop
 * video already cleared by TikTok moderation, so we set BLOCK_NONE.
 */
export const SAFETY_SETTINGS_OFF = [
  { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
  { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
  { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
  { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
] as const;

export interface AnalyzeVideoArgs {
  apiKey: string;
  model: string;
  fileUri: string;
  mimeType: string;
  systemInstruction: string;
  userPrompt: string;
  responseSchema: unknown;
  mediaResolution?: MediaResolution;
  safetySettings?: readonly { category: string; threshold: string }[];
  fetcher?: Fetcher;
}

export async function analyzeVideo(args: AnalyzeVideoArgs): Promise<unknown> {
  const fetcher = args.fetcher ?? fetch;
  const url = `${GEMINI_BASE_URL}/v1beta/models/${args.model}:generateContent?key=${args.apiKey}`;
  const body = {
    systemInstruction: { parts: [{ text: args.systemInstruction }] },
    contents: [
      {
        role: "user",
        parts: [
          { fileData: { fileUri: args.fileUri, mimeType: args.mimeType } },
          { text: args.userPrompt },
        ],
      },
    ],
    safetySettings: args.safetySettings ?? SAFETY_SETTINGS_OFF,
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: args.responseSchema,
      temperature: 0.2,
      mediaResolution: args.mediaResolution ?? DEFAULT_MEDIA_RESOLUTION,
    },
  };
  const res = await fetcher(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(GEMINI_ANALYZE_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(
      `Gemini generateContent HTTP ${res.status}: ${(await res.text()).slice(0, 500)}`,
    );
  }
  const json = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    promptFeedback?: unknown;
  };
  const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof text !== "string") {
    throw new Error(
      `Gemini returned no text part: ${JSON.stringify(json).slice(0, 500)}`,
    );
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(
      `Gemini returned non-JSON text: ${text.slice(0, 300)} (${(err as Error).message})`,
    );
  }
}

export async function deleteFile(args: {
  apiKey: string;
  name: string;
  fetcher?: Fetcher;
}): Promise<void> {
  const fetcher = args.fetcher ?? fetch;
  const res = await fetcher(
    `${GEMINI_BASE_URL}/v1beta/${args.name}?key=${args.apiKey}`,
    { method: "DELETE", signal: AbortSignal.timeout(GEMINI_UPLOAD_TIMEOUT_MS) },
  );
  if (!res.ok && res.status !== 404) {
    throw new Error(`Gemini delete HTTP ${res.status} ${await res.text()}`);
  }
}
