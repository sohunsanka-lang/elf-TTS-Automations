/**
 * Cruva REST client for /angle-analyzer. Vendored from CSC-TTS-Automations `lib/cruva/client.ts`
 * (main 2ee6b48, 2026-10-12) and trimmed to what this engine calls.
 *
 *   - Auth is two headers: `x-api-key` and `x-shop-id`. The shop id is Cruva's INTERNAL id
 *     (24-hex), not the TikTok shop code. It comes from the skill config, which
 *     scripts/check-shops.ts gates against clients/account-map.json. There is no default shop.
 *   - Errors come back as `{"error": "<message>"}` with a 4xx and are surfaced verbatim.
 */

export const CRUVA_BASE_URL = "https://api.cruva.com/v1";
const DEFAULT_TIMEOUT_MS = 90_000;

export interface CruvaConfig {
  apiKey: string;
  /** Cruva internal shop id (NOT the TikTok shop code). */
  shopId: string;
  baseUrl: string;
  /** Injectable for tests and pacing. Defaults to global fetch. */
  fetcher?: typeof fetch;
}

export class CruvaError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly path: string,
  ) {
    super(`Cruva ${path} → ${status}: ${message}`);
    this.name = "CruvaError";
  }
}

/** Read the key from the environment. The shop id is passed in from the skill config. */
export function loadCruvaConfig(shopId: string, overrides: Partial<CruvaConfig> = {}): CruvaConfig {
  const env = (k: string) => Bun.env[k] ?? process.env[k];
  const apiKey = overrides.apiKey ?? env("CRUVA_API_KEY");
  if (!apiKey) throw new Error("CRUVA_API_KEY is not set in the root .env (Cruva app → Settings → API).");
  if (!/^[0-9a-f]{24}$/.test(shopId)) throw new Error(`cruva_shop_id "${shopId}" is not a 24-hex Cruva shop id.`);
  return { apiKey, shopId, baseUrl: overrides.baseUrl ?? env("CRUVA_API_BASE") ?? CRUVA_BASE_URL, fetcher: overrides.fetcher };
}

async function request<T>(cfg: CruvaConfig, method: "GET" | "POST", path: string, body?: unknown, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<T> {
  const f = cfg.fetcher ?? fetch;
  const headers: Record<string, string> = { "x-api-key": cfg.apiKey, "x-shop-id": cfg.shopId };
  if (method === "POST") headers["Content-Type"] = "application/json";
  const res = await f(`${cfg.baseUrl}${path}`, {
    method,
    headers,
    body: method === "POST" ? JSON.stringify(body ?? {}) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new CruvaError(`non-JSON response: ${text.slice(0, 200)}`, res.status, path);
  }
  const asErr = parsed as { error?: unknown; message?: string };
  if (!res.ok || (asErr && typeof asErr === "object" && "error" in asErr && asErr.error)) {
    const msg = typeof asErr.error === "string" ? asErr.error : asErr.message ?? JSON.stringify(asErr.error ?? parsed).slice(0, 200);
    throw new CruvaError(msg, res.status, path);
  }
  return parsed as T;
}

export const post = <T>(cfg: CruvaConfig, path: string, body: unknown, timeoutMs?: number) => request<T>(cfg, "POST", path, body, timeoutMs);

/** YYYY-MM-DD in UTC. */
export const ymd = (d: Date): string => d.toISOString().slice(0, 10);

/**
 * Run tasks with a concurrency cap.
 *
 * If one task throws, no new task is started, but every task already running is waited for before
 * the first error is rethrown. With a bare `Promise.all` the caller sees the rejection while other
 * workers are still mid-request, and anything it does next (flush charges, release locks, exit)
 * happens underneath calls that are still being billed.
 */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  let failed = false;
  let firstError: unknown;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      if (failed) return;
      const i = cursor++;
      if (i >= items.length) return;
      try {
        results[i] = await fn(items[i]!, i);
      } catch (e) {
        if (!failed) {
          failed = true;
          firstError = e;
        }
        return;
      }
    }
  });
  await Promise.all(workers); // each worker catches its own error, so this resolves only after all have stopped
  if (failed) throw firstError;
  return results;
}
