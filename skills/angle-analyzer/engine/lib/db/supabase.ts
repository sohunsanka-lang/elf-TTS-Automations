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
 * The unique key each table is walked by. A table listed here is read by keyset: every request asks
 * for the rows after the last key seen, so no request skips rows and a write during the read cannot
 * shift a row between pages. A table not listed cannot be read past one request: `select` throws.
 * Each entry is the table's primary key in this skill's supabase/migrations (a test compares them).
 */
export const TABLE_KEYS: Record<string, readonly string[]> = {
  videos: ["video_id"],
  video_analyses: ["video_id"],
  spend_ledger: ["id"],
  run_lock: ["name"],
  runs: ["id"],
};
const SELECT_PAGE = 1000;

const quoted = (v: unknown): string => `"${String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/**
 * PostgREST filter for "rows after this key", for a key of any width. A plain filter takes the value
 * bare: quotes there are read as part of the value and the filter matches every row (live-checked
 * 2026-12-01). Inside `or=(...)` the value must be quoted. A wider key is the usual row comparison
 * spelled out: past the first column, or equal on it and past the second, and so on.
 */
export function afterKey(keys: readonly string[], last: Record<string, unknown>): string {
  if (keys.length === 1) return `${keys[0]}=gt.${encodeURIComponent(String(last[keys[0]!]))}`;
  const steps = keys.map((k, i) => {
    const eq = keys.slice(0, i).map((e) => `${e}.eq.${quoted(last[e])}`);
    const gt = `${k}.gt.${quoted(last[k])}`;
    return eq.length ? `and(${[...eq, gt].join(",")})` : gt;
  });
  return `or=${encodeURIComponent(`(${steps.join(",")})`)}`;
}

/**
 * SELECT with a raw PostgREST query string, 1,000 rows a request until exhausted. Every table is read
 * by its key (TABLE_KEYS): there is no offset branch, and a table missing from the list throws. A
 * caller's own `order=col.asc|desc` is applied to the collected rows afterwards, with the key as
 * tie-break, so the result order is the same every run. A query with its own `limit=` (up to 1,000)
 * is sent as one bounded request, untouched. A keyed read takes no `offset=` or `or=` of the caller's
 * own (the reader sets those).
 */
export async function select<T = Record<string, unknown>>(cfg: SupabaseConfig, table: string, query = ""): Promise<T[]> {
  // A caller's own limit is one bounded request (the newest few rows): nothing to page.
  if (/(^|&)limit=/.test(query)) {
    if (/(^|&)offset=/.test(query)) throw new SupabaseError(`select(${table}): limit with offset is deep paging; read by key instead`, 0, table);
    const limit = Number(/(?:^|&)limit=(\d+)/.exec(query)?.[1]);
    if (!(limit <= SELECT_PAGE)) throw new SupabaseError(`select(${table}): limit must be a number up to ${SELECT_PAGE}; the server cuts a larger one short without saying so`, 0, table);
    return request<T[]>(cfg, "GET", `${table}?${query}`);
  }
  const keys = TABLE_KEYS[table];
  if (!keys) throw new SupabaseError(`select(${table}): no key listed for this table, so it cannot be read past one request. Add its primary key to TABLE_KEYS, or pass limit= for a bounded read`, 0, table);
  if (/(^|&)(offset|or)=/.test(query)) throw new SupabaseError(`select(${table}) pages by key and sets or/offset itself; filter with column conditions instead`, 0, table);
  const out: T[] = [];
  const parts = query.split("&").filter(Boolean);
  const order = parts.find((p) => p.startsWith("order="))?.slice(6);
  const rest = parts.filter((p) => !p.startsWith("order=")).map((p) => {
    if (!p.startsWith("select=") || p === "select=*") return p;
    // Top-level columns only: an embedded resource, videos(gmv,video_id), has commas of its own.
    const cols = p.slice(7).split(/,(?![^()]*\))/);
    return `select=${[...cols, ...keys.filter((k) => !cols.includes(k))].join(",")}`;
  });
  const base = [...rest, `order=${keys.map((k) => `${k}.asc`).join(",")}`, `limit=${SELECT_PAGE}`].join("&");
  let last: Record<string, unknown> | null = null;
  for (;;) {
    const rows: T[] = await request<T[]>(cfg, "GET", `${table}?${base}${last ? `&${afterKey(keys, last)}` : ""}`);
    out.push(...rows);
    if (rows.length < SELECT_PAGE) break;
    const prev: Record<string, unknown> | null = last;
    last = rows[rows.length - 1] as Record<string, unknown>;
    // A page that does not move past the last key would be asked for again for ever.
    if (prev && keys.every((k) => String(last![k]) === String(prev[k]))) throw new SupabaseError(`${table}: the page after ${keys.map((k) => prev[k]).join(",")} ended on the same key, so the read is not advancing`, 0, table);
    for (const k of keys) if (last[k] === undefined || last[k] === null) throw new SupabaseError(`${table}: a row came back without its key column ${k}, so the next page cannot be asked for`, 0, table);
  }
  if (order) {
    const [col, dir] = order.split(",")[0]!.split(".") as [string, string | undefined];
    const sign = dir === "desc" ? -1 : 1;
    const cmp = (a: unknown, b: unknown) => (a === b ? 0 : a === null || a === undefined ? 1 : b === null || b === undefined ? -1 : a < b ? -1 : 1);
    out.sort((x, y) => sign * cmp((x as Record<string, unknown>)[col], (y as Record<string, unknown>)[col]) || cmp((x as Record<string, unknown>)[keys[0]!], (y as Record<string, unknown>)[keys[0]!]));
  }
  return out;
}
