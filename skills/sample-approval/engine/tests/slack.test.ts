import { describe, expect, test } from "bun:test";
import { decide } from "../lib/decide.ts";
import { countText, postSlack } from "../lib/slack.ts";
import type { Config, SampleRow } from "../lib/types.ts";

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

const row = (o: Partial<SampleRow>): SampleRow => ({
  apply_id: "a",
  creator_id: "c",
  handle: "h",
  status: "To Review",
  timestamp: "2026-10-05T00:00:00",
  med_gmv_revenue: 10000,
  sampled_product: "p",
  source: "Open",
  sample_approved: null,
  sample_shipped: null,
  sample_received: null,
  sample_posted: null,
  ...o,
});

const plan = decide(
  [
    row({ apply_id: "1", creator_id: "c1", handle: "top", med_gmv_revenue: 20000 }),
    row({ apply_id: "2", creator_id: "c2", handle: "small", med_gmv_revenue: 10 }),
    row({ apply_id: "3", creator_id: "c3", handle: "nogmv", med_gmv_revenue: null }),
  ],
  new Map([["c1", []]]),
  CFG,
  "2026-10-06",
);

describe("slack", () => {
  test("applied: one line with the Cruva-confirmed approved count", () => {
    expect(countText(plan, CFG, "applied", { result: { approved: 12, ignored: 80 } })).toBe("Test Brand sample approvals, Tue, Oct 6: 12 samples approved.");
  });

  test("singular and zero", () => {
    expect(countText(plan, CFG, "applied", { result: { approved: 1, ignored: 0 } })).toEndWith(": 1 sample approved.");
    expect(countText(plan, CFG, "applied", { result: { approved: 0, ignored: 3 } })).toEndWith(": 0 samples approved.");
  });

  test("no handles, GMV or ignore counts reach the client channel", () => {
    const t = countText(plan, CFG, "applied", { result: { approved: 1, ignored: 1 } })!;
    expect(t).not.toContain("@");
    expect(t).not.toContain("$");
    expect(t).not.toContain("ignored");
  });

  test("dry run is labelled and counts planned approvals", () => {
    expect(countText(plan, CFG, "dry-run", {})).toBe("Test Brand sample approvals, Tue, Oct 6 (dry run, nothing approved): 1 sample would be approved.");
  });

  test("a failed run posts nothing to the channel", () => {
    expect(countText(plan, CFG, "applied", { result: { approved: 1, ignored: 0 }, error: new Error("boom") })).toBeNull();
  });

  test("null text → no request", async () => {
    let called = false;
    expect(await postSlack("https://hook", null, async () => ((called = true), new Response("ok")))).toBe(false);
    expect(called).toBe(false);
  });

  test("no webhook → no request", async () => {
    let called = false;
    expect(await postSlack(undefined, "x", async () => ((called = true), new Response("ok")))).toBe(false);
    expect(called).toBe(false);
  });

  test("a failing webhook never throws", async () => {
    expect(await postSlack("https://hook", "x", async () => new Response("no", { status: 500 }))).toBe(false);
    expect(await postSlack("https://hook", "x", async () => { throw new Error("down"); })).toBe(false);
  });

  test("posts {text} as JSON", async () => {
    let body = "";
    await postSlack("https://hook", "hello", async (_u, i) => ((body = String(i.body)), new Response("ok")));
    expect(JSON.parse(body)).toEqual({ text: "hello" });
  });
});
