/**
 * Gap engine tests: windows, derive, rules (copy canon), the template token
 * contract, the REST client's guards, and the frozen-fixture replay.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { BrandRow } from "../lib/cruva-intel.ts";
import type { IntelPulls } from "../lib/competitors.ts";
import type { StatRow } from "../lib/cruva-gap.ts";
import { CruvaHttpError, fetchSampleFunnel, fetchShopProducts, fetchShopStats, postJson, type ClientConfig } from "../lib/cruva-gap.ts";
import { SchemaDriftError, UnrecognizedEnvelopeError } from "../lib/api-guard.ts";
import { deriveGap, median, RAW_SCHEMA, type Calibration, type RawGapPulls } from "../lib/gap-derive.ts";
import { leverAxis, serializeTokens, TEMPLATE_PATH, templateTokens, tokensFromRaw } from "../lib/gap-tokens.ts";
import { gapWindows } from "../lib/windows.ts";

const TEMPLATE = readFileSync(TEMPLATE_PATH, "utf8");
const FIXTURES = join(import.meta.dir, "..", "..", "tests", "fixtures");
const CAL: Calibration = JSON.parse(readFileSync(join(import.meta.dir, "..", "config.example.json"), "utf8"));

// --------------------------------------------------------------------------- //
// Synthetic raw builders
// --------------------------------------------------------------------------- //

const stat = (key: string, v: number): StatRow => ({ key, title: key, total_count: v, percent_change: null });
const stats = (gmv: number, videos: number, creators: number): StatRow[] => [
  stat("affiliate_gmv", gmv), stat("videos_posted", videos), stat("distinct_creators", creators), stat("video_views", videos * 1000),
];
const brand = (id: string, name: string, gmv: number, creators: number | null, videos: number): BrandRow => ({
  brand_id: id, brand_name: name, top_category: "Hair Care", gmv, creator_count: creators, video_count: videos, views: videos * 500, shop_name: name,
});

export function makeRaw(opts: { listed: boolean; capacity?: number | null; targetConv?: number }): RawGapPulls {
  const W = gapWindows(new Date(), "2026-09-19", 30, 6);
  const tconv = opts.targetConv ?? 50;
  const target = brand("t1", "Test & Co", 400 * tconv, 300, 400);
  const page = [
    brand("p1", "Peer <One>", 90_000, 900, 600),
    brand("p2", "Peer Two", 60_000, 700, 500),
    brand("p3", "Peer Three", 30_000, 500, 300),
    brand("p4", "Peer Four", 25_000, 400, 250),
    brand("p5", "Peer Five", 15_000, 300, 200),
    brand("p6", "Peer Six", 12_000, 200, 150),
    brand("p7", "Peer Seven", 9_000, 100, 90),
    ...(opts.listed ? [target] : []),
  ];
  const intel: IntelPulls = {
    region: "us",
    target: { current: opts.listed ? target : null, prior: null, resolvedBy: opts.listed ? "search" : "category-page" },
    category: "Hair Care",
    cohort: { current: page, prior: page.map((b) => ({ ...b, gmv: b.gmv * 0.9 })) },
    videos: { leader: null, peer: null },
    configCompetitors: [],
    hint: null,
    error: null,
  };
  const weekly = [20_000, 24_000, 30_000, 27_000, 22_000, 18_000];
  return {
    schema: RAW_SCHEMA,
    brand: "Test & Co",
    preparedAt: "2026-09-20",
    windows: W,
    settings: {
      target_brand_name: "Test & Co", category: "Hair Care", region: "us", window_days: 30, trajectory_weeks: 6,
      sample_capacity_per_month: opts.capacity ?? null, data_caveats: ["Synthetic test data."], calibration: CAL,
    },
    stats: {
      current: stats(20_000, 400, 150),
      prior: stats(18_000, 300, 120),
      weeks: weekly.map((g, i) => stats(g, 60 + i * 5, 40)),
    },
    products: [
      { product_id: "1", product_name: "Mask", price: 30, units_sold: 1000, status: 1 },
      { product_id: "2", product_name: "Serum", price: 20, units_sold: 200, status: 1 },
      { product_id: "3", product_name: "Old Kit", price: 10, units_sold: 50, status: 0 },
    ],
    funnel: {
      funnel: [
        { stage: "requested", count: 1000, pct_of_entry: 100, conversion_from_previous_pct: null },
        { stage: "delivered", count: 800, pct_of_entry: 80, conversion_from_previous_pct: 80 },
        { stage: "posted", count: 80, pct_of_entry: 8, conversion_from_previous_pct: 10 },
      ],
      biggest_bottleneck: "posted",
      total_count: 1000,
    },
    intel,
    degraded: [],
  };
}

const SCENARIOS: [string, RawGapPulls][] = [
  ["unlisted target (self row), no capacity", makeRaw({ listed: false })],
  ["listed target, weak conversion", makeRaw({ listed: true, targetConv: 20 })],
  ["listed target, strong conversion, capacity set", makeRaw({ listed: true, targetConv: 400, capacity: 500 })],
];

// --------------------------------------------------------------------------- //

describe("windows", () => {
  test("30-day current + prior + six Sun-Sat weeks ending the pinned Saturday", () => {
    const W = gapWindows(new Date(), "2026-09-19", 30, 6);
    expect(W.current).toEqual({ from: "2026-08-21", to: "2026-09-19" });
    expect(W.prior).toEqual({ from: "2026-07-22", to: "2026-08-20" });
    expect(W.weeks.length).toBe(6);
    expect(W.weeks[0]).toEqual({ from: "2026-08-09", to: "2026-08-15" });
    expect(W.weeks[5]).toEqual({ from: "2026-09-13", to: "2026-09-19" });
  });
  test("a mid-week end is an error", () => {
    expect(() => gapWindows(new Date(), "2026-09-17")).toThrow(/not a Saturday/);
  });
  test("default end is the last complete Saturday", () => {
    expect(gapWindows(new Date(Date.UTC(2026, 8, 24))).end).toBe("2026-09-19");
    expect(gapWindows(new Date(Date.UTC(2026, 8, 19))).end).toBe("2026-09-12");
  });
});

describe("derive", () => {
  test("an unlisted target is built from shop stats and carries the basis caveat", () => {
    const d = deriveGap(makeRaw({ listed: false }));
    expect(d.selfRow).toBe(true);
    expect(d.target.brand_id).toBe("self");
    expect(d.target.gmv).toBe(20_000);
    expect(d.target.creator_count).toBe(150);
    expect(d.caveats.some((c) => c.includes("not listed in marketplace search"))).toBe(true);
  });
  test("a listed target uses its marketplace row and is excluded from its own cohort", () => {
    const d = deriveGap(makeRaw({ listed: true }));
    expect(d.selfRow).toBe(false);
    expect(d.peers.some((p) => p.brand_id === "t1")).toBe(false);
    expect(d.peers.length).toBe(CAL.cohort_size);
  });
  test("levers and medians", () => {
    const d = deriveGap(makeRaw({ listed: true, targetConv: 20 }));
    const conv = d.pacing.levers.find((l) => l.key === "conversion")!;
    expect(conv.value).toBeCloseTo(20, 6);
    expect(d.median.conversion).toBeCloseTo(median(d.peers.map((p) => p.gmv / p.video_count))!, 6);
    expect(conv.status).toBe("far behind");
  });
  test("catalog shares are price x units and sort by sales", () => {
    const d = deriveGap(makeRaw({ listed: true }));
    expect(d.catalog!.rows[0]!.name).toBe("Mask");
    expect(d.catalog!.top1Share).toBeCloseTo(30_000 / 34_500, 6);
    expect(d.catalog!.inactive).toBe(1);
  });
  test("activation is posted / delivered", () => {
    const d = deriveGap(makeRaw({ listed: true }));
    expect(d.funnel!.postRate).toBeCloseTo(0.1, 6);
  });
  test("trajectory finds its own peak", () => {
    const d = deriveGap(makeRaw({ listed: true }));
    expect(d.trajectory.peakIdx).toBe(2);
    expect(d.trajectory.lastVsPeakPct).toBeCloseTo(-40, 6);
  });
  test("an empty category page is a hard error", () => {
    const raw = makeRaw({ listed: false });
    raw.intel.cohort.current = [];
    expect(() => deriveGap(raw)).toThrow(/came back empty/);
  });
});

describe("rules + tokens", () => {
  const want = templateTokens(TEMPLATE);
  for (const [name, raw] of SCENARIOS) {
    describe(name, () => {
      const { tokens } = tokensFromRaw(raw, TEMPLATE);
      const values = Object.entries(tokens);

      test("every template token is present, and nothing extra", () => {
        const got = new Set(Object.keys(tokens).filter((k) => k !== "_comment"));
        expect([...want].filter((k) => !got.has(k))).toEqual([]);
        expect([...got].filter((k) => !want.has(k))).toEqual([]);
      });
      test("no em-dash anywhere", () => {
        for (const [k, v] of values) expect(`${k}: ${v}`).not.toContain("\u2014");
      });
      test("no vendor name", () => {
        for (const [k, v] of values) expect(`${k}: ${v}`).not.toMatch(/cruva/i);
      });
      test('no "X, not Y" construction', () => {
        for (const [k, v] of values) expect(`${k}: ${v}`).not.toMatch(/,\s+not\s+\w/i);
      });
      test("no broken values", () => {
        for (const [k, v] of values) expect(`${k}: ${v}`).not.toMatch(/undefined|NaN|\[FILL|\{\{/);
      });
      test("step titles and section headlines lead with a digit", () => {
        for (const k of ["STEP1_TITLE", "STEP2_TITLE", "STEP3_TITLE", "STEP4_TITLE", "TRAJ_HEADLINE", "CATALOG_HEADLINE"]) {
          expect(tokens[k]).toMatch(/^\d/);
        }
      });
      test("API strings are escaped", () => {
        for (const [, v] of values) expect(v).not.toContain("Peer <One>");
        expect(tokens.BRAND).toBe("Test &amp; Co");
      });
      test("status classes are g|a|r", () => {
        for (const k of ["REC_CLASS", "RET_CLASS", "CONV_CLASS", "SALES_CLASS", "STEP1_CLASS", "STEP2_CLASS", "STEP3_CLASS", "STEP4_CLASS"]) {
          expect(["g", "a", "r"]).toContain(tokens[k]!);
        }
      });
    });
  }

  test("recruitment math: hidden state without a capacity, sized rows with one", () => {
    const off = tokensFromRaw(makeRaw({ listed: false }), TEMPLATE).tokens;
    expect(off.RECRUITMENT_MATH_ATTR).toBe(" hidden");
    expect(off.RECRUITMENT_MATH_ROWS).toContain("Not sized");
    const on = tokensFromRaw(makeRaw({ listed: true, targetConv: 400, capacity: 500 }), TEMPLATE).tokens;
    expect(on.RECRUITMENT_MATH_ATTR).toBe("");
    expect(on.SAMPLES_PER_MONTH).toBe("500");
    expect((on.RECRUITMENT_MATH_ROWS!.match(/<tr/g) ?? []).length).toBe(3);
    expect(on.RECRUITMENT_MATH_ROWS).toContain('<tr class="you"><td>500 (expected)</td><td class="num">10%</td><td class="num">50</td>');
  });

  test("a weak comparable lever is the thesis and the hero", () => {
    const t = tokensFromRaw(makeRaw({ listed: true, targetConv: 20 }), TEMPLATE).tokens;
    expect(t.THESIS).toContain("<b>Conversion</b> is the gap");
    expect(t.HERO_LABEL).toBe("Sales per video");
  });

  test("self-row thesis never headlines recruitment or retention", () => {
    const t = tokensFromRaw(makeRaw({ listed: false }), TEMPLATE).tokens;
    expect(t.THESIS).not.toMatch(/<b>(Recruitment|Retention)<\/b>/);
    expect(t.REC_STRAT_CHIP).toBe("SEE CAVEAT");
  });

  test("lever axis clears the largest bar and caps", () => {
    const a = leverAxis([50, 120, 80, 95], 540);
    expect(a.axisMax).toBe(140);
    expect(a.refline).toBe((100 / 140).toFixed(4));
    const b = leverAxis([50, 243, 80, 28_000], 540);
    expect(b.axisMax).toBe(540);
    expect(b.barw(28_000)).toBe("85.0");
  });
});

describe("REST client guards", () => {
  const fake = (responses: { status: number; body: unknown }[]): ClientConfig & { calls: number } => {
    const state = { calls: 0 };
    const fetcher = (async () => {
      const r = responses[Math.min(state.calls, responses.length - 1)]!;
      state.calls++;
      return new Response(typeof r.body === "string" ? r.body : JSON.stringify(r.body), { status: r.status });
    }) as unknown as typeof fetch;
    return Object.assign(state, { apiKey: "k", shopId: "s", fetcher, backoffMs: 1 });
  };

  test("retries a 429 burst then succeeds", async () => {
    const cfg = fake([{ status: 429, body: "slow down" }, { status: 200, body: { ok: 1 } }]);
    expect(await postJson(cfg, "/x", {})).toEqual({ ok: 1 });
    expect(cfg.calls).toBe(2);
  });
  test("a non-429 error throws CruvaHttpError", async () => {
    await expect(postJson(fake([{ status: 500, body: "boom" }]), "/x", {})).rejects.toBeInstanceOf(CruvaHttpError);
  });
  test("/shop/stats with an unrecognised envelope is drift", async () => {
    await expect(fetchShopStats(fake([{ status: 200, body: { rows: [] } }]), { from: "a", to: "b" }, ["affiliate_gmv"])).rejects.toBeInstanceOf(UnrecognizedEnvelopeError);
  });
  test("/shop/stats row missing total_count is drift", async () => {
    await expect(fetchShopStats(fake([{ status: 200, body: { data: { stats: [{ key: "affiliate_gmv" }] } } }]), { from: "a", to: "b" }, ["affiliate_gmv"])).rejects.toBeInstanceOf(SchemaDriftError);
  });
  test("/shop/products: unknown envelope and empty catalogue both throw", async () => {
    await expect(fetchShopProducts(fake([{ status: 200, body: { weird: [] } }]))).rejects.toBeInstanceOf(UnrecognizedEnvelopeError);
    await expect(fetchShopProducts(fake([{ status: 200, body: { data: [] } }]))).rejects.toBeInstanceOf(SchemaDriftError);
  });
  test("/shop/products normalises rows", async () => {
    const rows = await fetchShopProducts(fake([{ status: 200, body: { data: [{ product_id: "9", product_name: "A", price: 5, units_sold: 3, status: 0 }] } }]));
    expect(rows).toEqual([{ product_id: "9", product_name: "A", price: 5, units_sold: 3, status: 0 }]);
  });
  test("/affiliate/samples/funnel: 404 is null, a missing funnel array is drift", async () => {
    expect(await fetchSampleFunnel(fake([{ status: 404, body: "nope" }]), { from: "a", to: "b" })).toBeNull();
    await expect(fetchSampleFunnel(fake([{ status: 200, body: { data: { stages: [] } } }]), { from: "a", to: "b" })).rejects.toBeInstanceOf(UnrecognizedEnvelopeError);
  });
});

describe("frozen fixture", () => {
  const rawPath = join(FIXTURES, "alpine-usa.raw.json");
  const tokPath = join(FIXTURES, "alpine-usa.gap-data.json");
  test("regenerating from the raw capture equals the committed token JSON", () => {
    const raw = JSON.parse(readFileSync(rawPath, "utf8")) as RawGapPulls;
    const { tokens } = tokensFromRaw(raw, TEMPLATE);
    expect(serializeTokens(tokens)).toBe(readFileSync(tokPath, "utf8"));
  });
});
