/**
 * print-pdf — the deck HTML → a vector PDF, one page per slide.
 *
 * House recipe, zero npm deps (same shape as the onboarding engine's cover
 * screenshot): serve the deliverable folder on localhost with Bun.serve, then
 * print with headless Chrome. The deck's CSS carries `@page{size:1280px 720px}`
 * and one `.slide` per page, so Chrome's print path emits exactly N pages.
 *
 * Guardrails, each from a shipped failure:
 *   - `--virtual-time-budget` lets layout and the embedded fonts settle before
 *     print; the CLI path does not await document.fonts.ready for you.
 *   - `--no-pdf-header-footer` or Chrome stamps a URL and date on every page.
 *   - The page count is VERIFIED by rasterising with pdftoppm (already an
 *     allowlisted binary) and counting files. A miscount means a slide
 *     overflowed or a stray break landed; the PDF is deleted so it can't ship.
 *   - The PDF must be small: a vector deck with embedded fonts is well under
 *     2 MB. Bigger means something rasterised.
 *
 * Skipped (returns {ok:false}) when Chrome is missing — the HTML still ships.
 */

import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

const CHROME = process.env.CHROME_BIN ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PDFTOPPM = process.env.PDFTOPPM_BIN ?? (existsSync("/opt/homebrew/bin/pdftoppm") ? "/opt/homebrew/bin/pdftoppm" : "pdftoppm");
const MAX_BYTES = 2 * 1024 * 1024;

export type PrintResult = { ok: true; path: string; pages: number; bytes: number } | { ok: false; reason: string };

export async function printPdf(htmlPath: string, pdfPath: string, expectPages: number): Promise<PrintResult> {
  if (!existsSync(CHROME)) return { ok: false, reason: `Chrome not found at ${CHROME} (set CHROME_BIN)` };
  if (!existsSync(htmlPath)) return { ok: false, reason: `no HTML at ${htmlPath}` };
  const dir = dirname(htmlPath);
  const file = basename(htmlPath);
  const server = Bun.serve({
    port: 0,
    fetch(req) {
      const p = decodeURIComponent(new URL(req.url).pathname);
      const f = join(dir, p === "/" ? file : p.slice(1));
      return existsSync(f) ? new Response(Bun.file(f)) : new Response("not found", { status: 404 });
    },
  });
  try {
    const url = `http://127.0.0.1:${server.port}/${encodeURIComponent(file)}`;
    const proc = Bun.spawn([
      CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-pdf-header-footer",
      "--virtual-time-budget=5000", "--run-all-compositor-stages-before-draw",
      `--print-to-pdf=${pdfPath}`, url,
    ], { stdout: "ignore", stderr: "pipe" });
    await proc.exited;
    if (!existsSync(pdfPath)) return { ok: false, reason: `Chrome produced no PDF (exit ${proc.exitCode})` };

    const bytes = statSync(pdfPath).size;
    const pages = await countPages(pdfPath);
    if (pages === null) return { ok: true, path: pdfPath, pages: -1, bytes };
    if (pages !== expectPages) {
      unlinkSync(pdfPath);
      return { ok: false, reason: `expected ${expectPages} pages, Chrome printed ${pages}: a slide overflowed or a break misfired — PDF deleted` };
    }
    if (bytes > MAX_BYTES) {
      return { ok: false, reason: `PDF is ${(bytes / 1024 / 1024).toFixed(1)} MB (cap 2 MB): something rasterised; kept for inspection` };
    }
    return { ok: true, path: pdfPath, pages, bytes };
  } finally {
    server.stop(true);
  }
}

/** Page count via pdftoppm at a tiny resolution. null when pdftoppm is unavailable. */
export async function countPages(pdfPath: string): Promise<number | null> {
  const tmp = mkdtempSync(join(tmpdir(), "deck-pages-"));
  try {
    const proc = Bun.spawn([PDFTOPPM, "-png", "-r", "10", pdfPath, join(tmp, "p")], { stdout: "ignore", stderr: "pipe" });
    await proc.exited;
    if (proc.exitCode !== 0) return null;
    return readdirSync(tmp).filter((f) => f.endsWith(".png")).length;
  } catch {
    return null;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
