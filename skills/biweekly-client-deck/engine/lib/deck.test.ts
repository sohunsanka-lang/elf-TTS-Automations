import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import example from "../config.example.json";
import { derive, type RawPulls } from "./derive.ts";
import { renderDeck } from "./render.ts";
import { levers, pacing, selectCohort, type IntelPulls } from "./competitors.ts";
import type { BrandRow } from "./cruva-intel.ts";
import { parseStrategies } from "./notion-strategies.ts";
import { copyLint, titleLint } from "./rules.ts";
import { biweeklyWindows, inRange, nextCadenceSaturday, onCadence, parsePostTime } from "./windows.ts";

// --------------------------------------------------------------------------- //
// Windows
// --------------------------------------------------------------------------- //

describe("biweeklyWindows", () => {
  test("the window is the last two COMPLETE Sun-Sat weeks", () => {
    // Wednesday 2026-09-09: the last complete Saturday is 2026-09-05.
    const W = biweeklyWindows(new Date("2026-09-09T12:00:00Z"));
    expect(W.lastSat).toBe("2026-09-05");
    expect(W.current).toEqual({ from: "2026-08-23", to: "2026-09-05" });
    expect(W.prior).toEqual({ from: "2026-08-09", to: "2026-08-22" });
  });

  test("the prior window abuts the current one with no gap or overlap", () => {
    const W = biweeklyWindows(new Date("2026-09-09T12:00:00Z"));
    const dayAfterPrior = new Date(`${W.prior.to}T00:00:00Z`);
    dayAfterPrior.setUTCDate(dayAfterPrior.getUTCDate() + 1);
    expect(dayAfterPrior.toISOString().slice(0, 10)).toBe(W.current.from);
  });

  test("four weekly buckets span both windows in order", () => {
    const W = biweeklyWindows(new Date("2026-09-09T12:00:00Z"));
    expect(W.weeks).toHaveLength(4);
    expect(W.weeks[0]!.from).toBe(W.prior.from);
    expect(W.weeks[3]!.to).toBe(W.current.to);
  });

  test("--window-end pins the window, which is what makes the golden reproducible", () => {
    const a = biweeklyWindows(new Date("2026-09-09T12:00:00Z"), "2026-09-05");
    const b = biweeklyWindows(new Date("2027-04-01T12:00:00Z"), "2026-09-05");
    expect(a).toEqual(b);
  });

  test("on a Saturday the window ends the PREVIOUS Saturday, never today", () => {
    const W = biweeklyWindows(new Date("2026-09-05T12:00:00Z"));
    expect(W.lastSat).not.toBe("2026-09-05");
    expect(W.lastSat).toBe("2026-08-29");
  });
});

describe("cadence", () => {
  test("the anchor Saturday and every 14th day after it are on cadence", () => {
    expect(onCadence("2026-09-05", "2026-09-05")).toBe(true);
    expect(onCadence("2026-09-19", "2026-09-05")).toBe(true);
    expect(onCadence("2026-09-12", "2026-09-05")).toBe(false);
  });

  test("an off-week names the next Saturday that is on cadence", () => {
    expect(nextCadenceSaturday("2026-09-12", "2026-09-05")).toBe("2026-09-19");
  });
});

describe("parsePostTime", () => {
  test("reads Cruva's MM/DD/YYYY and plain ISO alike", () => {
    expect(parsePostTime("08/25/2026")).toBe("2026-08-25");
    expect(parsePostTime("2026-08-25T10:00:00Z")).toBe("2026-08-25");
  });

  test("junk is null rather than a wrong date", () => {
    expect(parsePostTime("")).toBeNull();
    expect(parsePostTime(null)).toBeNull();
    expect(parsePostTime("not a date")).toBeNull();
  });

  test("inRange is inclusive at both ends", () => {
    const r = { from: "2026-08-23", to: "2026-09-05" };
    expect(inRange("2026-08-23", r)).toBe(true);
    expect(inRange("2026-09-05", r)).toBe(true);
    expect(inRange("2026-08-22", r)).toBe(false);
    expect(inRange("2026-09-06", r)).toBe(false);
  });
});

// --------------------------------------------------------------------------- //
// The peer cohort
// --------------------------------------------------------------------------- //

const brand = (id: string, name: string, gmv: number, creators = 100, videos = 10): BrandRow => ({
  brand_id: id, brand_name: name, shop_name: name, top_category: "Haircare & Styling",
  gmv, creator_count: creators, video_count: videos, views: gmv * 100,
});

/** A category page with the target sitting mid-pack, plus three runaway leaders. */
function intel(targetGmv = 2_000): IntelPulls {
  const target = brand("T", "Target", targetGmv);
  const rows = [
    brand("L1", "Leader One", 1_000_000), brand("L2", "Leader Two", 600_000), brand("L3", "Leader Three", 200_000),
    brand("A", "Above 4x", targetGmv * 4), brand("B", "Above 2x", targetGmv * 2),
    brand("C", "Above 1.2x", targetGmv * 1.2), brand("D", "Below 1.2x", targetGmv / 1.2),
    brand("E", "Below 2x", targetGmv / 2), brand("F", "Below 4x", targetGmv / 4),
    brand("G", "Below 50x", targetGmv / 50),
    target,
  ];
  return {
    region: "us",
    target: { current: target, prior: null, resolvedBy: "config" },
    category: "Haircare & Styling",
    cohort: { current: rows, prior: rows },
    videos: { leader: null, peer: null },
    configCompetitors: [], hint: null, error: null,
  };
}

describe("selectCohort", () => {
  test("the target sits INSIDE the peer band, not last by construction", () => {
    const sel = selectCohort(intel(), 6, 3, 10);
    const t = intel().target.current!;
    expect(sel.peers.some((p) => p.gmv > t.gmv)).toBe(true);
    expect(sel.peers.some((p) => p.gmv < t.gmv)).toBe(true);
  });

  test("the target's rank among peers is not the worst", () => {
    const sel = selectCohort(intel(), 6, 3, 10);
    const t = intel().target.current!;
    const ranked = [...sel.peers, t].sort((a, b) => b.gmv - a.gmv);
    const rank = ranked.findIndex((r) => r.brand_id === "T") + 1;
    expect(rank).toBeGreaterThan(1);
    expect(rank).toBeLessThan(ranked.length);
  });

  test("category leaders are shown separately and never enter the peer median", () => {
    const sel = selectCohort(intel(), 6, 3, 10);
    expect(sel.leaders.map((l) => l.brand_id)).toEqual(["L1", "L2", "L3"]);
    for (const id of ["L1", "L2", "L3"]) expect(sel.peers.some((p) => p.brand_id === id)).toBe(false);
  });

  test("the target is never its own peer", () => {
    const sel = selectCohort(intel(), 6, 3, 10);
    expect(sel.peers.some((p) => p.brand_id === "T")).toBe(false);
  });

  test("peers are the NEAREST by ratio, so a 50x-smaller brand loses to a 1.2x one", () => {
    const sel = selectCohort(intel(), 2, 3, 10);
    expect(sel.peers.map((p) => p.brand_id).sort()).toEqual(["C", "D"]);
  });

  test("config competitors win over the automatic cohort", () => {
    const i = intel();
    i.configCompetitors = ["A", "B"];
    const sel = selectCohort(i, 6, 3, 10);
    expect(sel.mode).toBe("config");
    expect(sel.peers.map((p) => p.brand_id).sort()).toEqual(["A", "B"]);
  });

  test("too few brands inside the scale ratio is flagged, never silently filled", () => {
    const i = intel();
    i.cohort.current = [i.target.current!, brand("Z", "Far", 5)];
    const sel = selectCohort(i, 6, 3, 10);
    expect(sel.supplemented).toBe(true);
    expect(sel.caveat).toBeTruthy();
  });
});

describe("levers and pacing", () => {
  test("retention and conversion divide by the right denominators", () => {
    const l = levers(brand("X", "X", 1_000, 50, 200));
    expect(l.recruitment).toBe(50);
    expect(l.retention).toBeCloseTo(4, 6);   // 200 videos ÷ 50 creators
    expect(l.conversion).toBeCloseTo(5, 6);  // $1,000 ÷ 200 videos
    expect(l.sales).toBe(1_000);
  });

  test("a zero denominator is null, never Infinity or zero", () => {
    const l = levers(brand("X", "X", 1_000, 0, 0));
    expect(l.retention).toBeNull();
    expect(l.conversion).toBeNull();
  });

  test("status reads against the peer median at the configured thresholds", () => {
    const peers = [brand("P1", "P1", 1_000), brand("P2", "P2", 2_000), brand("P3", "P3", 3_000)];
    const p = pacing(brand("T", "T", 2_000), peers, null, [], { ahead: 100, farBehind: 50 });
    const sales = p.levers.find((l) => l.key === "sales")!;
    expect(sales.median).toBe(2_000);
    expect(sales.pctOfMedian).toBeCloseTo(100, 6);
    expect(sales.status).toBe("ahead");
  });

  test("far behind is below half the median", () => {
    const peers = [brand("P1", "P1", 4_000), brand("P2", "P2", 4_000), brand("P3", "P3", 4_000)];
    const p = pacing(brand("T", "T", 1_000), peers, null, [], { ahead: 100, farBehind: 50 });
    expect(p.levers.find((l) => l.key === "sales")!.status).toBe("far behind");
  });

  test("rank counts the target among the peers, so it is one of n+1", () => {
    const peers = [brand("P1", "P1", 3_000), brand("P2", "P2", 1_000)];
    const p = pacing(brand("T", "T", 2_000), peers, null, [], { ahead: 100, farBehind: 50 });
    const sales = p.levers.find((l) => l.key === "sales")!;
    expect(sales.of).toBe(3);
    expect(sales.rank).toBe(2);
  });
});

// --------------------------------------------------------------------------- //
// Account-manager strategies
// --------------------------------------------------------------------------- //

describe("parseStrategies", () => {
  test('splits "Title — detail" one per line', () => {
    const s = parseStrategies("Push samples — target the 20 creators who replied\nRaise commission — 15% on the hero SKU");
    expect(s).toHaveLength(2);
    expect(s[0]).toEqual({ title: "Push samples", detail: "target the 20 creators who replied" });
  });

  test("a hyphen or a colon separates too", () => {
    expect(parseStrategies("Push samples - target repliers")[0]!.detail).toBe("target repliers");
    expect(parseStrategies("Push samples: target repliers")[0]!.detail).toBe("target repliers");
  });

  test("bullets and numbering are stripped", () => {
    expect(parseStrategies("- Push samples — now")[0]!.title).toBe("Push samples");
    expect(parseStrategies("1. Push samples — now")[0]!.title).toBe("Push samples");
  });

  test("a line with no separator is still a strategy, with no detail", () => {
    expect(parseStrategies("Just do the thing")[0]).toEqual({ title: "Just do the thing", detail: "" });
  });

  test("blank input and blank lines yield nothing", () => {
    expect(parseStrategies("")).toEqual([]);
    expect(parseStrategies("\n\n  \n")).toEqual([]);
  });

  test("caps at four so the page cannot overflow", () => {
    expect(parseStrategies("a — 1\nb — 2\nc — 3\nd — 4\ne — 5\nf — 6")).toHaveLength(4);
  });
});

// --------------------------------------------------------------------------- //
// Copy rules
// --------------------------------------------------------------------------- //

describe("copyLint", () => {
  test("catches an em-dash", () => {
    expect(copyLint("sales rose — a lot")).toContain("em-dash");
  });

  test('catches the "X, not Y" construction', () => {
    expect(copyLint("This is conversion, not volume")).toContain("X, not Y");
  });

  test("clean copy passes", () => {
    expect(copyLint("Affiliate GMV rose 116% to $4,687 on better conversion")).toEqual([]);
  });
});

describe("titleLint", () => {
  const ok = {
    overview: "Affiliate GMV rose 116% to $4,687 on better conversion",
    trend: "Week four carried the two-week total up 116%",
    highlights: "6 things to know from the last two weeks",
    videos: "@alicefindsit led with $31.40 on 179 views",
    improve: "Three moves to lift GMV over the next two weeks",
    competitors: "Bare Anatomy sells $1,340,884; the nearest 6 peers median $2,058",
    pace: "Behind the peer median on 2 of 4 levers",
    strategies: "Four strategies the account team is running next week",
  };

  test("titles inside the cap pass", () => {
    expect(titleLint(ok)).toEqual([]);
  });

  test("a long title is named, so it cannot wrap into the exhibit", () => {
    const bad = { ...ok, pace: "This title runs on and on and on well past any reasonable limit for one line" };
    const out = titleLint(bad);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain("pace");
  });
});

// --------------------------------------------------------------------------- //
// Page 7 — the account manager's moves win over the rule-generated ones
// --------------------------------------------------------------------------- //

describe("improve page narrative moves", () => {
  const raw = JSON.parse(readFileSync(new URL("../../tests/fixtures/alpine-usa.json", import.meta.url), "utf8")) as RawPulls;
  const base = { owner: "The account team", logoDataUri: null, logoInk: "dark" as const, pulled: "2026-09-09" };
  const cal = (example as { calibration?: unknown }).calibration ?? example;

  test("without a narrative the rules write page 7", () => {
    const html = renderDeck({ d: derive(raw, cal as never), narrative: {}, ...base });
    expect(html).toContain("Moves derive from the rules");
    expect(html).toContain("number that triggered it");
  });

  test("narrative moves replace the rule-generated ones, trigger optional, owner defaulted", () => {
    const narrative = { moves: [
      { title: "Recruit by vertical", action: "Three lanes live.", trigger: "reply rate 0.4%" },
      { title: "Stage the contest", action: "Configured, invite-only." },
    ] };
    const html = renderDeck({ d: derive(raw, cal as never), narrative, ...base });
    expect(html).toContain("Recruit by vertical");
    expect(html).toContain("Trigger · reply rate 0.4% · owner The account team");
    expect(html).toContain("Stage the contest");
    expect(html).not.toContain("Trigger ·  ·");
    expect(html).toContain("Moves written by the account team");
    expect(html).not.toContain('<div class="mt">Build the second tier</div>');
  });
});
