/**
 * Guards for the library copy: no client is named in the engine, the database is reached only
 * through the two env var names the client config gives, and the default is the lowest-cost setup.
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadConfig } from "../angle-analyzer.ts";

const ENGINE = resolve(import.meta.dir, "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    if (n === "node_modules" || n === "tests") return [];
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}
const engineTs = files(ENGINE).filter((p) => p.endsWith(".ts"));

describe("isolation", () => {
  test("no client, shop id or Supabase project is hard-coded in the engine", () => {
    for (const p of engineTs) {
      const s = readFileSync(p, "utf8");
      expect({ p, hit: /clients\/(?!<|account-map)[a-z]|[0-9a-f]{24}|supabase\.co|SUPABASE_[A-Z_]+|naturium/i.test(s) }).toEqual({ p, hit: false });
    }
  });

  test("the Supabase env var names come from the config", () => {
    const src = readFileSync(join(ENGINE, "lib/db/supabase.ts"), "utf8");
    expect(src).toContain("names: { url_env: string; key_env: string }");
  });

  test("config.example.json: lowest-cost model only, low resolution, no confirm pass", () => {
    const c = JSON.parse(readFileSync(join(ENGINE, "config.example.json"), "utf8"));
    expect(c.models).toEqual({ primary: "gemini-3.5-flash-lite", mediaResolution: "MEDIA_RESOLUTION_LOW" });
    expect(c.confirmWhen).toBeUndefined();
    expect(Object.keys(c.spend.pricesPerMTok)).toEqual(["gemini-3.5-flash-lite"]);
  });

  test("loadConfig refuses an unfilled example and a confirm model with no price or rule", () => {
    expect(() => loadConfig(join(ENGINE, "config.example.json"))).toThrow(/cruva_shop_id|startDate/);
    const fixture = join(import.meta.dir, "fixtures/config.json");
    const c = loadConfig(fixture);
    const tmp = join(import.meta.dir, "fixtures/.tmp-config.json");
    try {
      Bun.write(tmp, JSON.stringify({ ...c, models: { ...c.models, confirm: "gemini-9" } }));
      expect(() => loadConfig(tmp)).toThrow(/no price for confirm model/);
      Bun.write(tmp, JSON.stringify({ ...c, models: { ...c.models, confirm: "gemini-3.5-flash" }, spend: { ...c.spend, pricesPerMTok: { ...c.spend.pricesPerMTok, "gemini-3.5-flash": { in: 1.5, out: 9 } } } }));
      expect(() => loadConfig(tmp)).toThrow(/confirmWhen/);
    } finally {
      try { require("node:fs").unlinkSync(tmp); } catch {}
    }
  });
});
