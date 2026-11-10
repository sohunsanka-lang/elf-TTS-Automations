#!/usr/bin/env bun
/**
 * /weekly-exec-report product photos: save a photo for every product on the deck's product board
 * that has none yet. Run by hand (or by the routine) after the engine has written facts.json:
 *
 *   bun skills/weekly-exec-report/engine/product-images.ts --config <config> --dir <data dir> [--refresh]
 *
 * Photos go to the folder named by config `product_images` as <product_id>.webp|jpg|png and are
 * committed with the client, so a weekly run only reads files. One page request and one image
 * request per missing product, one product at a time. --refresh re-fetches products that already
 * have a photo. Source and evidence: lib/media/product-images.ts, reference/tiktok/video-media-notes.md.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { configPathFromArgs, loadReportConfig } from "./config.ts";
import { fetchProductImage, productImageFile } from "./lib/media/product-images.ts";
import type { Facts } from "./weekly-exec-report.ts";

const ROOT = resolve(import.meta.dir, "../../..");

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const arg = (k: string) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : undefined);
  const rc = loadReportConfig(configPathFromArgs(argv), ROOT);
  const dirArg = arg("dir");
  if (!dirArg) throw new Error("pass --dir <data dir with facts.json>");
  if (!rc.product_images) throw new Error('config has no "product_images" folder: add one, e.g. "clients/<client>/brand/products"');
  const factsPath = resolve(dirArg, "facts.json");
  if (!existsSync(factsPath)) throw new Error(`no facts.json in ${dirArg}`);
  const facts = JSON.parse(readFileSync(factsPath, "utf8")) as Facts;
  const out = resolve(ROOT, rc.product_images);
  const ids = (facts.productBoard ?? []).map((x) => x.id);
  if (!ids.length) console.log("facts.json has no productBoard (written before 2026-11-10?). Nothing to fetch.");
  let failed = 0;
  for (const id of ids) {
    const have = productImageFile(out, id);
    if (have && !argv.includes("--refresh")) {
      console.log(`${id} have ${have.slice(ROOT.length + 1)}`);
      continue;
    }
    const r = await fetchProductImage(id, out);
    if (!r.ok) failed++;
    console.log(`${id} ${r.ok ? `saved ${r.file!.slice(ROOT.length + 1)}` : "FAILED"} (${r.note})`);
    await new Promise((res) => setTimeout(res, 1500));
  }
  if (failed) {
    console.log(`${failed} product(s) without a photo: the board says "Photo unavailable" for them.`);
    process.exitCode = 1;
  }
}
