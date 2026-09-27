/**
 * fill: strict {{SLOT}} substitution for the hand-written templates.
 *
 * The guardrail is the strictness. A template's slots are its contract: every
 * slot must be supplied, nothing outside the slot list is accepted, and a slot
 * is text unless the template marks it `{{{HTML_SLOT}}}` (triple braces), in
 * which case the value is trusted markup, normally output from a component in
 * ./report-chassis/charts.ts. Text slots are escaped; a model cannot smuggle a
 * <style> tag or an inline colour through one.
 */
import { esc } from "./house-skin/index.ts";

const SLOT = /\{\{\{?\s*([A-Z0-9_]+)\s*\}?\}\}/g;

export interface SlotInfo {
  name: string;
  html: boolean;
}

/** Every slot a template declares, in order of first appearance. */
export function slotsOf(template: string): SlotInfo[] {
  const seen = new Map<string, SlotInfo>();
  for (const m of template.matchAll(SLOT)) {
    const name = m[1]!;
    const html = m[0].startsWith("{{{");
    if (!seen.has(name)) seen.set(name, { name, html });
  }
  return [...seen.values()];
}

export class FillError extends Error {}

/**
 * Fill a template. Throws on a missing slot, an unknown key, or a text slot
 * that received markup (a value containing '<' where the template said text).
 */
export function fill(template: string, values: Record<string, string | number>): string {
  const slots = slotsOf(template);
  const names = new Set(slots.map((s) => s.name));
  const missing = slots.filter((s) => !(s.name in values)).map((s) => s.name);
  const unknown = Object.keys(values).filter((k) => !names.has(k));
  const problems: string[] = [];
  if (missing.length) problems.push(`missing slot value(s): ${missing.join(", ")}`);
  if (unknown.length) problems.push(`unknown key(s) not in the template: ${unknown.join(", ")}`);
  for (const s of slots) {
    const v = values[s.name];
    if (!s.html && typeof v === "string" && /<[a-z!/]/i.test(v)) problems.push(`${s.name} is a text slot but received markup; use a component or mark the slot {{{${s.name}}}}`);
  }
  if (problems.length) throw new FillError(problems.join("\n"));
  return template.replace(SLOT, (whole, name: string) => {
    const v = values[name]!;
    return whole.startsWith("{{{") ? String(v) : esc(v);
  });
}
