/**
 * Retry for Gemini calls. Vendored from CSC-TTS-Automations `lib/media/pipeline.ts`
 * (`withRetry`, `QuotaExhaustedError`, main 2ee6b48); the rest of that file is not used here.
 *
 * Gemini answers 503 UNAVAILABLE under load and 429 when rate-limited; both are retried with
 * backoff. A 429 that says the free-tier quota is exhausted is not: every later call would fail
 * the same way, so it throws QuotaExhaustedError at once and the run stops.
 */

import { UnreadableAnswerError } from "./gemini.ts";

const TRANSIENT =/\b(500|502|503|504)\b|UNAVAILABLE|high demand|overloaded/i;
const QUOTA_EXHAUSTED = /free_tier|exceeded your current quota|check your plan and billing/i;

export class QuotaExhaustedError extends Error {
  constructor(detail: string) {
    super(`Gemini free-tier quota exhausted. ${detail} Enable billing on the Google Cloud project behind GEMINI_API_KEY.`);
    this.name = "QuotaExhaustedError";
  }
}

/** Honour Google's own "Please retry in Ns" hint when it gives one. */
function retryAfterMs(msg: string): number | null {
  const m = msg.match(/retry in ([\d.]+)s/i);
  return m ? Math.ceil(Number(m[1]) * 1000) + 500 : null;
}

export async function withRetry<T>(fn: () => Promise<T>, attempts = 4, baseMs = 4_000, sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      // A billed answer that cannot be read is final: its message quotes the model's own text, which
      // could contain "503" or "quota", and a retry would pay for it again with the first charge lost.
      if (err instanceof UnreadableAnswerError) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      if (QUOTA_EXHAUSTED.test(msg)) {
        const limit = msg.match(/limit: (\d+), model: ([\w.-]+)/);
        throw new QuotaExhaustedError(limit ? `Limit is ${limit[1]} requests on ${limit[2]}.` : "See the API response for the limit.");
      }
      const isRateLimit = /\b429\b|RESOURCE_EXHAUSTED/i.test(msg);
      if (!(TRANSIENT.test(msg) || isRateLimit) || i === attempts - 1) throw err;
      // Jitter so concurrent workers do not resynchronise onto the same retry instant.
      await sleep(retryAfterMs(msg) ?? baseMs * 2 ** i + Math.floor(Math.random() * 1_000));
    }
  }
  throw lastErr;
}
