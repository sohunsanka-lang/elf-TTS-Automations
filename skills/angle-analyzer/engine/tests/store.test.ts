import { describe, expect, test } from "bun:test";
import { LOCK_NAME, memoryStore, supabaseStore } from "../lib/store.ts";

type Call = { method: string; url: string; headers: Record<string, string>; body: unknown };

/** A fake PostgREST: answers each call from `responses` in order, and records what was sent. */
function fake(responses: Array<{ status?: number; body?: unknown }>) {
  const calls: Call[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ method: String(init.method), url: String(url), headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const r = responses.shift() ?? { status: 200, body: [] };
    return new Response(r.body === undefined ? "" : JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as unknown as typeof fetch;
  return { calls, cfg: { url: "https://x.supabase.co", serviceKey: "SECRET", fetcher } };
}

const NOW = new Date("2026-10-12T14:30:00.000Z");
const now = () => NOW;

describe("supabaseStore: shared run lock", () => {
  test("a free lock is taken with one insert-if-absent statement", async () => {
    const { calls, cfg } = fake([{ status: 201, body: [{ name: LOCK_NAME, holder: "A" }] }]);
    const lock = await supabaseStore(cfg).acquireLock("A", 30 * 60_000, now);
    expect(lock).not.toBeNull();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.url).toBe("https://x.supabase.co/rest/v1/run_lock?on_conflict=name");
    expect(calls[0]!.headers.Prefer).toBe("resolution=ignore-duplicates,return=representation");
    expect(calls[0]!.body).toEqual([{ name: LOCK_NAME, holder: "A", expires_at: "2026-10-12T15:00:00.000Z" }]);
  });

  test("a held, unexpired lock is refused: the takeover update matches no row", async () => {
    const { calls, cfg } = fake([{ status: 201, body: [] }, { status: 200, body: [] }]);
    expect(await supabaseStore(cfg).acquireLock("B", 30 * 60_000, now)).toBeNull();
    expect(calls).toHaveLength(2);
    expect(calls[1]!.method).toBe("PATCH");
    // The takeover only matches a lease that has already run out.
    expect(decodeURIComponent(calls[1]!.url)).toContain(`name=eq.${LOCK_NAME}&expires_at=lt.2026-10-12T14:30:00.000Z`);
  });

  test("an expired lease is taken over by the atomic conditional update", async () => {
    const { cfg } = fake([{ status: 201, body: [] }, { status: 200, body: [{ name: LOCK_NAME, holder: "B" }] }]);
    expect(await supabaseStore(cfg).acquireLock("B", 30 * 60_000, now)).not.toBeNull();
  });

  test("renew says whether the lock is still ours: true while our row matches, false once another run took it over", async () => {
    const { cfg } = fake([{ status: 201, body: [{ name: LOCK_NAME }] }, { status: 200, body: [{ name: LOCK_NAME, holder: "A" }] }, { status: 200, body: [] }]);
    const lock = (await supabaseStore(cfg).acquireLock("A", 60_000, now))!;
    expect(await lock.renew()).toBe(true);
    expect(await lock.renew()).toBe(false);
  });

  test("renew and release act only on the holder's own row", async () => {
    const { calls, cfg } = fake([{ status: 201, body: [{ name: LOCK_NAME }] }, { status: 200, body: [{ name: LOCK_NAME }] }, { status: 204 }]);
    const lock = (await supabaseStore(cfg).acquireLock("host:1:abc", 60_000, now))!;
    await lock.renew();
    await lock.release();
    expect(calls[1]!.method).toBe("PATCH");
    expect(calls[1]!.url).toContain(`name=eq.${LOCK_NAME}&holder=eq.host%3A1%3Aabc`);
    expect(calls[2]!.method).toBe("DELETE");
    expect(calls[2]!.url).toContain(`name=eq.${LOCK_NAME}&holder=eq.host%3A1%3Aabc`);
  });
});

describe("supabaseStore: spend ledger", () => {
  test("every billed call is its own row, keyed by its entry id, and a repeated id is ignored by the database", async () => {
    const { calls, cfg } = fake([{ status: 201, body: [] }]);
    await supabaseStore(cfg).recordSpend([
      { id: "11111111-1111-4111-8111-111111111111", at: "2026-10-12T14:00:00.000Z", video_id: "1", model: "m", cost_usd: 0.002 },
      { id: "22222222-2222-4222-8222-222222222222", at: "2026-10-12T14:00:01.000Z", video_id: "1", model: "m", cost_usd: 0.003 },
    ]);
    expect(calls[0]!.url).toBe("https://x.supabase.co/rest/v1/spend_ledger?on_conflict=entry_id");
    expect(calls[0]!.headers.Prefer).toContain("resolution=ignore-duplicates");
    expect(calls[0]!.body).toEqual([
      { entry_id: "11111111-1111-4111-8111-111111111111", at: "2026-10-12T14:00:00.000Z", video_id: "1", model: "m", cost_usd: 0.002 },
      { entry_id: "22222222-2222-4222-8222-222222222222", at: "2026-10-12T14:00:01.000Z", video_id: "1", model: "m", cost_usd: 0.003 },
    ]);
  });

  test("an entry with no id still gets one, so no row is ever written without a key", async () => {
    const { calls, cfg } = fake([{ status: 201, body: [] }]);
    await supabaseStore(cfg).recordSpend([{ at: "2026-10-12T14:00:00.000Z", video_id: "1", model: "m", cost_usd: 0.002 }]);
    expect((calls[0]!.body as { entry_id: string }[])[0]!.entry_id).toMatch(/^[0-9a-f-]{36}$/);
  });

  test("nothing queued sends nothing", async () => {
    const { calls, cfg } = fake([]);
    await supabaseStore(cfg).recordSpend([]);
    expect(calls).toHaveLength(0);
  });

  test("the week's spend is the sum of the ledger since Monday, read in a stable order", async () => {
    const { calls, cfg } = fake([{ body: [{ cost_usd: "1.25" }, { cost_usd: 0.5 }, { cost_usd: null }] }]);
    expect(await supabaseStore(cfg).costSince("2026-10-12T00:00:00.000Z")).toBeCloseTo(1.75, 9);
    // the reader adds the key column so it can ask for the rows after the last id; no offset
    expect(calls[0]!.url).toContain("/rest/v1/spend_ledger?select=cost_usd,id&at=gte.2026-10-12T00%3A00%3A00.000Z&order=id.asc");
    expect(calls[0]!.url).not.toContain("offset=");
  });
});

describe("supabaseStore: every paged read is walked by the table's key, never by offset", () => {
  test("statuses, allVideos, allAnalyses and storedText", async () => {
    const { calls, cfg } = fake([]);
    const s = supabaseStore(cfg);
    await s.statuses();
    await s.allVideos("2026-10-01");
    await s.allAnalyses();
    await s.storedText();
    // allVideos asks for posted_on then video_id; the reader walks by video_id and sorts the rows afterwards
    expect(calls.map((c) => /order=([^&]+)/.exec(c.url)![1])).toEqual(["video_id.asc", "video_id.asc", "video_id.asc", "video_id.asc"]);
    for (const c of calls) expect(c.url).not.toContain("offset=");
  });

  test("allVideos comes back by posted day, then video id, as it did with the database's own order", async () => {
    const { cfg } = fake([{ body: [{ video_id: "1", posted_on: "2026-10-03" }, { video_id: "2", posted_on: "2026-10-01" }, { video_id: "3", posted_on: "2026-10-01" }] }]);
    expect((await supabaseStore(cfg).allVideos("2026-10-01")).map((v) => v.video_id)).toEqual(["2", "3", "1"]);
  });
});

describe("memoryStore: the same lock and ledger contract", () => {
  test("a second run cannot take a held lock, can after release, and can after the lease lapses", async () => {
    let t = NOW.getTime();
    const clock = () => new Date(t);
    const s = memoryStore(clock);
    const a = await s.acquireLock("A", 60_000, clock);
    expect(a).not.toBeNull();
    expect(await s.acquireLock("B", 60_000, clock)).toBeNull();
    t += 30_000;
    await a!.renew();
    t += 45_000; // 75 s after the start but only 45 s after the renewal
    expect(await s.acquireLock("B", 60_000, clock)).toBeNull();
    await a!.release();
    const b = await s.acquireLock("B", 60_000, clock);
    expect(b).not.toBeNull();
    t += 120_000; // B never renewed: its lease lapses and C takes over
    expect(await s.acquireLock("C", 60_000, clock)).not.toBeNull();
    await b!.release(); // B's late release must not free C's lock
    expect(s.lock?.holder).toBe("C");
  });

  test("the same charge written twice is stored once", async () => {
    const s = memoryStore();
    const e = { id: "a", at: "2026-10-12T01:00:00.000Z", video_id: "y", model: "m", cost_usd: 1.5 };
    await s.recordSpend([e]);
    await s.recordSpend([e, { ...e, id: "b" }]);
    expect(s.spend.map((x) => x.id)).toEqual(["a", "b"]);
    expect(await s.costSince("2026-10-12T00:00:00.000Z")).toBe(3);
  });

  test("recorded spend is summed from the ledger by time", async () => {
    const s = memoryStore();
    await s.recordSpend([
      { at: "2026-10-11T00:00:00.000Z", video_id: "x", model: "m", cost_usd: 5 },
      { at: "2026-10-12T01:00:00.000Z", video_id: "y", model: "m", cost_usd: 1.5 },
    ]);
    expect(await s.costSince("2026-10-12T00:00:00.000Z")).toBe(1.5);
  });
});

describe("runs table", () => {
  const start = { started_at: "2026-10-12T14:30:00.000Z", holder: "h:1", engine_commit: "abc", model: "m" };
  const fin = { finished_at: "2026-10-12T14:40:00.000Z", exit_code: 0, stop_reason: null, scanned: 5, selected: 3, done: 3, restricted: 0, failed: 0, pending: 0, cost_usd: 0.01 };

  test("supabaseStore inserts a runs row and closes it by id", async () => {
    const { calls, cfg } = fake([{ status: 201, body: [{ id: 7 }] }, { status: 204 }]);
    const s = supabaseStore(cfg);
    const id = await s.startRun(start);
    expect(id).toBe(7);
    await s.finishRun(id, fin);
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.url).toContain("/rest/v1/runs");
    expect(calls[0]!.body).toEqual([start]);
    expect(calls[1]!.method).toBe("PATCH");
    expect(calls[1]!.url).toContain("runs?id=eq.7");
    expect(calls[1]!.body).toEqual(fin);
  });

  test("an insert that returns no id fails loudly", async () => {
    const { cfg } = fake([{ status: 201, body: [] }]);
    await expect(supabaseStore(cfg).startRun(start)).rejects.toThrow("no id");
  });

  test("memoryStore keeps an open row until it is closed", async () => {
    const s = memoryStore();
    const id = await s.startRun(start);
    expect(s.runs[0]!.finished_at).toBeUndefined();
    await s.finishRun(id, { ...fin, exit_code: 3, stop_reason: "cap" });
    expect(s.runs[0]).toMatchObject({ id, exit_code: 3, stop_reason: "cap", done: 3 });
    await expect(s.finishRun(99, fin)).rejects.toThrow();
  });
});
