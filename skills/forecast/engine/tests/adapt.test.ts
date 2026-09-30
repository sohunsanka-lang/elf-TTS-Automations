import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { adaptToKit, type ClientForecastConfig } from "../lib/forecast/adapt-kit.ts";
import type { ForecastPull } from "../lib/forecast/pull.ts";

const cfg = JSON.parse(readFileSync(join(import.meta.dir, "../configs/forecast.example.json"), "utf8")) as ClientForecastConfig;
const pull = JSON.parse(readFileSync(join(import.meta.dir, "fixtures/example-brand.pull.json"), "utf8")) as ForecastPull;
const GOLDEN = join(import.meta.dir, "golden/example-brand.forecast-data.json");

describe("adaptToKit on the example fixture", () => {
  const d = adaptToKit(cfg, pull);

  test("baseline is the partial month scaled to a full month, then the base case rises", () => {
    expect(d.months[0]).toMatchObject({ label: "Sep (run-rate)", actual: true, gross: Math.round(52000 * 1.6 * 30 / 27) });
    expect(d.months.slice(1).map((m) => m.label)).toEqual(["Oct", "Nov", "Dec"]);
    expect(d.months[1]!.next).toBe(true);
    for (let i = 1; i < d.months.length; i++) expect(d.months[i]!.gross).toBeGreaterThan(d.months[i - 1]!.gross);
  });

  test("scenarios carry their rates and diverge from the first month", () => {
    expect(d.scenarios.map((s) => s.growth)).toEqual([-0.1, 0.1, 0.25]);
    const [a, b, c] = d.scenarios;
    expect(a!.perMonth[0]!).toBeLessThan(b!.perMonth[0]!);
    expect(b!.perMonth[0]!).toBeLessThan(c!.perMonth[0]!);
    expect(b!.perMonth).toEqual(d.months.slice(1).map((m) => m.gross));
  });

  test("implied cohort rows restate the base case and are labelled as such", () => {
    const implied = d.cohort.filter((r) => r.m.endsWith("(implied)"));
    expect(implied.length).toBe(3);
    expect(implied.every((r) => r.ret === null && r.neu === null)).toBe(true);
    expect(implied[2]!.active).toBeGreaterThan(implied[0]!.active);
  });

  test("placeholders are labelled; GMV Max spend is held at the baseline pace", () => {
    expect(d.assumptionNotes.find((n) => n.label === "Product cost")!.source).toStartWith("Placeholder:");
    expect(new Set(d.paidLayer!.spend).size).toBe(1);
  });

  test("golden: the page data is byte-stable (regenerate with UPDATE_GOLDEN=1)", () => {
    const body = JSON.stringify(d, null, 2) + "\n";
    if (process.env.UPDATE_GOLDEN || !existsSync(GOLDEN)) writeFileSync(GOLDEN, body);
    expect(body).toBe(readFileSync(GOLDEN, "utf8"));
  });
});

// The sensitivity grid is computed by the page, the cards from the engine's lines. They must agree.
const kitRoot = [process.env.REPORT_KIT_DIR, join(import.meta.dir, "../../../../lib/report-kit")].find((p) => p && existsSync(join(p, "kit", "page.ts")));
describe.skipIf(!kitRoot)("kit render", () => {
  test("the base scenario card equals the grid cell marked B", async () => {
    const { renderPage } = await import(join(kitRoot!, "kit", "page.ts"));
    const { pageByName } = await import(join(kitRoot!, "pages", "index.ts"));
    const html: string = renderPage(pageByName("forecast"), adaptToKit(cfg, pull));
    const cell = html.match(/<td class="num strong[^"]*">\(?([^<(]+?)\)? <span class="muted">B<\/span>/)?.[1];
    expect(cell).toBeTruthy();
    const card = html.match(/<div class="lbl">B · Base case<\/div><div class="num"[^>]*>([^<]+)</)?.[1];
    expect(cell).toBe(card);
  });
});
