/**
 * notion-strategies — the account manager's "top strategies for next week".
 *
 * Upstream read this from a Notion Brands database: the Brands database row whose
 * `Slug` equals the client slug, property `Next Week Strategies` (rich text),
 * one strategy per line as `Title — detail` (a hyphen or a colon also works).
 *
 * The integration key must belong to the workspace that holds the live Brands
 * database (see SKILL.md, "Notion setup"). Never throws: any failure returns
 * `{ items: [], error }` and the deck falls back to narrative.json, then to
 * rule-generated placeholders badged "account manager to fill".
 *
 * Vendored Notion plumbing (self-containment rule); read-only: one query.
 */

const NOTION = "https://api.notion.com/v1";
const VERSION = "2022-06-28";

export const STRATEGIES_PROPERTY = "Next Week Strategies";
export const DEFAULT_BRANDS_DB_ID = "f90e33f2017d8361878d01614498d20b";
export const MAX_STRATEGIES = 4;

export interface Strategy { title: string; detail: string }

export interface NotionCfg { apiKey: string; dbId: string; fetcher?: typeof fetch }

const plain = (prop: any): string => (prop?.title ?? prop?.rich_text ?? []).map((t: any) => t.plain_text).join("");

/** "Title — detail" per line. Accepts " - " and ": " too. Strips bullets/numbers. */
export function parseStrategies(text: string): Strategy[] {
  const out: Strategy[] = [];
  for (const raw of (text ?? "").split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, "").trim();
    if (!line) continue;
    const m = /^(.+?)\s*(?:—|–| - |:\s)\s*(.+)$/.exec(line);
    if (m) out.push({ title: m[1]!.trim(), detail: m[2]!.trim() });
    else out.push({ title: line, detail: "" });
    if (out.length >= MAX_STRATEGIES) break;
  }
  return out;
}

export async function readNotionStrategies(cfg: NotionCfg, slug: string): Promise<{ items: Strategy[]; error: string | null }> {
  const fetcher = cfg.fetcher ?? fetch;
  try {
    const res = await fetcher(`${NOTION}/databases/${cfg.dbId}/query`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.apiKey}`, "Notion-Version": VERSION, "Content-Type": "application/json" },
      body: JSON.stringify({ page_size: 5, filter: { property: "Slug", rich_text: { equals: slug } } }),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    if (!res.ok) return { items: [], error: `Notion HTTP ${res.status}: ${text.slice(0, 160)}` };
    const j = JSON.parse(text);
    const row = j.results?.[0];
    if (!row) return { items: [], error: `no Brands row with Slug "${slug}"` };
    const prop = row.properties?.[STRATEGIES_PROPERTY];
    if (!prop) return { items: [], error: `property "${STRATEGIES_PROPERTY}" is missing on the Brands database` };
    const items = parseStrategies(plain(prop));
    return { items, error: items.length ? null : `property "${STRATEGIES_PROPERTY}" is empty for ${slug}` };
  } catch (e) {
    return { items: [], error: e instanceof Error ? e.message.slice(0, 160) : String(e) };
  }
}
