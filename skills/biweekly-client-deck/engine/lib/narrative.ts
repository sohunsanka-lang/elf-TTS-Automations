/**
 * narrative — the account manager's optional override.
 *
 * A `narrative.json` placed next to the output file (or passed via --narrative)
 * replaces the rule-generated text in the slots a human would normally write.
 * Every field is optional; anything absent keeps the generated version. This is
 * how a deck gets a real sentence in it before send without editing HTML.
 *
 *   {
 *     "summary_title": "…",              // page 2 action title
 *     "situation": "…", "complication": "…", "resolution": "…",
 *     "ask": "…", "ask_why": "…",
 *     "moves": [{ "title": "…", "trigger": "…", "action": "…", "owner": "…" }],
 *     "asks": ["…"],
 *     "not_working_note": "…"
 *   }
 */

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export interface Narrative {
  summary_title?: string;
  situation?: string;
  complication?: string;
  resolution?: string;
  ask?: string;
  ask_why?: string;
  moves?: { title: string; trigger?: string; action: string; owner?: string }[];
  asks?: string[];
  not_working_note?: string;
  /** Next-week strategies typed by the account manager (overrides Notion and the generator). */
  strategies?: { title: string; detail?: string }[];
  /** Override the generated highlight rows: ["sentence | value", …]. */
  highlights?: string[];
}

export async function loadNarrative(outHtmlPath: string, explicit?: string): Promise<{ narrative: Narrative; path: string | null }> {
  const path = explicit ?? join(dirname(outHtmlPath), "narrative.json");
  if (!existsSync(path)) return { narrative: {}, path: null };
  try {
    const n = JSON.parse(await readFile(path, "utf8")) as Narrative;
    return { narrative: n ?? {}, path };
  } catch (e) {
    throw new Error(`narrative.json at ${path} is not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
}
