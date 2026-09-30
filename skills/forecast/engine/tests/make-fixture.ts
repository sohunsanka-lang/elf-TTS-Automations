#!/usr/bin/env bun
/**
 * Generates tests/fixtures/example-brand.pull.json: a visibly fake ForecastPull (Example Brand, zero
 * shop id, seeded PRNG) with the same shape a live `pull` writes. Never hand-edit the fixture;
 * change this script and regenerate:  bun tests/make-fixture.ts
 */
import { monthWindows, type ForecastPull, type VideoRow } from "../lib/forecast/pull.ts";

let seed = 42;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const windows = monthWindows("2026-09-27", 13);
// Flat-ish spring, a seeding restart in August, a ramp in September.
const aff = [1400, 1000, 21000, 19000, 10000, 7000, 9000, 9000, 6800, 6300, 6000, 17000, 52000];
const tot = aff.map((a, i) => a * (i < 2 ? 1.8 : i < 11 ? 3.2 : 1.6));
const posters = [60, 50, 300, 250, 60, 40, 40, 40, 35, 35, 30, 400, 800];

const videos: VideoRow[] = [];
let id = 0;
windows.forEach((w, i) => {
  const [y, m] = w.key.split("-");
  for (let p = 0; p < posters[i]!; p++) {
    // 20% of last month's handles post again; the rest are new handles
    const handle = rnd() < 0.2 && i > 0 ? `creator_${i - 1}_${Math.floor(rnd() * posters[i - 1]!)}` : `creator_${i}_${p}`;
    videos.push({ id: String(++id), handle, postTime: `${m}/${String(1 + Math.floor(rnd() * 27)).padStart(2, "0")}/${y}`, gmv: Math.round(rnd() * 200) });
  }
});

const pull: ForecastPull = {
  shopId: "000000000000000000000000",
  windowEnd: "2026-09-27",
  pulledAt: "2026-09-28T00:00:00.000Z",
  months: windows.map((w, i) => ({
    ...w,
    stats: {
      total_gmv: Math.round(tot[i]!),
      affiliate_gmv: aff[i]!,
      total_units_sold: Math.round(tot[i]! / 26),
      commission: Math.round(aff[i]! * 0.19),
      videos_posted: posters[i]! * 2,
      samples_shipped: i >= 11 ? 1300 : 5,
      ad_spend: i >= 6 ? 9000 : 0,
    },
  })),
  videos,
  gmvMax: windows.slice(-7).map((w, i) => ({ key: w.key, spend: 6000 + i * 2000, revenue: (6000 + i * 2000) * (i === 6 ? 4.8 : 2.3), orders: 400 + i * 100, campaigns: [{ name: "EXAMPLE_ALL_PRODUCTS", spend: 6000 + i * 2000, revenue: (6000 + i * 2000) * (i === 6 ? 4.8 : 2.3), orders: 400 + i * 100, roasTarget: 5 }] })),
};
await Bun.write(import.meta.dir + "/fixtures/example-brand.pull.json", JSON.stringify(pull, null, 1) + "\n");
console.log(`fixture: ${pull.months.length} months, ${videos.length} videos`);
