/**
 * The Cruva REST client — the single network seam for every skill in this repo.
 *
 * Everything the API does that will bite you is handled here once:
 *   - Auth is two headers: `x-api-key` and `x-shop-id`. The shop id is Cruva's
 *     INTERNAL id (24-hex), not the TikTok shop code. `GET /account/shops` is the
 *     only call that takes the key alone; `resolveShopId()` uses it.
 *   - Errors come back as `{"error": "<message>"}` with a 4xx. The message is
 *     usually specific (it names the invalid stat keys, the missing body key),
 *     so it is surfaced verbatim.
 *   - Body shapes are NOT uniform across endpoints. See lib/cruva/endpoints.ts:
 *     `/shop/stats` wants top-level `date_range` + `stats[]`, while
 *     `/timeseries/products` wants `search_params.date_range`. The wrappers own
 *     that, so engines never build a body by hand.
 *
 * Probe-confirmed on a reference shop on 2026-09-24.
 */

export const CRUVA_BASE_URL = "https://api.cruva.com/v1";
const DEFAULT_TIMEOUT_MS = 90_000;

export interface CruvaConfig {
  apiKey: string;
  /** Cruva internal shop id (NOT the TikTok shop code). */
  shopId: string;
  baseUrl: string;
  /** Injectable for tests. Defaults to global fetch. */
  fetcher?: typeof fetch;
  /** Minimum gap between requests, ms. Default 350 on the real network (Cruva allows about 3 a second), 0 with an injected fetcher. */
  minIntervalMs?: number;
  /** First 429 back-off, ms, doubled per retry (a Retry-After header wins). Default 1000 on the real network, 0 with an injected fetcher. */
  retryBaseMs?: number;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** When the last request left, shared by every call in the process so the pacing holds across endpoints. */
let lastRequestAt = 0;
const MAX_429_RETRIES = 4;
/** A 5xx (Cruva's ClickHouse 60 s query timeout surfaces as a 500) is retried this many times, 5 s then 10 s then 20 s. */
const MAX_5XX_RETRIES = 3;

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

/** True when an error is Cruva's enterprise-tier gate (the `/intelligence/*` family on a `scale` plan). */
export const isEnterpriseGate = (e: unknown): boolean =>
  e instanceof CruvaError && /enterprise/i.test(e.message);

/** Read config from the environment. Bun auto-loads .env from the repo root. */
export function loadCruvaConfig(overrides: Partial<CruvaConfig> = {}): CruvaConfig {
  const env = (k: string) => Bun.env[k] ?? process.env[k];
  const apiKey = overrides.apiKey ?? env("CRUVA_API_KEY");
  if (!apiKey) {
    throw new Error(
      "CRUVA_API_KEY is not set. `cp .env.example .env` and fill it in " +
        "(Cruva app → Settings → API).",
    );
  }
  // The shop id is not a secret. It comes from the client's config (`cruva_shop_id`), or CRUVA_SHOP_ID.
  const shopId = overrides.shopId ?? env("CRUVA_SHOP_ID");
  if (!shopId) throw new Error("no Cruva shop id: set cruva_shop_id in the client config, or CRUVA_SHOP_ID");
  return { apiKey, shopId, baseUrl: overrides.baseUrl ?? env("CRUVA_API_BASE") ?? CRUVA_BASE_URL, fetcher: overrides.fetcher };
}

async function request<T>(
  cfg: Pick<CruvaConfig, "apiKey" | "baseUrl" | "fetcher" | "minIntervalMs" | "retryBaseMs"> & { shopId?: string },
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<T> {
  const f = cfg.fetcher ?? fetch;
  const headers: Record<string, string> = { "x-api-key": cfg.apiKey };
  if (cfg.shopId) headers["x-shop-id"] = cfg.shopId;
  if (method === "POST") headers["Content-Type"] = "application/json";
  const gap = cfg.minIntervalMs ?? (cfg.fetcher ? 0 : 350);
  const backoff = cfg.retryBaseMs ?? (cfg.fetcher ? 0 : 1000);
  let res: Response;
  // Pace every request, and retry a 429 a bounded number of times: a Monday report must not die on a burst.
  for (let attempt = 0; ; attempt++) {
    const wait = lastRequestAt + gap - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();
    res = await f(`${cfg.baseUrl}${path}`, {
      method,
      headers,
      // Some POST routes 405/400 on an absent body (/community/balance); `{}` is always safe.
      body: method === "POST" ? JSON.stringify(body ?? {}) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status === 429 && attempt < MAX_429_RETRIES) {
      const ra = Number(res.headers?.get?.("retry-after"));
      await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 30_000) : backoff * 2 ** attempt);
      continue;
    }
    // A slow upstream query is not a broken report: retry a 5xx a bounded number of times.
    if (res.status >= 500 && attempt < MAX_5XX_RETRIES) {
      await res.body?.cancel?.().catch(() => {});
      await sleep(backoff * 5 * 2 ** attempt);
      continue;
    }
    break;
  }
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

export const get = <T>(cfg: CruvaConfig, path: string, timeoutMs?: number) =>
  request<T>(cfg, "GET", path, undefined, timeoutMs);

export const post = <T>(cfg: CruvaConfig, path: string, body: unknown, timeoutMs?: number) =>
  request<T>(cfg, "POST", path, body, timeoutMs);

export interface CruvaShop {
  shop_id: string;
  shop_name: string;
  plan: string;
  is_active: boolean;
  is_external?: boolean;
  created_at?: string;
}

/** `GET /account/shops` — key-only call; lists every shop the key can reach. */
export async function listShops(cfg: Pick<CruvaConfig, "apiKey" | "baseUrl" | "fetcher">): Promise<CruvaShop[]> {
  const res = await request<{ data: CruvaShop[] }>(cfg, "GET", "/account/shops");
  return res.data ?? [];
}

// ---------------------------------------------------------------------------
// Small shared helpers (carried over unchanged from the previous client so the
// engines' window math does not move under the port)
// ---------------------------------------------------------------------------

/** YYYY-MM-DD in UTC. Cruva date_range bounds are inclusive YYYY-MM-DD. */
export const ymd = (d: Date): string => d.toISOString().slice(0, 10);

export const daysAgo = (n: number, from = new Date()): Date => new Date(from.getTime() - n * 86_400_000);

export interface DateWindow {
  start: string;
  end: string;
}

/** N back-to-back equal windows, oldest first, ending at `endDate`. */
export function buildWindows(endDate: Date, windowDays: number, count: number): DateWindow[] {
  const out: DateWindow[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const end = daysAgo(i * windowDays, endDate);
    const start = daysAgo(windowDays - 1, end);
    out.push({ start: ymd(start), end: ymd(end) });
  }
  return out;
}

/** Run tasks with a concurrency cap. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const i = cursor++;
      if (i >= items.length) return;
      results[i] = await fn(items[i]!, i);
    }
  });
  await Promise.all(workers);
  return results;
}

export const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);

export function median(xs: number[]): number | null {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}
