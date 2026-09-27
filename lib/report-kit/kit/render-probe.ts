/**
 * render-probe: open a rendered document in headless Chrome and measure it.
 *
 * Shared by scripts/check-render.ts (the build gate, on fixtures) and the
 * creative-brief engine (on every real run). A document passes only when the
 * page never scrolls sideways and, when it has a fixed `.canvas`, its content
 * fits inside that canvas. Without Chrome every call returns null and the
 * caller decides how loud to be about it.
 */
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CANDIDATES = [
  process.env.CHROME_BIN ?? "",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);

export function findChrome(): string | null {
  for (const c of CANDIDATES) if (existsSync(c)) return c;
  return null;
}

/** Runs after load and writes the measurements into the title, which --dump-dom returns. */
const PROBE = `<script>(function(){function m(){var d=document.documentElement;var wraps=[].slice.call(document.querySelectorAll('.table-wrap'));var c=document.querySelector('.canvas .sheet')||document.querySelector('.canvas');var zones=c?[].slice.call(c.querySelectorAll('[data-zone]')).map(function(z){var r=z.getBoundingClientRect(),cr=c.getBoundingClientRect();return{name:z.getAttribute('data-zone'),bottom:Math.round(r.bottom-cr.top),height:Math.round(r.height)}}):[];var out={page:{sw:d.scrollWidth,cw:d.clientWidth},canvas:c?{sh:c.scrollHeight,ch:c.clientHeight,zones:zones}:null,tables:wraps.map(function(w){var rows=[].slice.call(w.querySelectorAll('tbody tr'));return{fit:w.getAttribute('data-fit')==='1',sw:w.scrollWidth,cw:w.clientWidth,maxRow:rows.reduce(function(a,r){return Math.max(a,r.offsetHeight)},0)}})};document.title=JSON.stringify(out)}if(document.readyState==='complete')m();else window.addEventListener('load',m)})();</script>`;

export interface Metrics {
  page: { sw: number; cw: number };
  canvas: { sh: number; ch: number; zones: Array<{ name: string; bottom: number; height: number }> } | null;
  tables: Array<{ fit: boolean; sw: number; cw: number; maxRow: number }>;
}

/** Measure an HTML string at one viewport width. Null without Chrome or on a failed load. */
export function measure(html: string, width: number, chrome = findChrome()): Metrics | null {
  if (!chrome) return null;
  const dir = mkdtempSync(join(tmpdir(), "render-probe-"));
  const path = join(dir, "probe.html");
  writeFileSync(path, html.replace("</body>", `${PROBE}</body>`));
  const r = Bun.spawnSync([chrome, "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars", `--window-size=${width},1920`, "--virtual-time-budget=4000", "--dump-dom", `file://${path}`], { stdout: "pipe", stderr: "pipe" });
  const m = /<title>([^<]*)<\/title>/.exec(r.stdout.toString());
  if (!m) return null;
  try {
    return JSON.parse(m[1]!.replaceAll("&quot;", '"').replaceAll("&amp;", "&")) as Metrics;
  } catch {
    return null;
  }
}

/** Write a PNG of an HTML file at an exact viewport. Returns false without Chrome. */
export function screenshot(htmlPath: string, pngPath: string, width: number, height: number, chrome = findChrome()): boolean {
  if (!chrome) return false;
  Bun.spawnSync([chrome, "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars", `--window-size=${width},${height}`, "--virtual-time-budget=4000", `--screenshot=${pngPath}`, `file://${htmlPath}`], { stdout: "pipe", stderr: "pipe" });
  return existsSync(pngPath);
}

/** How far a fixed canvas overflows, in px, and the zone that ends lowest. 0 when it fits. */
export function canvasOverflow(m: Metrics): { overflow: number; lowest: string | null } {
  if (!m.canvas) return { overflow: 0, lowest: null };
  const overflow = Math.max(0, m.canvas.sh - m.canvas.ch);
  const lowest = m.canvas.zones.slice().sort((a, b) => b.height - a.height)[0]?.name ?? null;
  return { overflow, lowest };
}
