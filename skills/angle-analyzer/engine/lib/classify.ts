/**
 * One video in, one answer out. By default a single call to the primary model (Flash Lite, the
 * lowest tier), as in CAKES' content-analyzer. In brief mode, when the config names a confirm model,
 * CSC's angle-tracker rule applies: a flagged verdict (any angle, low confidence, a configured match,
 * or a primary error) is re-judged by the confirm model, and that answer is the one stored.
 */

import { generateFromInlineVideo, generateFromText, UnreadableAnswerError, type GenerateArgs, type GeminiUsage } from "./media/gemini.ts";
import { QuotaExhaustedError, withRetry } from "./media/retry.ts";
import { MATCHES, responseSchema, systemInstruction, themeKeys, userPrompt } from "./prompt.ts";
import { SpendCapError, type SpendGuard } from "./spend.ts";
import type { AnalyzerConfig, Brief, BriefMatch, ModelAnswer } from "./types.ts";

export type Input = { kind: "video"; bytes: Uint8Array } | { kind: "text"; text: string };

export interface ClassifyCtx {
  apiKey: string;
  config: AnalyzerConfig;
  /** The brief for the video's month, or null (themes only). */
  brief: Brief | null;
  guard: SpendGuard;
  /** The video being analysed, written onto its ledger entry. */
  videoId: string;
  fetcher?: typeof fetch;
  /** Retry wrapper. Defaults to withRetry (429 / 503 backoff). Tests pass a pass-through. */
  retry?: <T>(fn: () => Promise<T>) => Promise<T>;
}

interface CallRecord {
  model: string;
  answer: ModelAnswer;
  usage: GeminiUsage;
  costUsd: number;
}

export interface Outcome {
  /** The model whose answer is stored (the confirm model when it ran). */
  model: string;
  answer: ModelAnswer;
  usage: GeminiUsage;
  /** Every call's cost for this video, primary and confirm together. */
  costUsd: number;
  /** Both answers when the confirm model ran, for the raw column. */
  raw: { primary?: CallRecord; primaryError?: string; confirm?: CallRecord };
}

export class ClassifyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClassifyError";
  }
}

const LANGUAGE_CODES: Record<string, string> = {
  english: "en", spanish: "es", portuguese: "pt", french: "fr", german: "de", italian: "it", hindi: "hi",
  nepali: "ne", arabic: "ar", tagalog: "tl", filipino: "tl", indonesian: "id", vietnamese: "vi", korean: "ko", japanese: "ja", chinese: "zh",
};

/** The model sometimes writes a language name or an empty string. Store an ISO 639-1 code or null. */
export function normalizeLanguage(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim().toLowerCase();
  if (!s) return null;
  return LANGUAGE_CODES[s] ?? s;
}

/** Reject an answer that breaks the schema's own rules rather than store it. */
export function validate(json: unknown, config: Pick<AnalyzerConfig, "themes">, brief: Brief | null): ModelAnswer {
  if (!json || typeof json !== "object") throw new ClassifyError("model answer is not an object");
  const a = json as ModelAnswer;
  if (brief) {
    const keys = [...brief.angles.map((x) => x.key), "none"];
    if (typeof a.brief_angle !== "string" || !keys.includes(a.brief_angle)) throw new ClassifyError(`brief_angle "${String(a.brief_angle)}" is not one of ${keys.join(", ")}`);
    if (!MATCHES.includes(a.brief_match as BriefMatch)) throw new ClassifyError(`brief_match "${String(a.brief_match)}" is not strong, partial or none`);
    if ((a.brief_angle === "none") !== (a.brief_match === "none")) throw new ClassifyError(`brief_angle "${a.brief_angle}" contradicts brief_match "${a.brief_match}"`);
    if (typeof a.confidence !== "number" || !Number.isFinite(a.confidence)) throw new ClassifyError("confidence is not a number");
    a.confidence = Math.min(1, Math.max(0, a.confidence));
  }
  const themes = themeKeys(config);
  if (typeof a.theme !== "string" || !themes.includes(a.theme)) throw new ClassifyError(`theme "${String(a.theme)}" is not one of ${themes.join(", ")}`);
  if ("language" in a) a.language = normalizeLanguage(a.language);
  return a;
}

/** Whether the primary answer needs the confirm model. Never true without a brief verdict to judge. */
export function needsConfirm(a: ModelAnswer, cfg: AnalyzerConfig["confirmWhen"]): boolean {
  if (!cfg || a.brief_angle == null) return false;
  if (cfg.anyAngle && a.brief_angle !== "none") return true;
  if ((a.confidence ?? 0) < cfg.confidenceBelow) return true;
  return !!a.brief_match && cfg.onMatch.includes(a.brief_match);
}

export async function classify(input: Input, ctx: ClassifyCtx): Promise<Outcome> {
  const mode = input.kind === "video" ? "video" : "text";
  const retry = ctx.retry ?? ((fn) => withRetry(fn));
  const { models, confirmWhen } = ctx.config;

  async function call(model: string, confirm: boolean): Promise<CallRecord> {
    const reservation = ctx.guard.reserve(model, mode);
    const args: GenerateArgs = {
      apiKey: ctx.apiKey,
      model,
      systemInstruction: systemInstruction(ctx.config, ctx.brief, mode),
      userPrompt: userPrompt(mode, input.kind === "text" ? input.text : undefined),
      responseSchema: responseSchema(ctx.config, ctx.brief, mode),
      mediaResolution: models.mediaResolution,
      temperature: 0,
      fetcher: ctx.fetcher,
      ...(confirm && models.confirmThinking ? { thinkingLevel: models.confirmThinking as GenerateArgs["thinkingLevel"] } : {}),
    };
    let r;
    try {
      r = await retry(() => (input.kind === "video" ? generateFromInlineVideo({ ...args, videoBytes: input.bytes }) : generateFromText(args)));
    } catch (e) {
      // A 200 whose answer cannot be read was still billed: charge it. Anything else (an HTTP error, a
      // timeout) reported no usage, so it costs nothing and the reservation is simply freed.
      if (e instanceof UnreadableAnswerError) ctx.guard.settle(reservation, model, e.usage, ctx.videoId);
      else ctx.guard.release(reservation);
      throw e;
    }
    // Settled before validation: a call whose answer is rejected has still been billed.
    const costUsd = ctx.guard.settle(reservation, model, r.usage, ctx.videoId);
    return { model, answer: validate(r.json, ctx.config, ctx.brief), usage: r.usage, costUsd };
  }

  const confirmModel = ctx.brief && models.confirm ? models.confirm : null;
  if (!confirmModel) {
    const p = await call(models.primary, false);
    return { model: p.model, answer: p.answer, usage: p.usage, costUsd: p.costUsd, raw: {} };
  }

  const fatal = (e: unknown) => e instanceof QuotaExhaustedError || e instanceof SpendCapError;
  let primary: CallRecord | undefined;
  let primaryError: string | undefined;
  try {
    primary = await call(models.primary, false);
  } catch (e) {
    if (fatal(e)) throw e;
    primaryError = e instanceof Error ? e.message : String(e);
  }
  if (primary && !needsConfirm(primary.answer, confirmWhen)) {
    return { model: primary.model, answer: primary.answer, usage: primary.usage, costUsd: primary.costUsd, raw: { primary } };
  }
  if (!primary && !confirmWhen?.onError) throw new ClassifyError(`primary model failed: ${primaryError}`);
  let confirm: CallRecord;
  try {
    confirm = await call(confirmModel, true);
  } catch (e) {
    if (fatal(e)) throw e;
    // A flagged video the confirm model could not judge must not reach the database as if it were confirmed.
    throw new ClassifyError(`${primary ? "confirm" : "primary and confirm"} model failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  return {
    model: confirm.model,
    answer: confirm.answer,
    usage: confirm.usage,
    costUsd: (primary?.costUsd ?? 0) + confirm.costUsd,
    raw: { ...(primary ? { primary } : {}), ...(primaryError ? { primaryError } : {}), confirm },
  };
}
