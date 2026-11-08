import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { render, type Facts } from "../weekly-exec-report.ts";
import { comparePatterns, type PatternInput } from "../lib/cruva/patterns.ts";
import { facts, trending, rc } from "./fixture.ts";
import { buildTrending } from "../trending.ts";

const COMPUTE = resolve(import.meta.dir, "../../routine/compute.py");
const hasPython = Bun.spawnSync(["python3", "--version"]).exitCode === 0 && existsSync(COMPUTE);


describe("cloud routine stays in step with the engine", () => {
  test.skipIf(!hasPython)("compute.py renders the same 8 messages as the TS engine, byte for byte", () => {
    const dir = mkdtempSync(join(tmpdir(), "wer-parity-"));
    const f = facts();
    const cfgPath = join(dir, "weekly-exec-report.json");
    writeFileSync(cfgPath, JSON.stringify(rc));
    for (const withAgentText of [false, true]) {
      const ins = withAgentText ? { hookClusters: "Hooks.", takeaways: "Takeaways.", workingAds: "Ads work.", workingAffiliates: "Affiliates work." } : null;
      writeFileSync(join(dir, "end.txt"), "2026-09-24\n");
      writeFileSync(join(dir, "facts.json"), JSON.stringify(f));
      writeFileSync(join(dir, "trending.json"), JSON.stringify(trending));
      if (ins) writeFileSync(join(dir, "insights.json"), JSON.stringify(ins));
      const r = Bun.spawnSync(["python3", COMPUTE, dir, "--config", cfgPath, "--render-only"]);
      expect(r.exitCode).toBe(0);
      const py = JSON.parse(readFileSync(join(dir, "messages.json"), "utf8"));
      expect(py).toEqual(render(f, trending as any, ins, rc));
    }
  });

  test.skipIf(!hasPython)("compute.py's compare_patterns matches comparePatterns on the same rows", () => {
    const an = (o: Record<string, unknown>) => ({ hooks: [], sellingPoints: [], tone: null, lighting: null, integration: null, faceVisible: null, productIn3s: null, productScreenSec: null, onScreenText: false, ...o });
    const tones = ["casual", "energetic", "calm"], ints = ["demo", "review", "mention", "unboxing"], lights = ["high", "medium", "low"];
    const rows: PatternInput[] = Array.from({ length: 23 }, (_, i) => ({
      handle: `h${i}`, url: `https://t/${i}`, metric: ((i * 37) % 11) + (i % 3) * 0.5,
      ...(i % 5 === 4 ? {} : { an: an({
        tone: tones[i % 3], integration: ints[(i * 7) % 4], lighting: i % 4 ? lights[i % 3] : null,
        faceVisible: i % 6 === 0 ? null : i % 2 === 0, productIn3s: i % 3 !== 1, productScreenSec: i % 7 === 0 ? null : (i * 3) % 29,
        onScreenText: i % 2 === 1,
        hooks: [{ hook: `Hook ${i % 6}`, score: (i % 4) + 6 }, { hook: `hook ${i % 6}`, score: 5 }],
        sellingPoints: [{ point: `Point ${i % 5}`, score: (i % 3) + 7.5 }],
      }) as any }),
    }));
    const dir = mkdtempSync(join(tmpdir(), "wer-patterns-"));
    writeFileSync(join(dir, "rows.json"), JSON.stringify(rows));
    const code = `import sys,json; sys.path.insert(0, ${JSON.stringify(resolve(COMPUTE, ".."))}); import compute; print(json.dumps(compute.compare_patterns(json.load(open(${JSON.stringify(join(dir, "rows.json"))})))))`;
    const r = Bun.spawnSync(["python3", "-c", code]);
    expect(r.exitCode).toBe(0);
    expect(JSON.parse(r.stdout.toString())).toEqual(JSON.parse(JSON.stringify(comparePatterns(rows))));
  });

  test.skipIf(!hasPython)("build_trending in compute.py and buildTrending in TypeScript write the same trending.json", () => {
    const csv = [
      "product_name,shop_name,brand_id,gmv,units_sold,video_count",
      '"Example Towels, 4 pack",Example Brand,brand-0001,3547.204,56,10',
      "Other Towels,OtherCo,brand-9,11326.9,601,30",
      "Odd Row,NoNumbers,brand-8,,,",
    ].join("\n");
    const cv = JSON.stringify([{ brand: "OtherCo", handle: "h", gmv: 1, views: 2, hook: null, url: "u" }]);
    const mk = () => {
      const d = mkdtempSync(join(tmpdir(), "wer-trend-"));
      writeFileSync(join(d, "trending-products.csv"), csv);
      writeFileSync(join(d, "competitor-videos.json"), cv);
      return d;
    };
    const py = mk(), ts = mk();
    writeFileSync(join(py, "end.txt"), "2026-09-24\n");
    writeFileSync(join(py, "facts.json"), JSON.stringify(facts()));
    writeFileSync(join(py, "weekly-exec-report.json"), JSON.stringify(rc));
    expect(Bun.spawnSync(["python3", COMPUTE, py, "--config", join(py, "weekly-exec-report.json"), "--render-only"]).exitCode).toBe(0);
    expect(buildTrending(ts, "2026-09-24", rc)).toBe(true);
    expect(JSON.parse(readFileSync(join(ts, "trending.json"), "utf8"))).toEqual(JSON.parse(readFileSync(join(py, "trending.json"), "utf8")));
    expect(buildTrending(ts, "2026-09-24", rc)).toBe(false); // never overwrites
  });
});
