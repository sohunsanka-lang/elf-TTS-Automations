import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { afterKey, loadSupabaseConfig, patch, remove, select, SupabaseError, TABLE_KEYS, upsert, UPSERT_BATCH } from "../lib/db/supabase.ts";

const migrations = (): string => {
  const dir = new URL("../../supabase/migrations/", import.meta.url).pathname;
  return readdirSync(dir).filter((f) => f.endsWith(".sql")).map((f) => readFileSync(dir + f, "utf8")).join("\n");
};

const URL_VAR = "SUPABASE_URL_EXAMPLE_CONTENT_DB";
const KEY_VAR = "SUPABASE_KEY_EXAMPLE_CONTENT_DB";
const NAMES = { url_env: URL_VAR, key_env: KEY_VAR };

type Call = { url: string; init: RequestInit };
function fake(responses: Array<{ status?: number; body?: unknown }>) {
  const calls: Call[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    const r = responses.shift() ?? { status: 200, body: [] };
    return new Response(r.body === undefined ? "" : JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as unknown as typeof fetch;
  return { calls, cfg: { url: "https://x.supabase.co", serviceKey: "SECRET", fetcher } };
}

describe("supabase client", () => {
  test("reads the pair the config names", () => {
    expect(NAMES).toEqual({ url_env: URL_VAR, key_env: KEY_VAR });
  });

  test("upsert sends merge-duplicates with on_conflict and auth headers", async () => {
    const { calls, cfg } = fake([{ status: 201 }]);
    await upsert(cfg, "videos", [{ video_id: "1", views: 5 }], "video_id");
    expect(calls[0]!.url).toBe("https://x.supabase.co/rest/v1/videos?on_conflict=video_id");
    const h = calls[0]!.init.headers as Record<string, string>;
    expect(h.Prefer).toBe("resolution=merge-duplicates,return=minimal");
    expect(h.apikey).toBe("SECRET");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual([{ video_id: "1", views: 5 }]);
  });

  test("upsert batches at 500 rows", async () => {
    const { calls, cfg } = fake([{ status: 201 }, { status: 201 }, { status: 201 }]);
    const rows = Array.from({ length: UPSERT_BATCH * 2 + 1 }, (_, i) => ({ video_id: String(i) }));
    await upsert(cfg, "videos", rows, "video_id");
    expect(calls).toHaveLength(3);
    expect(JSON.parse(String(calls[2]!.init.body))).toHaveLength(1);
  });

  test("select reads a keyed table by keyset: the next request asks for rows after the last key, never an offset", async () => {
    const full = Array.from({ length: 1000 }, (_, i) => ({ video_id: String(i).padStart(4, "0") }));
    const { calls, cfg } = fake([{ body: full }, { body: [{ video_id: "last" }] }]);
    expect(await select(cfg, "videos", "status=eq.pending&order=video_id.asc")).toHaveLength(1001);
    expect(calls[0]!.url).toContain("order=video_id.asc");
    expect(calls[1]!.url).toContain("video_id=gt.0999");
    expect(calls[1]!.url).not.toContain("%22");
    for (const c of calls) expect(c.url).not.toContain("offset=");
  });

  test("a read with no order of its own is no longer refused: it is walked by the table's key", async () => {
    const { calls, cfg } = fake([{ body: [{ video_id: "1" }] }]);
    expect(await select(cfg, "videos", "status=eq.pending")).toHaveLength(1);
    expect(calls[0]!.url).toContain("order=video_id.asc");
    expect(calls[0]!.url).not.toContain("offset=");
  });

  test("select adds the key column when the caller's column list lacks it, and applies the caller's order afterwards", async () => {
    const { calls, cfg } = fake([{ body: [{ video_id: "a", posted_on: "2026-11-02" }, { video_id: "c", posted_on: "2026-11-01" }, { video_id: "b", posted_on: "2026-11-01" }] }]);
    const rows = await select<{ video_id: string }>(cfg, "videos", "select=posted_on&order=posted_on.asc,video_id.asc");
    expect(calls[0]!.url).toContain("select=posted_on,video_id");
    expect(calls[0]!.url).not.toContain("order=posted_on");
    expect(rows.map((r) => r.video_id)).toEqual(["b", "c", "a"]);
  });

  test("the spend ledger is walked by its id, which the reader adds to the column list", async () => {
    const full = Array.from({ length: 1000 }, (_, i) => ({ id: i + 1, cost_usd: 0.01 }));
    const { calls, cfg } = fake([{ body: full }, { body: [] }]);
    expect(await select(cfg, "spend_ledger", "select=cost_usd&at=gte.2026-11-30T00%3A00%3A00Z&order=id.asc")).toHaveLength(1000);
    expect(calls[0]!.url).toContain("select=cost_usd,id");
    expect(calls[1]!.url).toContain("id=gt.1000");
  });

  test("a wider key asks for the rows after the last one, column by column", () => {
    expect(decodeURIComponent(afterKey(["video_id", "judge"], { video_id: "0999", judge: "a" }))).toBe('or=(video_id.gt."0999",and(video_id.eq."0999",judge.gt."a"))');
  });

  test("a read that does not advance past the last key stops with an error instead of looping", async () => {
    const full = Array.from({ length: 1000 }, (_, i) => ({ video_id: String(i).padStart(4, "0") }));
    const { cfg } = fake([{ body: full }, { body: full }, { body: full }]);
    await expect(select(cfg, "videos", "select=video_id")).rejects.toThrow(/not advancing/);
  });

  test("a table with no listed key is refused, never read by offset", async () => {
    const { calls, cfg } = fake([]);
    await expect(select(cfg, "some_new_table", "select=*")).rejects.toThrow(/no key listed/);
    expect(calls).toHaveLength(0);
  });

  test("a query with its own limit is one bounded request, sent as written", async () => {
    const { calls, cfg } = fake([{ body: [{ id: 9 }] }]);
    expect(await select(cfg, "runs", "select=id&order=id.desc&limit=1")).toHaveLength(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toContain("runs?select=id&order=id.desc&limit=1");
    expect(calls[0]!.url).not.toContain("offset");
  });

  test("a limit over one request's worth is refused: the server would cut it short silently", async () => {
    const { calls, cfg } = fake([]);
    await expect(select(cfg, "videos", "select=video_id&limit=5000")).rejects.toThrow(/limit must be/);
    expect(calls).toHaveLength(0);
  });

  test("a keyed read refuses a caller's own offset or or filter", async () => {
    const { calls, cfg } = fake([]);
    await expect(select(cfg, "videos", "select=video_id&limit=5&offset=10")).rejects.toThrow(/deep paging/);
    await expect(select(cfg, "videos", "or=(gmv.gt.1,views.gt.1)")).rejects.toThrow(/pages by key/);
    expect(calls).toHaveLength(0);
  });

  test("every table in the migrations has its key listed", () => {
    const tables = [...migrations().matchAll(/create table (?:if not exists )?(?:public\.)?([a-z_]+)/gi)].map((m) => m[1]!);
    expect(tables.length).toBeGreaterThanOrEqual(5);
    for (const t of tables) expect(TABLE_KEYS[t], `TABLE_KEYS is missing ${t}`).toBeDefined();
  });

  test("each listed key is the primary key its migration declares, columns in the same order", () => {
    let checked = 0;
    for (const m of migrations().matchAll(/create table (?:if not exists )?(?:public\.)?([a-z_]+)\s*\(([\s\S]*?)\n\);/gi)) {
      const body = m[2]!.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
      const multi = /^\s*primary key\s*\(([^)]+)\)/im.exec(body);
      const single = /^\s*([a-z_]+)\s+[a-z]+[^,\n]*\bprimary key\b/im.exec(body);
      const declared = multi ? multi[1]!.split(",").map((c) => c.trim()) : single ? [single[1]!] : null;
      expect(declared, `no primary key found in the migration for ${m[1]}`).not.toBeNull();
      expect(TABLE_KEYS[m[1]!], `TABLE_KEYS.${m[1]} differs from its migration`).toEqual(declared!);
      checked++;
    }
    expect(checked).toBe(Object.keys(TABLE_KEYS).length);
  });

  test("remove refuses an unfiltered delete", async () => {
    const { calls, cfg } = fake([]);
    await expect(remove(cfg, "run_lock", " ")).rejects.toThrow(/filter is required/);
    expect(calls).toHaveLength(0);
  });

  test("errors carry status and path but never the key", async () => {
    const { cfg } = fake([{ status: 401, body: { message: "bad jwt" } }]);
    try {
      await patch(cfg, "videos", "video_id=eq.1", { status: "done" });
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(SupabaseError);
      expect((e as Error).message).toContain("401");
      expect((e as Error).message).not.toContain("SECRET");
    }
  });

  test("loadSupabaseConfig names both variables when either is missing", () => {
    const saved = [process.env[URL_VAR], process.env[KEY_VAR]];
    delete process.env[URL_VAR];
    delete process.env[KEY_VAR];
    delete Bun.env[URL_VAR];
    delete Bun.env[KEY_VAR];
    try {
      expect(() => loadSupabaseConfig(NAMES)).toThrow(/SUPABASE_URL_EXAMPLE_CONTENT_DB and SUPABASE_KEY_EXAMPLE_CONTENT_DB/);
    } finally {
      if (saved[0]) process.env[URL_VAR] = saved[0];
      if (saved[1]) process.env[KEY_VAR] = saved[1];
    }
  });
});
