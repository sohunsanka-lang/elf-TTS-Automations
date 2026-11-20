/**
 * The per-client config for /weekly-exec-report: everything that differs between clients lives here,
 * so the engines, the deck and the routine prompt carry no client name, id or colour of their own.
 *
 * File: clients/<client>/configs/weekly-exec-report.json (see config.example.json). routine/compute.py
 * reads the same file and applies the same required-field rule, so the two stay in step.
 */

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface ReportConfig {
  /** Client-facing name, as it appears on the cover and in the footer. */
  brand: string;
  /** Short form for the headline and the thread title (e.g. "CSC"). */
  brand_short: string;
  /** Cruva's internal shop id (NOT the TikTok shop code). */
  cruva_shop_id: string;
  /** The brand's id on the Cruva marketplace tools; marks the client's own rows in the trending pull. */
  tiktok_brand_id: string;
  /** Marketplace text search the trending section runs (e.g. "face towel"). */
  trending_query: string;
  /** What the competitor products must be, in words, for the agent's video pull (e.g. "disposable face towels"). */
  trending_kind: string;
  /** Optional "For <recipient>" line on the thread. */
  recipient?: string;
  /** Brand accent, #RRGGBB. */
  brand_color: string;
  /** Darker partner of the accent; defaults to the accent. */
  brand_color_deep?: string;
  /** Logo path relative to the repo root (png, jpg, svg). Optional. */
  logo?: string;
  slack_channel: string;
  /** Slack user id that gets failure notes, never the channel. */
  fallback_dm: string;
  timezone: string;
  /** Legacy (Supabase-hosted PDF link). Delivery now attaches the PDF through lib/slack.ts; optional. */
  storage?: { supabase_url_env: string; key_env: string; bucket: string };
  /** Deck look: "house" (default, the original), "brandbook" (giant caps, brand-colour cover, rounded cards) or "editorial" (serif sentence-case titles, stone ground, accent as fill only). */
  deck_theme?: "house" | "brandbook" | "editorial";
  /** True when the shop's GMV Max budgets are placeholder sentinels: pacing and cap are then n/a. */
  budget_sentinel: boolean;
  /** Read each shown video's public TikTok page for a cover, and drop private or removed videos. Default true. */
  video_media?: boolean;
  /** Rank cut-offs for the creator-levels slide. Default [10, 50]: top 10, ranks 11-50, the other earners, no sales. */
  creator_levels?: [number, number];
  /** Folder (repo-root relative) of product photos named <product_id>.webp|jpg|png, filled by product-images.ts. Absent = the product board shows no photos. */
  product_images?: string;
  /** Phrases (case-insensitive substrings) that need a claims review before they go in a brief. A hook or selling point containing one is tagged on the What is working slides. */
  claims_review?: string[];
  /** Body care peers for the category slides: name and marketplace brand id. The agent pulls their rows into competitor-brands.json (SKILL.md step 3b). */
  competitors?: Array<{ name: string; brand_id: string | null }>;
  /** Photo cover (editorial theme): a repo-root relative jpg/png/webp shown full bleed, plus a one or two letter monogram. The verdict then opens the at-a-glance page. */
  cover_image?: string;
  cover_mark?: string;
  /** Brand type: CSS font stacks for headings and body, and the font files to embed (repo-root relative woff2/woff/ttf/otf). Only files the brand is licensed to embed. */
  heading_font?: string;
  body_font?: string;
  fonts?: Array<{ family: string; file: string; weight?: string }>;
  /** Display names for GMV Max campaigns, keyed by the campaign's name as Cruva lists it (or its short form, case-insensitive). */
  campaign_names?: Record<string, string>;
}

const REQUIRED = [
  "brand", "brand_short", "cruva_shop_id", "tiktok_brand_id", "trending_query", "trending_kind",
  "brand_color", "slack_channel", "fallback_dm", "timezone", "budget_sentinel",
] as const;

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Validate a parsed config. Throws a message naming the first bad field; an unfilled `[FILL…]` counts as missing. */
export function parseReportConfig(raw: unknown, where = "weekly-exec-report.json"): ReportConfig {
  if (!raw || typeof raw !== "object") throw new Error(`${where}: not a JSON object`);
  const c = raw as Record<string, unknown>;
  for (const k of REQUIRED) {
    const v = c[k];
    if (v === undefined || v === null || v === "") throw new Error(`${where}: required field "${k}" is missing`);
    if (typeof v === "string" && /^\[FILL/i.test(v)) throw new Error(`${where}: "${k}" is still a placeholder (${v})`);
  }
  for (const k of ["brand_color", "brand_color_deep"] as const) {
    const v = c[k];
    if (v !== undefined && !(typeof v === "string" && HEX.test(v))) throw new Error(`${where}: "${k}" must be #RRGGBB, got ${JSON.stringify(v)}`);
  }
  if (c.storage !== undefined) {
    const s = c.storage as Record<string, unknown>;
    for (const k of ["supabase_url_env", "key_env", "bucket"]) {
      if (typeof s?.[k] !== "string" || !s[k]) throw new Error(`${where}: storage.${k} is missing`);
    }
  }
  if (c.deck_theme !== undefined && c.deck_theme !== "house" && c.deck_theme !== "brandbook" && c.deck_theme !== "editorial") throw new Error(`${where}: "deck_theme" must be "house", "brandbook" or "editorial", got ${JSON.stringify(c.deck_theme)}`);
  if (c.video_media !== undefined && typeof c.video_media !== "boolean") throw new Error(`${where}: "video_media" must be true or false`);
  if (c.creator_levels !== undefined && !(Array.isArray(c.creator_levels) && c.creator_levels.length === 2 && c.creator_levels.every((n) => Number.isInteger(n) && n > 0) && c.creator_levels[0] < c.creator_levels[1])) throw new Error(`${where}: "creator_levels" must be two increasing whole numbers, e.g. [10, 50]`);
  if (c.product_images !== undefined && !(typeof c.product_images === "string" && c.product_images && !c.product_images.startsWith("/") && !c.product_images.includes(".."))) throw new Error(`${where}: "product_images" must be a folder path relative to the repo root`);
  if (c.claims_review !== undefined && !(Array.isArray(c.claims_review) && c.claims_review.every((x) => typeof x === "string" && x.trim()))) throw new Error(`${where}: "claims_review" must be a list of phrases`);
  if (c.competitors !== undefined && !(Array.isArray(c.competitors) && c.competitors.every((x) => x && typeof x.name === "string" && x.name && (x.brand_id === null || (typeof x.brand_id === "string" && /^\d+$/.test(x.brand_id)))))) throw new Error(`${where}: "competitors" must be a list of {name, brand_id}`);
  if (c.campaign_names !== undefined && !(c.campaign_names && typeof c.campaign_names === "object" && !Array.isArray(c.campaign_names) && Object.values(c.campaign_names).every((v) => typeof v === "string" && v.trim()))) throw new Error(`${where}: "campaign_names" must map campaign names to display names`);
  const relPath = (v: unknown) => typeof v === "string" && !!v && !v.startsWith("/") && !v.includes("..");
  if (c.cover_image !== undefined && !(relPath(c.cover_image) && /\.(jpe?g|png|webp)$/i.test(c.cover_image as string))) throw new Error(`${where}: "cover_image" must be a jpg, png or webp path relative to the repo root`);
  if (c.cover_mark !== undefined && !(typeof c.cover_mark === "string" && c.cover_mark.trim().length >= 1 && c.cover_mark.trim().length <= 2)) throw new Error(`${where}: "cover_mark" must be one or two letters`);
  for (const k of ["heading_font", "body_font"] as const) if (c[k] !== undefined && !(typeof c[k] === "string" && (c[k] as string).trim() && !/[;{}<>]/.test(c[k] as string))) throw new Error(`${where}: "${k}" must be a CSS font stack`);
  if (c.fonts !== undefined && !(Array.isArray(c.fonts) && c.fonts.every((f) => f && typeof f.family === "string" && f.family && !/['";{}<>]/.test(f.family) && relPath(f.file) && /\.(woff2?|ttf|otf)$/i.test(f.file) && (f.weight === undefined || /^\d{3}( \d{3})?$/.test(f.weight))))) throw new Error(`${where}: "fonts" must be a list of {family, file (woff2/woff/ttf/otf, repo-root relative), weight?}`);
  if (typeof c.budget_sentinel !== "boolean") throw new Error(`${where}: "budget_sentinel" must be true or false`);
  return c as unknown as ReportConfig;
}

/** Read and validate a config file. Relative paths resolve from the repo root. */
export function loadReportConfig(path: string, root: string): ReportConfig {
  const file = resolve(root, path);
  if (!existsSync(file)) throw new Error(`config not found: ${file}`);
  return parseReportConfig(JSON.parse(readFileSync(file, "utf8")), path);
}

/** `--config <path>` or `--client <slug>` from argv; the slug form points at clients/<slug>/configs/. */
export function configPathFromArgs(argv: string[]): string {
  const arg = (k: string) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : undefined);
  const cfg = arg("config");
  if (cfg) return cfg;
  const client = arg("client");
  if (client) return `clients/${client}/configs/weekly-exec-report.json`;
  throw new Error("pass --config <path to weekly-exec-report.json> or --client <slug>");
}
