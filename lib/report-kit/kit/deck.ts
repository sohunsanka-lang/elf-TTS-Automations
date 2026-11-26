/**
 * deck: the contract between a skill and the slide layer.
 *
 * Mirrors `Page`: a deck declares the SHAPE of its data and a `slides`
 * function that returns slide specs built only from ./deck/slides.ts. A skill
 * produces the data as JSON and runs `bun kit deck <name> data.json`. It never
 * writes HTML. Unknown keys are refused by the same `assertShape`.
 */
import { resolveSkin, type SkinName } from "./house-skin/index.ts";
import { assertShape, type RenderOpts, type Shape } from "./page.ts";
import { deckDocument, slideFrame, type DeckTheme } from "./deck/chassis.ts";
export type { DeckTheme };
import type { DocumentBrand } from "./report-chassis/index.ts";

export interface SlideSpec {
  eyebrow: string;
  title: string;
  sub?: string;
  body: string;
  /** "cover" renders the dark title slide with no header; "divider" a section break with no header. */
  cls?: "cover" | "divider";
  /** Where the slide's numbers come from and when they were pulled; printed in the footer. */
  source?: string;
}

export interface Deck<T = unknown> {
  name: string;
  description: string;
  skin: SkinName;
  shape: Shape;
  /** Labelled example values, never a real client. */
  example: T;
  /** Optional worst case: every list at its cap, so the render gate proves the slides still fit. */
  stress?: T;
  /** Footer label, e.g. "Weekly executive report". */
  label(data: T): string;
  slides(data: T): SlideSpec[];
}

/** Validate, build every slide (caps throw here), frame, wrap. Returns html and the slide count. */
export function renderDeck<T>(deck: Deck<T>, data: T, opts: RenderOpts & { theme?: DeckTheme } = {}): { html: string; slides: number } {
  assertShape(data, deck.shape);
  const skin = resolveSkin(opts.brand ?? null, opts.skin ?? deck.skin);
  const name = opts.brandName ?? ((data as { brand?: unknown }).brand as string | undefined) ?? "Client";
  const brand: DocumentBrand = { name, logoSrc: opts.logo?.dataUri, logoHeight: opts.logo?.height, faces: opts.faces };
  const specs = deck.slides(data);
  const label = deck.label(data);
  const frames = specs.map((s, i) =>
    slideFrame({ eyebrow: s.eyebrow, title: s.title, sub: s.sub, body: s.body, cls: s.cls, bare: s.cls === "cover" || s.cls === "divider", n: i + 1, total: specs.length, brand, label, source: s.source }),
  );
  return { html: deckDocument({ title: `${name} ${deck.label(data)}`, slides: frames, skin, brand, theme: opts.theme, accent: rawAccent(opts.brand) ?? skin.clay, surface: rawHex(opts.brand, "surface") }), slides: specs.length };
}

/** The brand accent as the client gave it, before the house contrast guard darkens it for white type. */
function rawAccent(brand: unknown): string | undefined {
  return rawHex(brand, "accent");
}

/** A hex token from the brand kit, as given. `surface` is the brand's light partner colour (pill and brandbook themes). */
function rawHex(brand: unknown, key: "accent" | "surface"): string | undefined {
  const a = (brand as Record<string, unknown> | null | undefined)?.[key];
  return typeof a === "string" && /^#[0-9a-fA-F]{6}$/.test(a) ? a.toUpperCase() : undefined;
}
