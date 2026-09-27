/**
 * page: the contract between a skill and the kit.
 *
 * A page is a typed composer: it declares the SHAPE of its data and a render
 * function that only calls chassis components. A skill (or an agent running
 * one) produces the data as JSON and runs `bun kit render <page> data.json`.
 * It never writes HTML or CSS, which is what keeps every report on canon.
 *
 * `assertShape` is the runtime half of the type: unknown keys are rejected, so
 * a model cannot add "one more field" that the page silently ignores or, worse,
 * that a future edit starts rendering off-canon.
 */
import { resolveSkin, type BrandTokens, type HouseSkin, type SkinName } from "./house-skin/index.ts";
import type { DocumentBrand, ExtraFace } from "./report-chassis/index.ts";

/** A shape is a JSON-ish description: "string" | "number" | "boolean" | "string?" ... | [shape] | {key: shape}. */
export type Shape = string | Shape[] | { [key: string]: Shape };

export interface PageDoc {
  skin: HouseSkin;
  brand: DocumentBrand;
}

export interface Page<T = unknown> {
  /** The slug, also the CLI name. */
  name: string;
  /** What this page is, one line. */
  description: string;
  /** Default skin. B for reports, C for the phone brief. */
  skin: SkinName;
  /** The data contract. */
  shape: Shape;
  /** Example data that renders the gallery page. Labelled example values, never a real client. */
  example: T;
  render(data: T, doc: PageDoc): string;
}

export class ShapeError extends Error {}

function typeOf(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  return typeof v;
}

/** Validate `data` against `shape`. Throws with every problem listed. */
export function assertShape(data: unknown, shape: Shape, path = "$"): void {
  const problems: string[] = [];
  walk(data, shape, path, problems);
  if (problems.length) throw new ShapeError(problems.join("\n"));
}

function walk(v: unknown, shape: Shape, path: string, out: string[]): void {
  if (typeof shape === "string") {
    const optional = shape.endsWith("?");
    const base = optional ? shape.slice(0, -1) : shape;
    if (v === undefined || v === null) {
      if (!optional) out.push(`${path}: required ${base}, got ${typeOf(v)}`);
      return;
    }
    const alts = base.split("|");
    const ok = alts.some((a) => (a === "html" ? typeof v === "string" : typeOf(v) === a));
    if (!ok) out.push(`${path}: expected ${base}, got ${typeOf(v)}`);
    return;
  }
  if (Array.isArray(shape)) {
    if (v === undefined || v === null) {
      out.push(`${path}: required array`);
      return;
    }
    if (!Array.isArray(v)) {
      out.push(`${path}: expected array, got ${typeOf(v)}`);
      return;
    }
    v.forEach((item, i) => walk(item, shape[0]!, `${path}[${i}]`, out));
    return;
  }
  // object
  const optionalObj = "?" in shape;
  if (v === undefined || v === null) {
    if (!optionalObj) out.push(`${path}: required object`);
    return;
  }
  if (typeOf(v) !== "object") {
    out.push(`${path}: expected object, got ${typeOf(v)}`);
    return;
  }
  const obj = v as Record<string, unknown>;
  const keys = Object.keys(shape).filter((k) => k !== "?");
  for (const k of keys) walk(obj[k], shape[k]!, `${path}.${k}`, out);
  for (const k of Object.keys(obj)) if (!(k in shape)) out.push(`${path}.${k}: unknown key (not in this page's shape)`);
}

export interface RenderOpts {
  /** Overrides the page's default skin. */
  skin?: SkinName;
  /** Client brand tokens: accent, accent2, heading_font, body_font. Null = pure house. */
  brand?: BrandTokens | null;
  /** The client mark for the brand bar and footer. */
  logo?: { dataUri: string; height?: number };
  /** Open-licence brand faces to embed, so a brand heading_font/body_font survives offline. */
  faces?: ExtraFace[];
  /** Display name for the brand bar. Defaults to data.brand when present. */
  brandName?: string;
}

/** Validate, resolve the skin, render. The one entry point every caller uses. */
export function renderPage<T>(page: Page<T>, data: T, opts: RenderOpts = {}): string {
  assertShape(data, page.shape);
  const skin = resolveSkin(opts.brand ?? null, opts.skin ?? page.skin);
  const name = opts.brandName ?? ((data as { brand?: unknown }).brand as string | undefined) ?? "Client";
  const brand: DocumentBrand = { name, logoDataUri: opts.logo?.dataUri, logoHeight: opts.logo?.height, faces: opts.faces };
  return page.render(data, { skin, brand });
}

/** Render a shape as the field list an agent reads before producing data. */
export function describeShape(shape: Shape, indent = 0): string {
  const pad = "  ".repeat(indent);
  if (typeof shape === "string") return shape;
  if (Array.isArray(shape)) {
    const inner = describeShape(shape[0]!, indent + 1);
    return inner.includes("\n") ? `[\n${pad}  ${inner.trimStart()}\n${pad}]` : `[${inner}]`;
  }
  const lines = Object.keys(shape)
    .filter((k) => k !== "?")
    .map((k) => `${pad}  ${k}: ${describeShape(shape[k]!, indent + 1)}`);
  return `{${"?" in shape ? " (optional)" : ""}\n${lines.join("\n")}\n${pad}}`;
}
