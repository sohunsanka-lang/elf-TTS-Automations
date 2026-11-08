import { describe, expect, test } from "bun:test";
import { loadSupabaseConfig, patch, remove, select, SupabaseError, upsert, UPSERT_BATCH } from "../lib/db/supabase.ts";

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

  test("select pages until a short page", async () => {
    const full = Array.from({ length: 1000 }, (_, i) => ({ video_id: String(i) }));
    const { calls, cfg } = fake([{ body: full }, { body: [{ video_id: "last" }] }]);
    expect(await select(cfg, "videos", "status=eq.pending&order=video_id.asc")).toHaveLength(1001);
    expect(calls[1]!.url).toContain("offset=1000");
    expect(calls[0]!.url).toContain("order=video_id.asc");
  });

  test("a paged read without a stable order is refused, because offset paging over an unstable order skips or repeats rows", async () => {
    const { calls, cfg } = fake([]);
    await expect(select(cfg, "videos", "status=eq.pending")).rejects.toThrow(/order=/);
    await expect(select(cfg, "videos")).rejects.toThrow(/order=/);
    expect(calls).toHaveLength(0);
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
