/**
 * Minimal Supabase PostgREST client, no SDK. Vendored from CSC-TTS-Automations `lib/db/supabase.ts`
 * (main 2ee6b48), by way of CAKES' content-analyzer. The two env var NAMES come from the client
 * config (`supabase.url_env`, `supabase.key_env`), so each client points at its own database and no
 * other Supabase project is reachable from this engine.
 *
 * The key is a secret key that bypasses RLS. It is sent only as a request header and never logged
 * or put in an error message.
 */


export interface SupabaseConfig {
  url: string;
  serviceKey: string;
  fetcher?: typeof fetch;
}

export class SupabaseError extends Error {
  constructor(message: string, readonly status: number, readonly path: string) {
    super(`Supabase ${path} HTTP ${status}: ${message}`);
    this.name = "SupabaseError";
  }
}

export const UPSERT_BATCH = 500;
const TIMEOUT_MS = 60_000;

export function loadSupabaseConfig(names: { url_env: string; key_env: string }, overrides: Partial<SupabaseConfig> = {}): SupabaseConfig {
  const { url_env: URL_VAR, key_env: KEY_VAR } = names;
  const env = (k: string) => Bun.env[k] ?? process.env[k];
  const url = (overrides.url ?? env(URL_VAR))?.replace(/\/+$/, "");
  const serviceKey = overrides.serviceKey ?? env(KEY_VAR);
  if (!url || !serviceKey) {
    throw new Error(`${URL_VAR} and ${KEY_VAR} must both be set in the root .env (Supabase dashboard → Project Settings → API Keys; a secret key, never the publishable one).`);
  }
  return { url, serviceKey, fetcher: overrides.fetcher };
}

async function request<T>(cfg: SupabaseConfig, method: "GET" | "POST" | "PATCH" | "DELETE", path: string, opts: { body?: unknown; prefer?: string } = {}): Promise<T> {
  const f = cfg.fetcher ?? fetch;
  const headers: Record<string, string> = { apikey: cfg.serviceKey, Authorization: `Bearer ${cfg.serviceKey}` };
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.prefer) headers.Prefer = opts.prefer;
  const res = await f(`${cfg.url}/rest/v1/${path}`, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok) throw new SupabaseError(text.slice(0, 300), res.status, path.split("?")[0]!);
  return (text ? JSON.parse(text) : undefined) as T;
}

/**
 * Insert rows, merging on `onConflict`. Only the columns present on a row are written, so a
 * metrics-only upsert never clobbers status columns. Every row in one request carries the same keys.
 */
export async function upsert(cfg: SupabaseConfig, table: string, rows: Record<string, unknown>[], onConflict: string): Promise<number> {
  for (let i = 0; i < rows.length; i += UPSERT_BATCH) {
    await request<void>(cfg, "POST", `${table}?on_conflict=${encodeURIComponent(onConflict)}`, {
      body: rows.slice(i, i + UPSERT_BATCH),
      prefer: "resolution=merge-duplicates,return=minimal",
    });
  }
  return rows.length;
}

/** Update the rows matching a PostgREST filter, e.g. `video_id=eq.123`. */
export async function patch(cfg: SupabaseConfig, table: string, filter: string, values: Record<string, unknown>): Promise<void> {
  await request<void>(cfg, "PATCH", `${table}?${filter}`, { body: values, prefer: "return=minimal" });
}

/**
 * Insert rows, skipping any that collide on `onConflict`, and return only the rows actually
 * inserted. One atomic statement: a lock row inserted this way is held by exactly one caller.
 */
export async function insertIgnoringDuplicates(cfg: SupabaseConfig, table: string, rows: Record<string, unknown>[], onConflict: string): Promise<Record<string, unknown>[]> {
  const out = await request<Record<string, unknown>[]>(cfg, "POST", `${table}?on_conflict=${encodeURIComponent(onConflict)}`, {
    body: rows,
    prefer: "resolution=ignore-duplicates,return=representation",
  });
  return out ?? [];
}

/** Update the rows matching a filter and return the rows that were updated (one atomic statement). */
export async function patchReturning(cfg: SupabaseConfig, table: string, filter: string, values: Record<string, unknown>): Promise<Record<string, unknown>[]> {
  const out = await request<Record<string, unknown>[]>(cfg, "PATCH", `${table}?${filter}`, { body: values, prefer: "return=representation" });
  return out ?? [];
}

/** Delete the rows matching a filter. A filter is required: an unfiltered delete is refused. */
export async function remove(cfg: SupabaseConfig, table: string, filter: string): Promise<void> {
  if (!filter.trim()) throw new Error(`remove(${table}): a filter is required`);
  await request<void>(cfg, "DELETE", `${table}?${filter}`, { prefer: "return=minimal" });
}

/**
 * SELECT with a raw PostgREST query string, paged 1,000 rows at a time until exhausted. Offset
 * paging is only correct over a stable, unique order, so the query must carry `order=` ending in a
 * unique column (a primary key); without one, pages can overlap or skip rows between requests.
 */
export async function select<T = Record<string, unknown>>(cfg: SupabaseConfig, table: string, query = ""): Promise<T[]> {
  if (!/(^|&)order=/.test(query)) throw new Error(`select(${table}): the query needs an order= ending in a unique column, or offset paging can skip rows`);
  const out: T[] = [];
  const PAGE = 1000;
  for (let offset = 0; ; offset += PAGE) {
    const sep = query ? "&" : "";
    const rows = await request<T[]>(cfg, "GET", `${table}?${query}${sep}limit=${PAGE}&offset=${offset}`);
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}
