/**
 * peers — turn marketplace brand exports into the committed peer capture. Pure.
 *
 * The capture is what makes the competitor comps reproducible: the agent saves one
 * `search_marketplace_brands {category, sort: "gmv", as_csv: true, limit: 2000}` export per window
 * (MCP-only; a script cannot call the tool), `capture-peers.ts` runs `buildCapture` over them, and
 * the result commits beside the client's forecast config. Only brands within `band`x of this shop's
 * GMV in at least one window are kept, which keeps the file small.
 */
import type { PeerCaptureFile, PeerWindow } from "./model.ts";

/** RFC-4180-ish parser: quoted fields, doubled quotes, commas/newlines inside quotes, BOM. */
export function parseCsv(text: string): Record<string, string>[] {
  const src = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((c) => c.length)) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.length)) rows.push(row);
  const [header, ...body] = rows;
  if (!header) return [];
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), r[i] ?? ""])));
}

export interface ExportRow {
  id: string;
  name: string;
  gmv: number;
  videos: number | null;
}

const REQUIRED = ["brand_id", "brand_name", "gmv", "video_count"];
const num = (v: string | undefined) => (v == null || v.trim() === "" || !Number.isFinite(Number(v)) ? null : Number(v));

/** One export's rows. A missing column is drift: stop rather than read zeros. */
export function readExport(text: string, context: string): ExportRow[] {
  const rows = parseCsv(text);
  const first = rows[0];
  if (first) {
    const missing = REQUIRED.filter((c) => !(c in first));
    if (missing.length) throw new Error(`marketplace export drift in ${context}: missing column(s) ${missing.join(", ")}; saw ${Object.keys(first).join(", ")}. Re-export before building the capture.`);
  }
  return rows.map((r) => ({ id: r.brand_id!, name: r.brand_name || r.brand_id!, gmv: num(r.gmv) ?? 0, videos: num(r.video_count) }));
}

export interface CaptureInput {
  window: PeerWindow;
  rows: ExportRow[];
}

/** Builds the capture. Throws when this shop is absent from any window (wrong id or category filter). */
export function buildCapture(inputs: CaptureInput[], opts: { selfBrandId: string; category: string; band: number; minVideos: number; capturedAt: string }): PeerCaptureFile & { floors: Record<string, number> } {
  const windows = inputs.map((x) => x.window).sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  const byWindow = new Map(inputs.map((x) => [x.window.key, x.rows]));
  const selfGmv: Record<string, number> = {};
  const floors: Record<string, number> = {};
  const brands = new Map<string, { id: string; name: string; gmv: Record<string, number>; videos: Record<string, number> }>();
  for (const w of windows) {
    const rows = byWindow.get(w.key) ?? [];
    floors[w.key] = rows.length ? Math.round(Math.min(...rows.map((r) => r.gmv)) * 100) / 100 : 0;
    for (const r of rows) {
      const b = brands.get(r.id) ?? { id: r.id, name: r.name, gmv: {}, videos: {} };
      b.gmv[w.key] = r.gmv;
      if (r.videos != null) b.videos[w.key] = r.videos;
      brands.set(r.id, b);
      if (r.id === opts.selfBrandId) selfGmv[w.key] = r.gmv;
    }
  }
  const missing = windows.filter((w) => !selfGmv[w.key]);
  if (missing.length) throw new Error(`this shop (${opts.selfBrandId}) is absent from ${missing.map((w) => w.key).join(", ")}. Check the brand id and the category filter, or raise the export limit.`);
  const inBand = (b: { gmv: Record<string, number> }) => windows.some((w) => b.gmv[w.key] != null && b.gmv[w.key]! >= selfGmv[w.key]! / opts.band && b.gmv[w.key]! <= selfGmv[w.key]! * opts.band);
  const kept = [...brands.values()].filter((b) => b.id === opts.selfBrandId || inBand(b));
  return {
    capturedAt: opts.capturedAt,
    category: opts.category,
    selfBrandId: opts.selfBrandId,
    band: opts.band,
    minVideos: opts.minVideos,
    windows,
    floors,
    brands: kept.map((b) => ({
      id: b.id,
      name: b.name,
      gmv: windows.map((w) => (b.gmv[w.key] != null ? Math.round(b.gmv[w.key]!) : null)),
      videos: windows.map((w) => b.videos[w.key] ?? null),
    })),
  };
}

/** One brand per line keeps the committed file small and its diffs readable. */
export function serializeCapture(c: PeerCaptureFile & Record<string, unknown>): string {
  const { brands, ...head } = c;
  const headJson = JSON.stringify(head, null, 1).replace(/\n}$/, "");
  return `${headJson},\n "brands": [\n${brands.map((b) => "  " + JSON.stringify(b)).join(",\n")}\n ]\n}\n`;
}
