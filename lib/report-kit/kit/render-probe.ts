/**
 * render-probe: open a rendered document in headless Chrome and measure it.
 *
 * Shared by scripts/check-render.ts (the build gate, on fixtures) and the
 * creative-brief engine (on every real run). A document passes only when the
 * page never scrolls sideways and, when it has a fixed `.canvas`, its content
 * fits inside that canvas. Without Chrome every call returns null and the
 * caller decides how loud to be about it.
 */
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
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

/** Chromium that `playwright install chromium` drops in the cache, or that the sandbox preinstalls under PLAYWRIGHT_BROWSERS_PATH (cloud sandboxes have no system Chrome). */
function playwrightChromes(): string[] {
  const roots = [process.env.PLAYWRIGHT_BROWSERS_PATH ?? "", join(homedir(), ".cache", "ms-playwright")].filter((r) => r && existsSync(r));
  const out: string[] = [];
  for (const root of roots) for (const d of readdirSync(root)) {
    if (d.startsWith("chromium_headless_shell")) for (const sub of ["chrome-headless-shell-linux64/chrome-headless-shell", "chrome-linux/headless_shell"]) out.push(join(root, d, sub));
    else if (d.startsWith("chromium-")) out.push(join(root, d, "chrome-linux", "chrome"), join(root, d, "chrome-linux64", "chrome"));
  }
  return out;
}

export function findChrome(): string | null {
  for (const c of [...CANDIDATES, ...playwrightChromes()]) if (existsSync(c)) return c;
  return null;
}

/** Runs after load and writes the measurements into the title, which --dump-dom returns. */
const PROBE = `<script>(function(){function m(){var d=document.documentElement;var wraps=[].slice.call(document.querySelectorAll('.table-wrap'));var c=document.querySelector('.canvas .sheet')||document.querySelector('.canvas');var zones=c?[].slice.call(c.querySelectorAll('[data-zone]')).map(function(z){var r=z.getBoundingClientRect(),cr=c.getBoundingClientRect();return{name:z.getAttribute('data-zone'),bottom:Math.round(r.bottom-cr.top),height:Math.round(r.height)}}):[];var sl=[].slice.call(document.querySelectorAll('.slide')).map(function(x){var r=x.getBoundingClientRect();var over=[].slice.call(x.querySelectorAll('[data-slot]')).filter(function(z){return z.getAttribute('data-slot')!=='title'&&(z.scrollHeight>z.clientHeight+1||z.getBoundingClientRect().bottom>r.bottom-40)}).map(function(z){return z.getAttribute('data-slot')});var clip=[].slice.call(x.querySelectorAll('.sl-cols, .sl-cols > div, .table-wrap')).filter(function(z){return z.scrollHeight>z.clientHeight+1}).map(function(z){return (z.className||'column')+' +'+(z.scrollHeight-z.clientHeight)+'px'});return{n:x.getAttribute('data-slide'),clip:clip,sh:x.scrollHeight,ch:x.clientHeight,sw:x.scrollWidth,cw:x.clientWidth,over:over}});var out={slides:sl,page:{sw:d.scrollWidth,cw:d.clientWidth},canvas:c?{sh:c.scrollHeight,ch:c.clientHeight,zones:zones}:null,tables:wraps.map(function(w){var rows=[].slice.call(w.querySelectorAll('tbody tr'));return{fit:w.getAttribute('data-fit')==='1',sw:w.scrollWidth,cw:w.clientWidth,maxRow:rows.reduce(function(a,r){return Math.max(a,r.offsetHeight)},0)}})};document.title=JSON.stringify(out)}if(document.readyState==='complete')m();else window.addEventListener('load',m)})();</script>`;

export interface Metrics {
  /** Fixed-size deck slides, when the document has any. */
  slides?: Array<{ n: string; clip?: string[]; sh: number; ch: number; sw: number; cw: number; over: string[] }>;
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

/** What is wrong with each fixed-size slide: clipped, sideways overflow, or text running into the footer. Empty when all fit. */
export function slideFitErrors(m: Metrics, name: string): string[] {
  const errors: string[] = [];
  for (const sl of m.slides ?? []) {
    if (sl.sh > sl.ch + 1) errors.push(`${name} slide ${sl.n}: content overflows the slide (${sl.sh} > ${sl.ch})`);
    if (sl.sw > sl.cw + 1) errors.push(`${name} slide ${sl.n}: content overflows sideways (${sl.sw} > ${sl.cw})`);
    // a column or table taller than its box: the slide still fits, but rows are cut off or paint over the next block
    if (sl.clip?.length) errors.push(`${name} slide ${sl.n}: ${sl.clip.join(", ")} is taller than its box (rows clipped or overlapping)`);
    if (sl.over.length) errors.push(`${name} slide ${sl.n}: ${sl.over.join(", ")} runs into the footer`);
  }
  // a must-fit table that scrolls inside its wrapper hides columns: the slide box still fits, and a PDF cannot scroll
  (m.tables ?? []).forEach((t, i) => {
    if (t.fit && t.sw > t.cw + 1) errors.push(`${name}: must-fit table #${i + 1} has columns outside its box (${t.sw} > ${t.cw})`);
  });
  return errors;
}

/**
 * Throw when any slide of a rendered deck clips its content. A page count cannot see this: a slide is a
 * fixed box with overflow hidden, so too much text still prints one page per slide. Returns false (and
 * checks nothing) when there is no Chrome to measure with; the caller decides how loud to be.
 */
export function assertDeckFits(html: string, name: string, expectSlides: number, chrome = findChrome()): boolean {
  const m = measure(html, 1280, chrome);
  if (!m?.slides) return false;
  const errors = slideFitErrors(m, name);
  if (m.slides.length !== expectSlides) errors.push(`${name}: ${m.slides.length} slides rendered, expected ${expectSlides}`);
  if (errors.length) throw new Error(`${name} does not fit:\n${errors.join("\n")}`);
  return true;
}
