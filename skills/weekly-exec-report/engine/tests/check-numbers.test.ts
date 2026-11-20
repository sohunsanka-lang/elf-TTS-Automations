import { describe, expect, test } from "bun:test";
import { checkNumbers, numbersIn, checksMarkdown } from "../check-numbers.ts";
import { cohortRead, retentionRead, retentionTitle } from "../format.ts";
import { toDeckData } from "../deck.ts";
import { consistentFacts as consistent, facts, rc, trending } from "./fixture.ts";

const run = (insights: Record<string, unknown> | null, mutate?: (d: ReturnType<typeof toDeckData>) => void) => {
  const f = consistent();
  const data = toDeckData({ config: rc, facts: f, trending, insights: insights as never });
  mutate?.(data);
  return checkNumbers({ facts: f, data, insights: insights as never, tiers: null, competitors: null, headline: "", today: "2026-09-26" });
};

describe("numbersIn", () => {
  test("reads money, percents and multiples with their precision; skips dates, handles and small counts", () => {
    const n = numbersIn("Shop GMV $33.4K, up 5.8% on Nov 2 to 8, 2.8x ROAS, 1,634 units from @gghb474 in 3 days");
    expect(n.map((x) => x.raw)).toEqual(["$33.4K", "5.8%", "2.8x", "1,634"]);
    expect(n[0]!.value).toBe(33400);
    expect(n[0]!.tol).toBeCloseTo(50);
  });
});

describe("retention copy", () => {
  test("the title leads with what the slide shows: active creators against last week", () => {
    expect(retentionTitle({ active: 322, activePrevious: 309, retained: 77 })).toBe("322 active creators, up 4.2% on the prior week; 77 also posted last week");
    expect(retentionTitle({ active: 290, activePrevious: 309, retained: 60 })).toContain("down 6.1%");
  });
  test("the cohort read names the months and reads only finished month-1 shares from the rows shown", () => {
    const rows = facts().cohorts!.slice(-3); // Jun, Jul finished in month 1; Aug still in month 1
    expect(cohortRead(rows)).toBe("Posted again in month 1: 24.5% of the Jul 2026 cohort, up from 21.4% for Jun 2026. Aug 2026 is still in month 1 (13.5% so far).");
    expect(retentionRead(rows)).toStartWith("improving");
    expect(retentionRead(rows)).toContain("Jun 2026 21.4%, Jul 2026 24.5%");
  });
});

describe("checkNumbers", () => {
  test("a consistent fixture passes every check", () => {
    expect(run(null).filter((r) => r.status === "fail")).toEqual([]);
  });

  test("a tile % that does not match its raw values fails (the shared synthetic fixture)", () => {
    const f = facts();
    const data = toDeckData({ config: rc, facts: f, trending, insights: null });
    const rows = checkNumbers({ facts: f, data, insights: null, tiers: null, competitors: null, headline: "", today: "2026-09-26" });
    expect(rows.find((r) => r.check === "Shop GMV tile change")?.status).toBe("fail");
  });

  test("e.l.f. 2026-11-18: a 'less' headline over a week where active creators rose fails", () => {
    // active creators fell 1,346 -> 1,111 in the fixture; claim they rose
    const rows = run({ takeaways: "Active creators rose this week as newer cohorts post more." });
    const dir = rows.find((r) => r.group === "Direction" && r.check === "takeaways");
    expect(dir?.status).toBe("fail");
    expect(dir?.detail).toContain("active creators");
  });

  test("a shop metric is checked even in a sentence that names a product", () => {
    const rows = run({ glance: { figure: "$1K", figureLabel: "x", read: "Shop GMV rose 12.0%, led by the Towels bundle.", actions: [] } });
    const f = consistent();
    const up = f.statsW.total_gmv.percent_change! > 0;
    expect(rows.find((r) => r.group === "Direction" && r.check === "glance read")?.status).toBe(up ? "pass" : "fail");
    const flip = run({ glance: { figure: "$1K", figureLabel: "x", read: `Shop GMV ${up ? "fell" : "rose"} 12.0%, led by the Towels bundle.`, actions: [] } });
    expect(flip.find((r) => r.group === "Direction" && r.check === "glance read")?.status).toBe("fail");
  });

  test("a number that is not in the data fails until it is declared with a source", () => {
    const say = { productTakeaway: "Stock is 10,979 units." };
    expect(run(say).find((r) => r.check === "product takeaway")?.status).toBe("fail");
    const ok = run({ ...say, checked: [{ value: "10,979", source: "search_brand_skus, pulled Nov 12" }] });
    expect(ok.find((r) => r.check === "product takeaway")?.status).toBe("pass");
  });

  test("affiliate GMV quoted at another figure without its basis is flagged", () => {
    const rows = run({ takeaways: "Affiliate GMV reached $99.9K this week." });
    expect(rows.find((r) => r.group === "Same name" && r.check.startsWith("takeaways"))?.status).toBe("warn");
  });

  test("a due date whose weekday is wrong, or inside the report week, fails", () => {
    const rows = run({ actions: [{ action: "A", owner: "[owner]", due: "Tue Sep 29" }, { action: "B", owner: "[owner]", due: "Tue Sep 22" }] });
    expect(rows.filter((r) => r.group === "Dates").map((r) => r.status)).toEqual(["pass", "fail"]);
  });

  test("a broken sum fails", () => {
    const f = consistent();
    f.retentionW.new += 1;
    const data = toDeckData({ config: rc, facts: f, trending, insights: null });
    const rows = checkNumbers({ facts: f, data, insights: null, tiers: null, competitors: null, headline: "", today: "2026-09-26" });
    expect(rows.find((r) => r.check === "new + returning = active")?.status).toBe("fail");
    expect(checksMarkdown(rows, "x")).toContain("| FAIL | Sums | new + returning = active |");
  });
});

test("a daily-vs-campaign ad spend gap is a visible warning, never silent", () => {
  const f = consistent();
  (f as any).daily = { ...((f as any).daily ?? {}), adSpendGap: { daily: 0, campaigns: 18000 } };
  const data = toDeckData({ config: rc, facts: f, trending, insights: null });
  const rows = checkNumbers({ facts: f, data, insights: null, tiers: null, competitors: null, headline: "", today: "2026-09-26" });
  const r = rows.find((x) => x.check === "Daily ad spend matches the campaign total");
  expect(r?.status).toBe("warn");
  expect(r?.detail).toContain("$18000.00");
});
