import { describe, expect, test } from "bun:test";
import { approve, CruvaError, fetchApprovalsBetween, fetchHistory, ignore, listSamples, PartialWriteError, post, type Client } from "../lib/cruva.ts";
import { render } from "../lib/render.ts";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crashReport, degradedOf, loadConfig, runOnce, runPaths, todayIn } from "../sample-approval.ts";
import type { Config } from "../lib/types.ts";

const CFG: Config = {
  brand: "Test Brand",
  cruva_shop_id: "000000000000000000000000",
  threshold_l30_gmv: 5000,
  cooldown_days: 183,
  max_approves_per_run: 50,
  exempt_handles: [],
  apply: true,
  timezone: "America/Los_Angeles",
};

function apiRow(o: Record<string, unknown>) {
  return {
    apply_id: "x",
    creator_id: "c",
    handle: "h",
    status: "To Review",
    timestamp: "2026-10-05T12:00:00.000000",
    med_gmv_revenue: 10000,
    sampled_product: "p1",
    source: "Open",
    sample_approved: null,
    sample_shipped: null,
    sample_received: null,
    sample_posted: null,
    ignore: false,
    hidden: false,
    product_info: { product_id: "p1", product_name: "Product One", units_sold: 100 },
    ...o,
  };
}

interface Call { path: string; body: any }

/** Fake Cruva: answers list calls from `queue` / `histories`, records writes. */
function fakeClient(opts: {
  queue: any[];
  histories?: Record<string, any[]>;
  /** Rows returned for approval_time sweeps (filtered to the window by sample_approved). */
  approvals?: any[];
  approveCount?: (n: number) => number;
  ignoreCount?: (n: number) => number;
  listBody?: (body: any) => unknown;
}) {
  const calls: Call[] = [];
  const respond = (status: number, json: unknown) => new Response(JSON.stringify(json), { status });
  const client: Client = {
    apiKey: "k",
    shopId: "s",
    sleep: async () => {},
    fetcher: async (url, init) => {
      const path = url.replace(/^https:\/\/api\.cruva\.com\/v1/, "");
      const body = JSON.parse(String(init.body));
      calls.push({ path, body });
      if (path === "/affiliate/samples/list") {
        if (opts.listBody) return respond(200, opts.listBody(body));
        if (body.filters.approval_time) {
          const { from, to } = body.filters.approval_time;
          const rows = (opts.approvals ?? []).filter((r) => r.sample_approved.slice(0, 10) >= from && r.sample_approved.slice(0, 10) <= to);
          return respond(200, { data: { results: rows, has_more: false } });
        }
        const rows = body.filters.handle ? (opts.histories?.[body.filters.handle] ?? []) : opts.queue;
        return respond(200, { data: { results: rows, has_more: false, page: 1, page_size: 100, total_count: rows.length } });
      }
      if (path === "/affiliate/samples/approve") {
        const n = body.apply_ids.length;
        return respond(200, { data: { message: "ok", success_count: opts.approveCount ? opts.approveCount(n) : n } });
      }
      if (path === "/affiliate/samples/ignore") {
        const n = body.apply_ids.length;
        return respond(200, { data: { ignored: true, updated_count: opts.ignoreCount ? opts.ignoreCount(n) : n } });
      }
      return respond(404, { error: "Not found" });
    },
  };
  return { client, calls, writes: () => calls.filter((c) => c.path !== "/affiliate/samples/list") };
}

const QUEUE = [
  apiRow({ apply_id: "big1", creator_id: "c1", handle: "big" }),
  apiRow({ apply_id: "big2", creator_id: "c1", handle: "big", product_info: { units_sold: 1 } }),
  apiRow({ apply_id: "recent", creator_id: "c2", handle: "recent" }),
  apiRow({ apply_id: "small", creator_id: "c3", handle: "small", med_gmv_revenue: 200, source: "TC" }),
  apiRow({ apply_id: "already", creator_id: "c4", handle: "already", ignore: true }),
];
const HIST = {
  big: [apiRow({ apply_id: "old", creator_id: "c1", status: "Posted", sample_approved: "2025-01-01T00:00:00" })],
  recent: [
    apiRow({ apply_id: "r1", creator_id: "c2", status: "Shipped", sample_approved: "2026-09-28T00:00:00" }),
    apiRow({ apply_id: "r2", creator_id: "other", status: "Posted", sample_approved: "2026-09-29T00:00:00" }),
  ],
};

describe("runOnce", () => {
  test("dry run makes zero write calls even with config apply:true", async () => {
    const f = fakeClient({ queue: QUEUE, histories: HIST });
    const r = await runOnce(f.client, CFG, "2026-10-06", false);
    expect(r.wrote).toBe(false);
    expect(f.writes()).toEqual([]);
    expect(r.plan.approveIds).toEqual(["big1"]);
    expect(r.plan.ignoreIds.sort()).toEqual(["big2", "recent", "small"]);
    expect(r.alreadyIgnored).toBe(1);
  });

  test("--apply with config apply:false makes zero write calls", async () => {
    const f = fakeClient({ queue: QUEUE, histories: HIST });
    const r = await runOnce(f.client, { ...CFG, apply: false }, "2026-10-06", true);
    expect(r.wrote).toBe(false);
    expect(f.writes()).toEqual([]);
  });

  test("apply: approves first, then ignores, never permanently; history only for candidates", async () => {
    const f = fakeClient({ queue: QUEUE, histories: HIST });
    const r = await runOnce(f.client, CFG, "2026-10-06", true);
    expect(r.error).toBeUndefined();
    expect(r.result).toEqual({ approved: 1, ignored: 3 });
    const w = f.writes();
    expect(w.map((c) => c.path)).toEqual(["/affiliate/samples/approve", "/affiliate/samples/ignore"]);
    expect(w[0]!.body).toEqual({ apply_ids: ["big1"] });
    expect(JSON.stringify(w[1]!.body)).not.toContain("permanent");
    const historyHandles = f.calls.filter((c) => c.body.filters?.handle).map((c) => c.body.filters.handle);
    expect(historyHandles.sort()).toEqual(["big", "recent"]);
  });

  test("approve count mismatch stops before any ignore", async () => {
    const f = fakeClient({ queue: QUEUE, histories: HIST, approveCount: () => 0 });
    const r = await runOnce(f.client, CFG, "2026-10-06", true);
    expect(r.error?.message).toMatch(/sent 1, Cruva confirmed 0/);
    expect(f.writes().map((c) => c.path)).toEqual(["/affiliate/samples/approve"]);
  });

  test("one creator with an unfetchable history is left for a human; the rest of the run proceeds", async () => {
    const f = fakeClient({
      queue: QUEUE,
      histories: HIST,
      listBody: (body) => {
        if (body.filters.handle === "big") return { data: { results: [apiRow({})], has_more: true } };
        const rows = body.filters.approval_time ? [] : body.filters.handle ? (HIST as any)[body.filters.handle] ?? [] : QUEUE;
        return { data: { results: rows, has_more: false } };
      },
    });
    const r = await runOnce(f.client, CFG, "2026-10-06", true);
    expect(r.error).toBeUndefined();
    expect(r.plan.approveIds).toEqual([]);
    const big = r.plan.rows.filter((d) => d.row.creator_id === "c1");
    expect(big.map((d) => d.reason)).toEqual(["history_too_large", "history_too_large"]);
    expect(r.plan.ignoreIds.sort()).toEqual(["recent", "small"]);
    const md = render(r.plan, CFG, "applied", { alreadyIgnored: 0, result: r.result });
    expect(md).toContain("check by hand");
  });

  test("approved creators whose last sample is Overdue are called out", async () => {
    const hist = { big: [apiRow({ apply_id: "o", creator_id: "c1", status: "Overdue", sample_approved: "2025-01-01T00:00:00" })], recent: HIST.recent };
    const f = fakeClient({ queue: QUEUE, histories: hist });
    const r = await runOnce(f.client, CFG, "2026-10-06", false);
    expect(r.plan.approveIds).toEqual(["big1"]);
    expect(render(r.plan, CFG, "dry-run", { alreadyIgnored: 0 })).toContain("Prior sample never posted (last request Overdue), approved because it is outside the 183-day window: @big");
  });

  test("a creator who renamed after an approval is still caught by the creator_id sweep", async () => {
    const queue = [apiRow({ apply_id: "n1", creator_id: "c9", handle: "newname" })];
    const approvals = [apiRow({ apply_id: "old", creator_id: "c9", handle: "oldname", status: "Shipped", sample_approved: "2026-08-15T10:00:00" })];
    const f = fakeClient({ queue, histories: { newname: [] }, approvals });
    const r = await runOnce(f.client, CFG, "2026-10-06", true);
    expect(r.plan.approveIds).toEqual([]);
    expect(r.plan.rows[0]).toMatchObject({ decision: "ignore", reason: "cooldown" });
    expect(r.plan.rows[0]!.lastApproval?.date).toBe("2026-08-15");
  });

  test("no candidates → no sweep calls", async () => {
    const f = fakeClient({ queue: [apiRow({ apply_id: "s", creator_id: "c", med_gmv_revenue: 1 })] });
    await runOnce(f.client, CFG, "2026-10-06", false);
    expect(f.calls.filter((c) => c.body.filters?.approval_time)).toEqual([]);
  });

  test("a failing second approve chunk reports the 50 Cruva already confirmed, and ignores nothing", async () => {
    const queue = Array.from({ length: 60 }, (_, i) => apiRow({ apply_id: `q${i}`, creator_id: `c${i}`, handle: `h${i}` }));
    let chunk = 0;
    const f = fakeClient({ queue, approveCount: (n) => (++chunk === 1 ? n : 0) });
    const r = await runOnce(f.client, { ...CFG, max_approves_per_run: 100 }, "2026-10-06", true);
    expect(r.error).toBeInstanceOf(PartialWriteError);
    expect(r.result).toEqual({ approved: 50, ignored: 0 });
    expect(f.writes().every((c) => c.path === "/affiliate/samples/approve")).toBe(true);
  });

  test("a queue over 1,000 rows doesn't stop the run: every qualifying request is fetched by GMV filter", async () => {
    const small = (i: number) => apiRow({ apply_id: `s${i}`, creator_id: `sc${i}`, handle: `s${i}`, med_gmv_revenue: 10 });
    const big = apiRow({ apply_id: "deep", creator_id: "cbig", handle: "deep", med_gmv_revenue: 50000 }); // past row 1,000
    const f = fakeClient({
      queue: [],
      listBody: (body) => {
        if (body.filters.approval_time || body.filters.handle) return { data: { results: [], has_more: false } };
        if (body.filters.affiliate_performance) return { data: { results: [big], has_more: false, total_count: 1 } };
        const rows = Array.from({ length: 100 }, (_, i) => small((body.page_number - 1) * 100 + i));
        return { data: { results: rows, has_more: true, total_count: 1500 } };
      },
    });
    const r = await runOnce(f.client, CFG, "2026-10-06", false);
    expect(r.truncated).toEqual({ total: 1500, fetched: 1001 });
    expect(r.plan.approveIds).toEqual(["deep"]);
    expect(r.plan.ignoreIds.length).toBe(1000);
    const filt = f.calls.find((c) => c.body.filters?.affiliate_performance);
    expect(filt!.body.filters).toEqual({ sample_status: ["To Review"], affiliate_performance: { min_gmv: 5000 } });
    expect(degradedOf(r)[0]!.reason).toContain("queue over 1,000 rows (1500 total)");
    expect(render(r.plan, CFG, "dry-run", { alreadyIgnored: 0, truncated: r.truncated })).toContain("Queue over 1,000 (1500 total)");
  });

  test("cap exceeded throws before any write", async () => {
    const f = fakeClient({ queue: QUEUE, histories: HIST });
    await expect(runOnce(f.client, { ...CFG, max_approves_per_run: 0 }, "2026-10-06", true)).rejects.toThrow(/max_approves_per_run/);
    expect(f.writes()).toEqual([]);
  });
});

describe("cruva client", () => {
  test("unknown envelope is schema drift, not an empty queue", async () => {
    const f = fakeClient({ queue: [], listBody: () => ({ data: [] }) });
    await expect(listSamples(f.client, {}, "q")).rejects.toThrow(/unrecognized envelope/);
  });

  test("row missing med_gmv_revenue throws", async () => {
    const bad = apiRow({});
    delete (bad as any).med_gmv_revenue;
    const f = fakeClient({ queue: [bad] });
    await expect(listSamples(f.client, {}, "q")).rejects.toThrow(/missing "med_gmv_revenue"/);
  });

  test("history keeps only the exact creator_id", async () => {
    const f = fakeClient({ queue: [], histories: HIST });
    const rows = await fetchHistory(f.client, "recent", "c2");
    expect(rows?.map((r) => r.apply_id)).toEqual(["r1"]);
  });

  test("a handle matching more than 1,000 rows returns null history instead of throwing", async () => {
    const f = fakeClient({ queue: [], listBody: () => ({ data: { results: [apiRow({})], has_more: true } }) });
    expect(await fetchHistory(f.client, "amy", "c1")).toBeNull();
  });

  test("paging stops at the 1,000-row cap with an error", async () => {
    const f = fakeClient({ queue: [], listBody: () => ({ data: { results: [apiRow({})], has_more: true } }) });
    await expect(listSamples(f.client, {}, "q")).rejects.toThrow(/more than 1000 rows/);
  });

  test("a response without a boolean has_more is drift, not the last page", async () => {
    const f = fakeClient({ queue: [], listBody: () => ({ data: { results: [apiRow({})] } }) });
    await expect(listSamples(f.client, {}, "q")).rejects.toThrow(/no boolean has_more/);
  });

  test("the approval sweep walks week windows, halves a window over the cap, and dedupes", async () => {
    const windows: string[] = [];
    const f = fakeClient({
      queue: [],
      listBody: (body) => {
        const { from, to } = body.filters.approval_time;
        const w = `${from}..${to}`;
        if (windows.at(-1) !== w) windows.push(w); // one entry per window, not per page
        if (from === "2026-09-01" && to === "2026-09-08") return { data: { results: [apiRow({})], has_more: true } }; // over the cap
        return { data: { results: [apiRow({ apply_id: "same", creator_id: "c1", sample_approved: `${from}T00:00:00` })], has_more: false } };
      },
    });
    const rows = await fetchApprovalsBetween(f.client, "2026-09-01", "2026-09-10");
    expect(windows.slice(0, 3)).toEqual(["2026-09-01..2026-09-08", "2026-09-01..2026-09-05", "2026-09-05..2026-09-08"]);
    expect(windows.at(-1)).toBe("2026-09-08..2026-09-11");
    expect(rows.map((r) => r.apply_id)).toEqual(["same"]);
  });

  test("a network error mid-write keeps the confirmed count", async () => {
    let n = 0;
    const c: Client = {
      apiKey: "k",
      shopId: "s",
      sleep: async () => {},
      fetcher: async (_u, i) => {
        if (++n === 2) throw new Error("socket hang up");
        const k = JSON.parse(String(i.body)).apply_ids.length;
        return new Response(JSON.stringify({ data: { success_count: k } }), { status: 200 });
      },
    };
    const err = await approve(c, Array.from({ length: 70 }, (_, i) => `a${i}`)).catch((e) => e);
    expect(err).toBeInstanceOf(PartialWriteError);
    expect(err.confirmed).toBe(50);
    expect(err.message).toContain("outcome is unknown");
  });

  test("a null or empty identifier is refused at the boundary, never stringified", async () => {
    for (const bad of [{ apply_id: null }, { creator_id: null }, { apply_id: "" }, { status: null }]) {
      const f = fakeClient({ queue: [apiRow(bad)] });
      await expect(listSamples(f.client, {}, "q")).rejects.toThrow(/empty or non-scalar/);
    }
  });

  test("a missing handle is allowed: ignored under the threshold, left for a human over it", async () => {
    const queue = [
      apiRow({ apply_id: "nh-small", creator_id: "c1", handle: null, med_gmv_revenue: 10 }),
      apiRow({ apply_id: "nh-big", creator_id: "c2", handle: "", med_gmv_revenue: 90000 }),
    ];
    const f = fakeClient({ queue });
    const r = await runOnce(f.client, CFG, "2026-10-06", false);
    const by = Object.fromEntries(r.plan.rows.map((d) => [d.row.apply_id, `${d.decision}:${d.reason}`]));
    expect(by).toEqual({ "nh-small": "ignore:under_threshold", "nh-big": "skip:handle_missing" });
    expect(f.calls.some((c) => c.body.filters?.handle !== undefined)).toBe(false);
  });

  test("writes are chunked at 50", async () => {
    const f = fakeClient({ queue: [] });
    const ids = Array.from({ length: 120 }, (_, i) => `id${i}`);
    expect(await ignore(f.client, ids)).toBe(120);
    expect(f.writes().map((c) => c.body.apply_ids.length)).toEqual([50, 50, 20]);
  });

  test("a response with no count is an error, not a silent success", async () => {
    const f = fakeClient({ queue: [], approveCount: () => undefined as unknown as number });
    await expect(approve(f.client, ["a"])).rejects.toThrow(/no count/);
  });

  test("429 is retried; other HTTP errors throw", async () => {
    let n = 0;
    const c: Client = {
      apiKey: "k",
      shopId: "s",
      sleep: async () => {},
      fetcher: async () => (++n < 3 ? new Response("slow down", { status: 429 }) : new Response('{"ok":1}', { status: 200 })),
    };
    expect(await post(c, "/x", {})).toEqual({ ok: 1 });
    const c500: Client = { ...c, fetcher: async () => new Response("boom", { status: 500 }) };
    await expect(post(c500, "/x", {})).rejects.toBeInstanceOf(CruvaError);
  });
});

describe("render + config", () => {
  test("crash before any write says nothing was written", () => {
    const md = crashReport("2026-10-06", "CRUVA_API_KEY is not set", undefined, "https://run");
    expect(md).toContain("FAILED before any write");
    expect(md).toContain("Nothing was approved or ignored");
    expect(md).toContain("https://run");
  });

  test("crash after writes keeps the confirmed counts and never claims nothing was written", async () => {
    const f = fakeClient({ queue: QUEUE, histories: HIST });
    const run = await runOnce(f.client, CFG, "2026-10-06", true);
    const md = crashReport("2026-10-06", "EACCES: reports dir", run);
    expect(md).toContain("FAILED after writing to Cruva");
    expect(md).toContain("Cruva confirmed 1 approved and 3 ignored");
    expect(md).not.toContain("Nothing was approved");
    expect(md).toContain("- @big big1");
    expect(md).toContain("- @small small (under_threshold)");
    expect(md).toContain("## Planned for approval (1)");
    expect(md).toContain("only the confirmed counts above are known to have reached Cruva");
    expect(md).not.toContain("Sent for");
  });

  test("an apply run with nothing to write that then crashes does not claim writes", async () => {
    const f = fakeClient({ queue: [] });
    const run = await runOnce(f.client, CFG, "2026-10-06", true);
    expect(run.wrote).toBe(true);
    expect(run.attempted).toBe(false);
    expect(f.writes()).toEqual([]);
    expect(crashReport("2026-10-06", "x", run)).toContain("FAILED before any write");
  });

  test("a dry run that crashes is still 'before any write'", async () => {
    const f = fakeClient({ queue: QUEUE, histories: HIST });
    const run = await runOnce(f.client, CFG, "2026-10-06", false);
    expect(crashReport("2026-10-06", "x", run)).toContain("FAILED before any write");
  });

  test("report lists every decision and says nothing was written on a dry run", async () => {
    const f = fakeClient({ queue: QUEUE, histories: HIST });
    const r = await runOnce(f.client, CFG, "2026-10-06", false);
    const md = render(r.plan, CFG, "dry-run", { alreadyIgnored: r.alreadyIgnored });
    expect(md).toContain("Mode: **dry-run**");
    expect(md).toContain("nothing written");
    for (const id of ["big1", "big2", "recent", "small"]) expect(md).toContain(id);
    expect(md).toContain("of which 1 came from a target collab invite");
    expect(md).toContain("1 in cooldown; 1 extra requests from approved creators");
  });

  const writeCfg = (o: Record<string, unknown>) => {
    const dir = mkdtempSync(join(tmpdir(), "sa-cfg-"));
    const path = join(dir, "sample-approval.json");
    writeFileSync(path, JSON.stringify(o));
    return path;
  };
  const example = () => JSON.parse(require("node:fs").readFileSync(`${import.meta.dir}/../config.example.json`, "utf8"));

  test("config.example.json is refused until its [VERIFY] shop id is filled", () => {
    expect(() => loadConfig(`${import.meta.dir}/../config.example.json`)).toThrow(/24-hex internal shop id/);
  });

  test("a filled example config loads and ships as a dry run", () => {
    const cfg = loadConfig(writeCfg({ ...example(), brand: "Demo", cruva_shop_id: "0123456789abcdef01234567" }));
    expect(cfg.apply).toBe(false);
    expect(cfg.threshold_l30_gmv).toBe(5000);
    expect(cfg.cooldown_days).toBe(183);
  });

  test("missing or wrong-typed keys and an unknown timezone are named errors", () => {
    const ok = { ...example(), brand: "Demo", cruva_shop_id: "0123456789abcdef01234567" };
    expect(() => loadConfig(writeCfg({ ...ok, timezone: undefined }))).toThrow(/"timezone" must be a string/);
    expect(() => loadConfig(writeCfg({ ...ok, apply: "yes" }))).toThrow(/"apply" must be a boolean/);
    expect(() => loadConfig(writeCfg({ ...ok, timezone: "Mars/Olympus" }))).toThrow();
    expect(() => loadConfig(writeCfg({ ...ok, exempt_handles: "x" }))).toThrow(/exempt_handles/);
  });

  test("non-finite or fractional numbers are refused (1e999 parses as Infinity)", () => {
    const ok = { ...example(), brand: "Demo", cruva_shop_id: "0123456789abcdef01234567" };
    const raw = (k: string, v: string) => {
      const p = writeCfg(ok);
      writeFileSync(p, JSON.stringify(ok).replace(new RegExp(`"${k}":[^,}]+`), `"${k}":${v}`));
      return p;
    };
    expect(() => loadConfig(raw("threshold_l30_gmv", "1e999"))).toThrow(/finite/);
    expect(() => loadConfig(raw("max_approves_per_run", "1e999"))).toThrow(/whole number/);
    expect(() => loadConfig(raw("cooldown_days", "182.5"))).toThrow(/whole number/);
    expect(() => loadConfig(writeCfg({ ...ok, exempt_handles: [1] }))).toThrow(/list of handles/);
  });

  test("a second run the same day never overwrites the first run's report or JSON files", () => {
    const dir = mkdtempSync(join(tmpdir(), "sa-paths-"));
    mkdirSync(join(dir, "reports"));
    const a = runPaths(dir, "2026-10-06", "-dryrun", "dry-run");
    writeFileSync(a.report, "first");
    const b = runPaths(dir, "2026-10-06", "-dryrun", "dry-run");
    expect(b.report).not.toBe(a.report);
    expect(b.base).not.toBe(a.base);
    expect(b.base).toContain(b.report.slice(b.report.lastIndexOf("/") + 1).replace(/\.md$/, ""));
  });

  test("the run record lists every request left for a human", async () => {
    const queue = [apiRow({ apply_id: "nogmv", creator_id: "c7", handle: "nogmv", med_gmv_revenue: null })];
    const f = fakeClient({ queue });
    const r = await runOnce(f.client, CFG, "2026-10-06", false);
    expect(degradedOf(r)).toEqual([{ step: "decide @nogmv nogmv", reason: "gmv_missing", fallback: "left in To Review for a human" }]);
  });

  test("todayIn follows the configured timezone", () => {
    const t = new Date("2026-10-06T05:00:00Z"); // 22:00 the previous day in LA
    expect(todayIn("America/Los_Angeles", t)).toBe("2026-10-05");
    expect(todayIn("UTC", t)).toBe("2026-10-06");
  });

  test("runOnce returns the raw rows it decided from (for the inputs snapshot)", async () => {
    const f = fakeClient({ queue: QUEUE, histories: HIST });
    const r = await runOnce(f.client, CFG, "2026-10-06", false);
    expect(r.inputs.pending.map((x) => x.apply_id).sort()).toEqual(["big1", "big2", "recent", "small"]);
    expect(Object.keys(r.inputs.history).sort()).toEqual(["c1", "c2"]);
    expect(Date.parse(r.inputs.pulledAt)).not.toBeNaN();
  });
});
