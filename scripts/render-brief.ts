#!/usr/bin/env bun
/**
 * render-brief.ts — fill skills/creative-brief/template.html from a brief-data.json.
 *
 * The creative brief's render step used to be hand-written HTML per run, which is
 * exactly where an off-canon palette creeps in. This makes it reproducible: the
 * template is a checked renderer (scripts/check-presentation.ts) with a committed
 * golden (scripts/check-golden.ts), and this script only substitutes content.
 *
 *   bun scripts/render-brief.ts <deliverable-dir> [--logo <png>] [--photo <png>]
 *                               [--brand-tokens <json>] [--out <path.html>]
 *
 * Writes <deliverable-dir>/brief.html unless --out says otherwise. Every image is
 * inlined as base64 — including the winners' cover frames — so the deliverable is
 * offline-safe and travels as one file. This script makes NO network calls; the
 * cover frames are fetched at build time by the engine
 * (skills/creative-brief/engine/lib/video-thumbs.ts) and read from disk here.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, isAbsolute } from "node:path";
import { resolveSkin, houseRootCss, loadBrandTokens } from "../lib/house-skin/index.ts";

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith("--"));
if (!dir) {
  console.error("usage: bun scripts/render-brief.ts <deliverable-dir> [--logo p] [--photo p] [--out p]");
  process.exit(1);
}
const flag = (n: string): string | undefined => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };

const ROOT = join(import.meta.dir, "..");
const tpl = readFileSync(join(ROOT, "skills/creative-brief/template.html"), "utf8");
const d = JSON.parse(readFileSync(join(dir, "brief-data.json"), "utf8"));
const b = d.brief;

const esc = (s: unknown): string =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const MIME: Record<string, string> = { png: "png", jpg: "jpeg", jpeg: "jpeg", webp: "webp", gif: "gif" };
/**
 * Inline a local image. Missing file → null; the caller decides how to degrade.
 *
 * `base` matters: --logo/--photo are typed by a human relative to the CWD, while
 * winners[].thumbnail_url is stored relative to the deliverable dir so the folder
 * stays portable. Resolve as given first, then fall back to base.
 */
const dataUri = (p?: string | null, base?: string): string | null => {
  if (!p) return null;
  const candidates = isAbsolute(p) ? [p] : [p, ...(base ? [join(base, p)] : [])];
  const abs = candidates.find((c) => existsSync(c));
  if (!abs) return null;
  const ext = (abs.split(".").pop() ?? "png").toLowerCase();
  return `data:image/${MIME[ext] ?? "png"};base64,${readFileSync(abs).toString("base64")}`;
};

const logo = dataUri(flag("logo"));
const photo = dataUri(flag("photo"));

/**
 * One leading ↳ per citation line.
 *
 * The evidence strings carry their own ↳ as an internal source separator, so
 * prefixing another produced lines with two arrows ("↳ …'not chalky'. ↳
 * garagegymreviews.com/…"). Keep the leading marker, demote the internal ones.
 */
const cite = (s: unknown): string => esc(String(s ?? "").trim().replace(/^↳\s*/, "")).replace(/\s*↳\s*/g, " · ");

// Every selling point renders. The old .slice(0, 3) silently dropped the 4th.
const sp = (b.hero_selling_points ?? []).map((s: any) =>
  `<div class="point"><div class="claim">${esc(s.claim)}</div>` +
  `<div class="ev">${cite(s.evidence)}</div></div>`).join("\n");

const ORDER: [string, string][] = [["LOCATION","location"],["LIGHTING","lighting"],["ANGLE","angle"],
  ["CTA SHOT","cta"],["LENGTH","length"],["PACING","pacing"]];
const rows = ORDER
  .filter(([, v]) => b.format_recipe?.[v])   // an absent key rendered as an empty row
  .map(([k, v]) => `<div class="srow"><div class="slabel">${k}</div><div class="sval">${esc(b.format_recipe[v])}</div></div>`)
  .join("\n");

const shots = (b.shot_list ?? []).map((s: string, i: number) =>
  `<div class="shot"><span class="badge">${i + 1}</span><span class="txt">${esc(s)}</span></div>`).join("\n");

/**
 * Winner cards. Three links per card, and they no longer all point at the same
 * place: the cover frame and the ▶ chip open the VIDEO, the @handle opens the
 * CREATOR. Previously the handle and the watch button carried an identical href.
 *
 * The cover frame is inlined from disk. A winner without one keeps the old
 * text-only card rather than emitting a broken <img>.
 */
const profileUrl = (h: string): string => `https://www.tiktok.com/@${String(h ?? "").replace(/^@/, "")}`;
const winners = (d.winners ?? []).map((w: any) => {
  const thumb = dataUri(w.thumbnail_url, dir);
  const frame = thumb
    ? `<a class="wthumb" href="${esc(w.watch_url)}" target="_blank" rel="noopener">` +
      `<img src="${thumb}" alt="Video by @${esc(w.handle)}"><span class="play">WATCH</span></a>`
    : "";
  return `<div class="wc">${frame}` +
    `<div class="wh"><a href="${esc(profileUrl(w.handle))}" target="_blank" rel="noopener">@${esc(w.handle)}</a></div>` +
    `<div class="wg">$${Number(w.gmv).toLocaleString("en-US", { maximumFractionDigits: 0 })}</div>` +
    `<div class="wv">${Number(w.views).toLocaleString("en-US")} views</div>` +
    `<div class="ww">${esc(w.why_it_won)}</div>` +
    (thumb ? "" : `<a href="${esc(w.watch_url)}" target="_blank" rel="noopener">▶ watch</a>`) +
    `</div>`;
}).join("\n");

const TIP_LABEL: Record<string, string> = { light: "Light", frame: "Frame", cut: "Cut" };
const tips = (["light","frame","cut"] as const)
  .filter((k) => b.tips?.[k])
  .map((k) => `<div class="point"><div class="claim">${TIP_LABEL[k]}</div><div class="ev">${esc(b.tips[k])}</div></div>`)
  .join("\n");

const visual = b.visual_analysis_present === true;
const nWinners = (d.winners ?? []).length;
const SUB: Record<string, string> = {
  BRAND: esc(d.brand),
  DATE: esc(d.date),
  BRAND_LOGO: logo
    ? `<img class="logo" src="${logo}" alt="${esc(d.brand)}">`
    : `<div class="brandchip">${esc(d.brand)}</div>`,
  WINNING_HOOK: esc(b.winning_hook),
  HOOK_EVIDENCE: cite(b.winning_hook_evidence),
  DNA_SOURCE_LINE: `Top ${nWinners} video${nWinners === 1 ? "" : "s"} for this SKU by GMV, /timeseries/videos, pulled ${esc(d.date)}.`,
  CREATOR_ARCHETYPE: esc(b.creator_archetype),
  PRODUCT_PHOTO: photo ? `<img src="${photo}" alt="${esc(b.product?.name)}">` : "",
  PRODUCT_NAME: esc(b.product?.name),
  // One line on the dark cover, so an absent price or rating closes up instead
  // of leaving an empty row (the old template rendered two blank divs).
  PRODUCT_META: [b.product?.price, b.product?.rating].filter(Boolean).map(esc).join(" · "),
  SHOT_COUNT: `${(b.shot_list ?? []).length} shots`,
  WINNER_COUNT: `${nWinners} video${nWinners === 1 ? "" : "s"}`,
  SELLING_POINTS: sp,
  FILMING_ROWS: rows,
  SHOT_LIST: shots,
  FORMAT_NOTE: `Structure: ${cite(b.format_recipe?.structure)}.` +
    (visual ? "" : " Lighting, pacing and length are category defaults, not observations. The visual pass did not run on this build."),
  WINNERS: winners,
  TIPS: tips,
  TIPS_NOTE: visual ? "Tips derived from the visual teardown." :
    "Tips are category defaults, not measured. No transcripts and no visual teardown were available for these winners.",
  AVOID: (b.what_to_avoid ?? []).map((x: string) => `<div>${esc(x)}</div>`).join("\n"),
  OBJECTIONS: (b.objection_handlers ?? []).map((o: any) =>
    `<div class="point"><div class="claim">${esc(o.objection)}</div><div class="ev">${esc(o.rebuttal)}</div></div>`).join("\n"),
  DATA_BASIS: `<b>Data basis.</b> ${esc(b.notes_for_copywriter)}`,
  // Client-facing footer: the data basis, not the build machinery. The model id
  // and "in-session (no API key)" are internal and CLAUDE.md forbids them here.
  PROVENANCE: `dna ${d.dna_present ? "✓" : "✗"} · research ${d.research_present ? "✓" : "✗"} · ` +
    `visual ${visual ? "✓" : "✗"} · baseline ${d.baseline_present ? "✓" : "✗"} · ${esc(d.date)}`,
};

let out = tpl;
// CANON: the template ships the house :root verbatim. A client kit may recolor
// the ACCENT ONLY, so we override exactly the --clay* trio plus the derived
// --surface-alt, and leave every neutral untouched.
const kitPath = flag("brand-tokens") ?? join(dir, "..", "..", "configs", "brand-tokens.json");
// SKIN C — "field brief". The brief is a working document read on a phone, not a
// report, so it is the one renderer off Skin B. See lib/house-skin/tokens.json.
const skin = resolveSkin(loadBrandTokens(kitPath), "C");
// Replace the WHOLE :root, rather than patching the --clay trio by regex. The old
// approach depended on three variables staying adjacent and in order, and
// String.replace returns the input unchanged on no match — so a reordered :root
// shipped house clay instead of the client accent with nothing to show for it.
const ROOT_RE = /:root\{--paper:[^}]*\}/;
if (!ROOT_RE.test(out)) {
  console.error(
    "template carries no canonical :root block — the client accent could not be applied.\n" +
    "Re-paste the Skin C :root from reference/house-skin.css into the template.",
  );
  process.exit(1);
}
out = out.replace(ROOT_RE, houseRootCss(skin));
console.log(`  skin ${skin.name} · accent ${skin.clay} / ${skin.clayDeep}${existsSync(kitPath) ? "" : "  (no brand kit — pure house)"}`);

for (const [k, v] of Object.entries(SUB)) out = out.replaceAll(`{{${k}}}`, v);

const missing = [...out.matchAll(/\{\{([A-Z_]+)\}\}/g)].map((m) => m[1]);
if (missing.length) { console.error(`unfilled placeholders: ${[...new Set(missing)].join(", ")}`); process.exit(1); }

const withThumbs = (d.winners ?? []).filter((w: any) => w.thumbnail_url).length;
const dest = flag("out") ?? join(dir, "brief.html");
writeFileSync(dest, out);
console.log(`wrote ${dest} (${(out.length / 1024).toFixed(0)} KB) · ${nWinners} winners, ${withThumbs} with cover frames`);
