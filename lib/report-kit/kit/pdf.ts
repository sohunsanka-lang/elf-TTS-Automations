/**
 * pdf: print a rendered deck to PDF with headless Chrome, then PROVE it.
 *
 * Chrome's `--print-to-pdf` honours `@page` (the slide size) and the print
 * rules in deck/chassis.ts. A deck that should have N slides must produce a
 * PDF with exactly N pages; a wrong count deletes the file and throws, so a
 * clipped or doubled slide never reaches a client.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findChrome } from "./render-probe.ts";

export function pdfPageCount(path: string): number {
  const info = Bun.spawnSync(["pdfinfo", path], { stdout: "pipe", stderr: "pipe" });
  if (info.exitCode === 0) {
    const m = /^Pages:\s+(\d+)/m.exec(info.stdout.toString());
    if (m) return Number(m[1]);
  }
  // Chrome's PDFs keep page objects readable: count `/Type /Page` that is not `/Pages`.
  return (readFileSync(path).toString("latin1").match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;
}

export function printPdf(html: string, out: string, opts: { expectPages: number; maxMB?: number; chrome?: string | null }): { pages: number; kb: number } {
  const chrome = opts.chrome ?? findChrome();
  if (!chrome) throw new Error("printPdf: no Chrome found (set CHROME_BIN, or run `bunx playwright install chromium`)");
  const dir = mkdtempSync(join(tmpdir(), "deck-pdf-"));
  const src = join(dir, "deck.html");
  writeFileSync(src, html);
  if (existsSync(out)) rmSync(out);
  const r = Bun.spawnSync(
    [chrome, "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars", "--no-pdf-header-footer", "--virtual-time-budget=6000", `--print-to-pdf=${out}`, `file://${src}`],
    { stdout: "pipe", stderr: "pipe" },
  );
  if (!existsSync(out)) throw new Error(`printPdf: Chrome wrote no PDF (exit ${r.exitCode}): ${r.stderr.toString().slice(0, 300)}`);
  const pages = pdfPageCount(out);
  const kb = Math.round(statSync(out).size / 1024);
  if (pages !== opts.expectPages) {
    rmSync(out);
    throw new Error(`printPdf: expected ${opts.expectPages} pages, got ${pages}; PDF deleted`);
  }
  if (kb > (opts.maxMB ?? 8) * 1024) {
    rmSync(out);
    throw new Error(`printPdf: ${kb} KB exceeds the ${opts.maxMB ?? 8} MB limit; PDF deleted`);
  }
  return { pages, kb };
}
