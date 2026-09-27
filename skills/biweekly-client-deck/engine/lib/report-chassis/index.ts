/* GENERATED FILE — DO NOT EDIT.
 * Source of truth: lib/report-chassis/index.ts (repo root).
 * Edit there, then run: bun run sync-house-skin
 * `bun run check-presentation` fails if this copy drifts.
 */
/**
 * report-chassis — the house SHAPE, applied automatically.
 *
 * `lib/house-skin/` answers "what colour and what type". This module answers
 * "what shape": one stylesheet of component rules that every client-facing
 * renderer emits verbatim, so two reports from two different skills are the same
 * document with different numbers in it.
 *
 * Why it exists: colour was enforced (houseRootCss + check-presentation) and
 * shape was not, so each renderer hand-rolled its own borders, shadows and
 * headings. The repo ended up with three mutually incompatible h2 treatments and
 * two renderers shipping Skin B colours on Skin A shape — all of it green under
 * `bun run check`. Anatomy has to be one implementation, not four conventions.
 *
 *   Engines:   emit `${chassisCss(skin)}` as the whole <style> head. Nothing else.
 *   Templates: paste the generated reference/report-chassis.css verbatim.
 *
 * Adding a component? Add it here, not in a renderer. A rule that lives in one
 * skill is a rule the other skills will re-invent slightly differently.
 *
 * reference/design-system.md is the prose companion. scripts/check-presentation.ts
 * fails the build when a renderer's emitted CSS drifts from this module.
 */
import {
  houseFontFace,
  houseRootCss,
  houseFontCss,
  type HouseSkin,
} from "../house-skin/index.ts";
import { componentCss } from "./components.ts";

export * from "./components.ts";
export * from "./sections.ts";

/**
 * The complete <style> body for a client-facing report: embedded faces, the
 * client-resolved token block, the font bindings, then the component anatomy.
 *
 * Order matters. @font-face must precede any rule that uses the family, and the
 * token block must precede every `var(--…)` reference in the components.
 */
export function chassisCss(skin: HouseSkin): string {
  return [
    houseFontFace(),
    houseRootCss(skin),
    houseFontCss(skin),
    componentCss(skin.name),
  ].join("\n");
}

/**
 * The skin-independent half, for the generated paste source that template-backed
 * renderers copy. Templates carry their own pasted :root and @font-face blocks,
 * so they need the components without them.
 */
export function chassisComponentCss(skin: "A" | "B" | "C" | "D" = "B"): string {
  return componentCss(skin);
}
