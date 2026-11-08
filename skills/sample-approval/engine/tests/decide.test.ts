import { describe, expect, test } from "bun:test";
import { addDays, approvalOf, candidateCreators, decide, lastApprovalFor } from "../lib/decide.ts";
import type { Config, SampleRow } from "../lib/types.ts";

const CFG: Config = {
  brand: "Test Brand",
  cruva_shop_id: "000000000000000000000000",
  threshold_l30_gmv: 5000,
  cooldown_days: 183,
  max_approves_per_run: 50,
  exempt_handles: [],
  apply: false,
  timezone: "America/Los_Angeles",
};
const TODAY = "2026-10-06";

let seq = 0;
function row(p: Partial<SampleRow> & { creator_id: string }): SampleRow {
  seq++;
  return {
    apply_id: `a${seq}`,
    handle: `creator_${p.creator_id}`,
    status: "To Review",
    timestamp: "2026-10-05T12:00:00.000000",
    med_gmv_revenue: 10_000,
    sampled_product: "p1",
    source: "Open",
    sample_approved: null,
    sample_shipped: null,
    sample_received: null,
    sample_posted: null,
    product_info: { product_id: "p1", units_sold: 100 },
    ...p,
  };
}

function hist(creator_id: string, p: Partial<SampleRow>): SampleRow {
  return row({ creator_id, status: "Posted", ...p });
}

function run(pending: SampleRow[], history: Record<string, SampleRow[]> = {}, cfg: Partial<Config> = {}) {
  const c = { ...CFG, ...cfg };
  const h = new Map<string, SampleRow[]>();
  for (const id of candidateCreators(pending, c).keys()) h.set(id, history[id] ?? []);
  return decide(pending, h, c, TODAY);
}

const decisionOf = (plan: ReturnType<typeof run>, apply_id: string) => plan.rows.find((d) => d.row.apply_id === apply_id)!;

describe("rules", () => {
  test("$5k+ creator with no history is approved", () => {
    const r = row({ creator_id: "c1" });
    const plan = run([r]);
    expect(plan.approveIds).toEqual([r.apply_id]);
    expect(decisionOf(plan, r.apply_id).reason).toBe("eligible");
  });

  test("exactly the threshold qualifies; one dollar under is ignored", () => {
    const at = row({ creator_id: "c1", med_gmv_revenue: 5000 });
    const under = row({ creator_id: "c2", med_gmv_revenue: 4999.99 });
    const plan = run([at, under]);
    expect(plan.approveIds).toEqual([at.apply_id]);
    expect(decisionOf(plan, under.apply_id)).toMatchObject({ decision: "ignore", reason: "under_threshold" });
  });

  test("approval inside the cooldown window → ignore (cooldown)", () => {
    const r = row({ creator_id: "c1" });
    const plan = run([r], { c1: [hist("c1", { sample_approved: "2026-08-01T10:00:00" })] });
    expect(decisionOf(plan, r.apply_id)).toMatchObject({ decision: "ignore", reason: "cooldown" });
    expect(decisionOf(plan, r.apply_id).lastApproval?.date).toBe("2026-08-01");
  });

  test("approval exactly on the cutoff day is still in cooldown; the day before is not", () => {
    const cutoff = addDays(TODAY, -183);
    const a = row({ creator_id: "c1" });
    const b = row({ creator_id: "c2" });
    const plan = run([a, b], {
      c1: [hist("c1", { sample_approved: `${cutoff}T01:00:00` })],
      c2: [hist("c2", { sample_approved: `${addDays(cutoff, -1)}T23:00:00` })],
    });
    expect(decisionOf(plan, a.apply_id).reason).toBe("cooldown");
    expect(decisionOf(plan, b.apply_id).decision).toBe("approve");
  });

  test("old approval (16 months) does not block, whatever previous_approved says", () => {
    const r = row({ creator_id: "c1" });
    const plan = run([r], { c1: [hist("c1", { sample_approved: "2025-06-04T15:05:00.301000" })] });
    expect(plan.approveIds).toEqual([r.apply_id]);
  });

  test("rejected / expired / canceled-before-approval history does not count", () => {
    const r = row({ creator_id: "c1" });
    const plan = run([r], {
      c1: [
        hist("c1", { status: "Rejected", timestamp: "2026-09-20T00:00:00" }),
        hist("c1", { status: "Expired", timestamp: "2026-09-21T00:00:00" }),
        hist("c1", { status: "Canceled", timestamp: "2026-09-22T00:00:00" }),
      ],
    });
    expect(plan.approveIds).toEqual([r.apply_id]);
  });

  test("history rows for a different creator (substring handle match) are not counted", () => {
    const r = row({ creator_id: "c1" });
    const plan = run([r], { c1: [hist("someone_else", { sample_approved: "2026-09-01T00:00:00" })] });
    expect(plan.approveIds).toEqual([r.apply_id]);
  });

  test("one request per creator: best-selling product wins, the rest are ignored", () => {
    const low = row({ creator_id: "c1", product_info: { product_id: "p1", units_sold: 10 } });
    const high = row({ creator_id: "c1", product_info: { product_id: "p2", units_sold: 999 } });
    const plan = run([low, high]);
    expect(plan.approveIds).toEqual([high.apply_id]);
    expect(decisionOf(plan, low.apply_id)).toMatchObject({ decision: "ignore", reason: "one_per_creator" });
  });

  test("tie on units_sold → the older request wins", () => {
    const newer = row({ creator_id: "c1", timestamp: "2026-10-05T00:00:00" });
    const older = row({ creator_id: "c1", timestamp: "2026-10-01T00:00:00" });
    expect(run([newer, older]).approveIds).toEqual([older.apply_id]);
  });

  test("exempt handle is skipped and never fetched or written", () => {
    const r = row({ creator_id: "c1", handle: "VIP_Partner" });
    const c = { ...CFG, exempt_handles: ["@vip_partner"] };
    expect(candidateCreators([r], c).size).toBe(0);
    const plan = decide([r], new Map(), c, TODAY);
    expect(decisionOf(plan, r.apply_id)).toMatchObject({ decision: "skip", reason: "exempt" });
    expect(plan.approveIds).toEqual([]);
    expect(plan.ignoreIds).toEqual([]);
  });

  test("missing GMV is never read as $0: skipped, not ignored", () => {
    const r = row({ creator_id: "c1", med_gmv_revenue: null });
    const plan = run([r]);
    expect(decisionOf(plan, r.apply_id)).toMatchObject({ decision: "skip", reason: "gmv_missing" });
    expect(plan.ignoreIds).toEqual([]);
  });

  test("NaN GMV is treated as missing", () => {
    const r = row({ creator_id: "c1", med_gmv_revenue: Number.NaN });
    expect(decisionOf(run([r]), r.apply_id).reason).toBe("gmv_missing");
  });

  test("over the per-run cap → throws before returning a plan", () => {
    const rows = [row({ creator_id: "c1" }), row({ creator_id: "c2" }), row({ creator_id: "c3" })];
    expect(() => run(rows, {}, { max_approves_per_run: 2 })).toThrow(/max_approves_per_run=2/);
  });

  test("null history (too many rows to page) → skip, never approve blind", () => {
    const r = row({ creator_id: "c1" });
    const plan = decide([r], new Map([["c1", null]]), CFG, TODAY);
    expect(decisionOf(plan, r.apply_id)).toMatchObject({ decision: "skip", reason: "history_too_large" });
    expect(plan.approveIds).toEqual([]);
    expect(plan.ignoreIds).toEqual([]);
  });

  test("a candidate with no fetched history throws instead of approving blind", () => {
    const r = row({ creator_id: "c1" });
    expect(() => decide([r], new Map(), CFG, TODAY)).toThrow(/no history fetched/);
  });

  test("duplicate apply_id in the queue throws", () => {
    const r = row({ creator_id: "c1" });
    expect(() => run([r, { ...r }])).toThrow(/duplicate apply_id/);
  });
});

describe("which history rows count as an approval", () => {
  test("a timestamp on a non-approved status is not an approval", () => {
    for (const status of ["To Review", "Rejected", "Expired", "Ignored", "No Request"]) {
      expect(approvalOf(hist("c1", { status, sample_approved: "2026-10-01T00:00:00" }))).toBeNull();
    }
  });

  test("a creator whose only rows are stamped pending/expired requests is approved, not cooled down", () => {
    const r = row({ creator_id: "c1", sample_approved: "2026-10-04T05:42:00" });
    const plan = run([r], {
      c1: [
        { ...r },
        hist("c1", { status: "Expired", sample_approved: "2026-10-03T18:39:00" }),
      ],
    });
    expect(plan.approveIds).toEqual([r.apply_id]);
  });

  test("Canceled counts only when the product went out (shipped or received)", () => {
    expect(approvalOf(hist("c1", { status: "Canceled", sample_approved: "2026-09-01T00:00:00", sample_shipped: "2026-09-02T00:00:00" }))?.date).toBe("2026-09-01");
    expect(approvalOf(hist("c1", { status: "Canceled", sample_received: "2026-09-05T00:00:00" }))).toEqual({ date: "2026-09-05", approximate: true, status: "Canceled" });
    // stamped but never shipped (cancelled before dispatch): not a sample given
    expect(approvalOf(hist("c1", { status: "Canceled", sample_approved: "2026-09-01T00:00:00" }))).toBeNull();
    expect(approvalOf(hist("c1", { status: "Canceled", timestamp: "2026-09-01T00:00:00" }))).toBeNull();
  });

  test("a creator whose history could not be checked has ALL their requests left for a human", () => {
    const qual = row({ creator_id: "c1", med_gmv_revenue: 9000 });
    const under = row({ creator_id: "c1", med_gmv_revenue: 100 }); // GMV moved between rows
    const plan = decide([qual, under], new Map([["c1", null]]), CFG, TODAY);
    expect(plan.rows.map((x) => x.reason)).toEqual(["history_too_large", "history_too_large"]);
    expect(plan.ignoreIds).toEqual([]);
  });
});

describe("undated approvals (pre-Cruva import rows)", () => {
  test("post-approval status with no date uses the earliest later milestone", () => {
    const a = approvalOf(hist("c1", { status: "Overdue", timestamp: "2025-11-24T20:33:54", sample_received: "2026-03-09T18:47:19" }));
    expect(a).toEqual({ date: "2026-03-09", approximate: true, status: "Overdue" });
  });

  test("no milestones → request date + 14 days", () => {
    const a = approvalOf(hist("c1", { status: "Content Pending", timestamp: "2026-09-01T00:00:00" }));
    expect(a).toEqual({ date: "2026-09-15", approximate: true, status: "Content Pending" });
  });

  test("an undated approval inside the window blocks", () => {
    const r = row({ creator_id: "c1" });
    const plan = run([r], { c1: [hist("c1", { status: "Shipped", timestamp: "2026-09-01T00:00:00" })] });
    expect(decisionOf(plan, r.apply_id).reason).toBe("cooldown");
    expect(decisionOf(plan, r.apply_id).lastApproval?.approximate).toBe(true);
  });

  test("status match is case-insensitive", () => {
    expect(approvalOf(hist("c1", { status: "POSTED", timestamp: "2026-09-01T00:00:00" }))).not.toBeNull();
  });

  test("latest approval wins across rows", () => {
    const l = lastApprovalFor("c1", [
      hist("c1", { sample_approved: "2026-01-01T00:00:00" }),
      hist("c1", { sample_approved: "2026-05-01T00:00:00" }),
      hist("c1", { status: "Rejected" }),
    ]);
    expect(l?.date).toBe("2026-05-01");
  });
});

describe("invariants", () => {
  test("every request lands in exactly one bucket", () => {
    const pending = [
      row({ creator_id: "c1" }),
      row({ creator_id: "c1", product_info: { units_sold: 5 } }),
      row({ creator_id: "c2", med_gmv_revenue: 100 }),
      row({ creator_id: "c3" }),
      row({ creator_id: "c4", med_gmv_revenue: null }),
    ];
    const plan = run(pending, { c3: [hist("c3", { sample_approved: "2026-09-30T00:00:00" })] });
    const ids = [...plan.approveIds, ...plan.ignoreIds, ...plan.rows.filter((d) => d.decision === "skip").map((d) => d.row.apply_id)];
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.sort()).toEqual(pending.map((p) => p.apply_id).sort());
    expect(plan.approveIds.length).toBe(1);
  });

  test("never more than one approval per creator", () => {
    const pending = Array.from({ length: 6 }, (_, i) => row({ creator_id: `c${i % 2}` }));
    const plan = run(pending);
    const creators = plan.rows.filter((d) => d.decision === "approve").map((d) => d.row.creator_id);
    expect(new Set(creators).size).toBe(creators.length);
    expect(creators.length).toBe(2);
  });
});
