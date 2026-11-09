import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configPathFromArgs, parseReportConfig } from "../config.ts";
import { render } from "../weekly-exec-report.ts";
import { logoFromConfig } from "../deck.ts";
import { facts, rc } from "./fixture.ts";

describe("client config", () => {
  test("a complete config validates", () => {
    expect(parseReportConfig(rc).brand).toBe("Example Brand");
  });

  test("a missing required field stops the run and names the field", () => {
    for (const k of ["brand", "cruva_shop_id", "tiktok_brand_id", "trending_query", "brand_color", "slack_channel"]) {
      const bad: Record<string, unknown> = { ...rc };
      delete bad[k];
      expect(() => parseReportConfig(bad)).toThrow(new RegExp(`"${k}"`));
    }
  });

  test("storage is optional (the PDF is attached, not hosted); a half-filled block is refused", () => {
    const { storage: _s, ...noStorage } = rc as unknown as Record<string, unknown>;
    expect(parseReportConfig(noStorage).storage).toBeUndefined();
    expect(() => parseReportConfig({ ...rc, storage: { bucket: "x" } })).toThrow(/storage\./);
  });

  test("an unfilled [FILL] placeholder counts as missing", () => {
    expect(() => parseReportConfig({ ...rc, slack_channel: "[FILL: channel id]" })).toThrow(/placeholder/);
  });

  test("a bad colour is refused", () => {
    expect(() => parseReportConfig({ ...rc, brand_color: "navy" })).toThrow(/#RRGGBB/);
  });

  test("deck_theme is optional and only accepts the two themes", () => {
    expect(parseReportConfig(rc).deck_theme).toBeUndefined();
    expect(parseReportConfig({ ...rc, deck_theme: "brandbook" }).deck_theme).toBe("brandbook");
    expect(() => parseReportConfig({ ...rc, deck_theme: "neon" })).toThrow(/deck_theme/);
  });

  test("--client points at the client's config; no flag is an error", () => {
    expect(configPathFromArgs(["--client", "acme"])).toBe("clients/acme/configs/weekly-exec-report.json");
    expect(configPathFromArgs(["--config", "x.json"])).toBe("x.json");
    expect(() => configPathFromArgs([])).toThrow(/--config/);
  });

  test("the thread title and recipient line come from the config, not a baked-in client", () => {
    const m = render(facts(), null, null, rc);
    expect(m[0]).toContain("*EB TikTok Shop weekly report");
    expect(m[0]).toContain("For Pat Example, Director of TikTok Shop");
    const none = render(facts(), null, null, { ...rc, recipient: undefined });
    expect(none[0]).not.toContain("For ");
  });

  test("a missing logo file is an error, no logo is fine", () => {
    expect(logoFromConfig({ ...rc, logo: undefined })).toBeUndefined();
    expect(() => logoFromConfig({ ...rc, logo: "nope/missing.png" })).toThrow(/not found/);
    const dir = mkdtempSync(join(tmpdir(), "wer-logo-"));
    writeFileSync(join(dir, "l.png"), "x");
    expect(logoFromConfig({ ...rc, logo: "l.png" }, dir)).toStartWith("data:image/png;base64,");
    writeFileSync(join(dir, "l.gif"), "x");
    expect(() => logoFromConfig({ ...rc, logo: "l.gif" }, dir)).toThrow(/png, jpg or svg/);
  });
});
