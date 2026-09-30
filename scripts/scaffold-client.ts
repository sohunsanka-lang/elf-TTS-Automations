#!/usr/bin/env bun
/**
 * scaffold-client.ts — create a client folder from clients/account-map.json.
 *
 * WHY THIS IS A SCRIPT AND NOT A `cp -R` OF A TEMPLATE:
 *
 * A template copy leaves placeholders behind. The shop id is the one value that
 * MUST be right and is the easiest to mistype, and a wrong-but-valid shop id
 * fails silently — the run succeeds against somebody else's shop. Generating
 * every config from one committed map removes the transcription step entirely,
 * and check-shops.ts then proves nothing drifted afterwards.
 *
 *   bun scripts/scaffold-client.ts --all           # every client in the map
 *   bun scripts/scaffold-client.ts --slug alpine-usa   # just one
 *   bun scripts/scaffold-client.ts --all --force   # overwrite existing configs
 *
 * Without --force, existing files are left alone: re-running is safe and will
 * not clobber a config somebody has since filled in by hand.
 *
 * --force DOES clobber them, including the fields only a human can supply — the
 * product a brief is for, the peer cohort a gap analysis benchmarks against. It
 * regenerates from the map, and the map does not carry any of that. Use it to
 * propagate a template change, and only with a clean git tree so the overwrite
 * shows up in the diff and can be reverted per file. (Written after --force ate
 * a filled-in brief config mid-session.)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const GREEN = "\x1b[32m", DIM = "\x1b[2m", RED = "\x1b[31m", RESET = "\x1b[0m";

export interface ClientRow {
  display_name: string;
  slug: string;
  cruva_shop_name: string;
  cruva_shop_id: string;
  plan: string;
}

export function loadMap(root = ROOT): ClientRow[] {
  const raw = JSON.parse(readFileSync(join(root, "clients", "account-map.json"), "utf8"));
  return raw.clients as ClientRow[];
}

/** SHOUTING_SNAKE for the optional per-client key override env var. */
export function envPrefix(slug: string): string {
  return slug.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
}

function arg(name: string): string | undefined {
  const i = Bun.argv.indexOf(`--${name}`);
  return i >= 0 ? Bun.argv[i + 1] : undefined;
}

function write(path: string, body: string, force: boolean, log: string[]): void {
  if (existsSync(path) && !force) { log.push(`${DIM}  skip (exists) ${path}${RESET}`); return; }
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, body);
  log.push(`  wrote ${path.replace(ROOT + "/", "")}`);
}

function j(o: unknown): string {
  return JSON.stringify(o, null, 2) + "\n";
}

export function filesFor(c: ClientRow): Record<string, string> {
  const P = envPrefix(c.slug);
  const shopNote =
    c.cruva_shop_name === c.display_name
      ? ""
      : ` (Cruva lists this shop as "${c.cruva_shop_name}")`;

  return {
    "README.md": `# ${c.display_name}

Engagement folder for **${c.display_name}**${shopNote}. Everything a skill needs to run against this
client lives here; the skills themselves are client-agnostic and live in \`../../skills/\`.

- **Cruva shop id:** \`${c.cruva_shop_id}\` — generated from \`clients/account-map.json\`, not typed by hand.
- **Plan:** ${c.plan}. Note that the plan name does **not** decide API access — \`/intelligence/*\` is gated per key, and this account's key reads it. See \`../../reference/cruva/cruva-api-notes.md\` §Tier.

## Run a skill

From the **repo root**, with the shared key in the root \`.env\`:

\`\`\`bash
bun skills/affiliate-health-score/engine/affiliate-health-score.ts \\
  --config clients/${c.slug}/configs/affiliate-health-score.json \\
  --out clients/${c.slug}/deliverables/${c.slug}-health-score-$(date +%F).html
\`\`\`

Same shape for \`gmv-max-weekly-audit\`. Every skill has its own command block in the repo-root
README, and every \`SKILL.md\` explains its inputs. All of them are REST-only.

## Layout

\`\`\`
configs/        Committed. One JSON per skill; shop id is pre-filled.
notes/          Committed. brief.md is the engagement scope.
reports/        Committed. weekly-client-report markdown + Slack draft (HTML is ignored).
data/           Gitignored. Raw pulls, created on first run.
deliverables/   Gitignored. Rendered reports, created on first run.
\`\`\`

A per-client \`.env\` is optional and only needed if this client sits on a different Cruva account
(\`${P}_CRUVA_API_KEY\`). The shop id comes from the config above, not from the environment.
`,

    "notes/brief.md": `# ${c.display_name} — engagement brief

- **Cruva shop:** ${c.cruva_shop_name} (\`${c.cruva_shop_id}\`)
- **Plan:** ${c.plan}
- **Scope:** [FILL: which of the eight skills this client is on]
- **Cadence:** [FILL]
- **Contacts:** [FILL]
- **Notes:** [FILL: hero SKUs, category, anything a skill run needs to know]
`,

    ".env.example": `# Per-client overrides for ${c.display_name}. Copy to \`.env\` (gitignored).
#
# You usually need NOTHING here. The shared Cruva account key lives in the
# repo-root \`.env\` and works for every client; the shop id is committed in
# configs/, not stored as an env var.
#
# Add a key below ONLY if this client sits on a different Cruva account, then
# pass it explicitly:  --api-key-env ${P}_CRUVA_API_KEY
# ${P}_CRUVA_API_KEY=
`,

    "configs/affiliate-health-score.json": j({
      brand: c.display_name,
      cruva_shop_id: c.cruva_shop_id,
      data_caveats: [],
      _data_caveats_comment:
        "Free-text caveats rendered above the scorecard. Use them when a pillar is scored on data you know is incomplete — e.g. a shop whose history is still backfilling. Delete the entry rather than leaving an empty string.",
    }),

    "configs/gmv-max-weekly-audit.json": j({
      brand: c.display_name,
      cruva_shop_id: c.cruva_shop_id,
    }),

    "configs/biweekly-client-deck.json": j({
      _comment:
        "The biweekly client deck. Every client runs the SAME engine and the SAME 13-page spine — see skills/biweekly-client-deck/SKILL.md. Nothing here changes the design: the deck is Skin D and that is house-locked.",
      brand: c.display_name,
      slug: c.slug,
      cruva_shop_id: c.cruva_shop_id,
      owner: "Account team",
      _logo_ink_comment:
        "auto reads an SVG logo's own paint to decide whether the mark needs a light chip behind it. A raster logo cannot be read and assumes dark ink, so set \"light\" if this brand's PNG is a white mark.",
      logo_ink: "auto",
      _standing_asks_comment:
        "What the client owes us, carried onto the deck until it lands. One per entry.",
      standing_asks: [],
      _data_caveats_comment:
        "Rendered on the method page. Use them when a number is scored on data you know is incomplete.",
      data_caveats: [],
      _calibration_comment:
        "Thresholds only. Defaults live in skills/biweekly-client-deck/engine/config.example.json; override a key here only with a reason.",
      calibration: {},
    }),

    "configs/competitor-gap-analysis.json": j({
      _comment:
        "Driven by skills/competitor-gap-analysis/SKILL.md, and read by /biweekly-client-deck for its competitor pages. The peer cohort is chosen per run and must be recorded here before the report is quotable — an unrecorded cohort is an unreproducible report.",
      brand: c.display_name,
      cruva_shop_id: c.cruva_shop_id,
      target_brand_name: "[FILL: the brand's name as it appears in Cruva marketplace search]",
      marketplace_brand_id: null,
      category: "[FILL: TikTok Shop category]",
      region: "us",
      window_days: 30,
      _competitors_comment:
        "Resolve each peer with POST /intelligence/brands/search (the gap engine prints candidates) and paste its brand_id. Scale check: the largest peer should be within ~10x the client, otherwise add closer comps.",
      competitors: [],
      trajectory_source: "shop_stats_weekly",
      trajectory_weeks: 6,
      _recruitment_math_comment:
        "Section 10 only ships when Recruitment is the flagged gap AND the client has given a real monthly sample capacity. Leave null until they do.",
      sample_capacity_per_month: null,
      _data_caveats_comment: "Rendered on the report. Use when a lever is scored on data you know is incomplete.",
      data_caveats: [],
    }),

    "configs/weekly-client-report.json": j({
      _comment:
        "Monday week-in-review, REST-only. See skills/weekly-client-report/SKILL.md. slack_channel null = write the Slack draft file only; a channel name = the session also stages it with slack_send_message_draft (never a live post).",
      brand: c.display_name,
      cruva_shop_id: c.cruva_shop_id,
      window_days: 7,
      top_videos: 5,
      slack_channel: null,
      notes: [],
    }),

    "configs/dark-horse-outreach.json": j({
      _comment:
        "Scout competitors' top products for fast-ramping creators, then draft DMs per creator tier. Draft only: nothing is sent and nothing is written to Cruva. See skills/dark-horse-outreach/SKILL.md.",
      brand: c.display_name,
      cruva_shop_id: c.cruva_shop_id,
      region: "us",
      search_term: "[FILL: category keyword, e.g. the hero product type]",
      _competitors_comment: "brand = marketplace brand name; needles = substrings that pick that brand's products out of the search results. Empty needles = every product of the brand.",
      competitors: [{ brand: "[FILL]", needles: [] }],
      thresholds: {},
      windows: null,
      offer: {
        product_name: "[FILL]",
        brand_one_liner: "[FILL: one sentence, no claims the category forbids]",
        sample_offer: "[FILL: e.g. free sample, no posting requirement]",
        commission_pct: null,
      },
    }),

    "configs/forecast.json": j(forecastConfig(c)),

    "configs/creative-brief.json": j({
      _comment:
        "One brief = one product. Pick the product from the shop's own top-GMV videos in the window (see SKILL.md step 1), then fill the product block below.",
      brand: c.display_name,
      cruva_shop_id: c.cruva_shop_id,
      url: "[FILL: brand site]",
      default_region: "US",
      product_slug: "[FILL: kebab-case, used as the deliverable folder name]",
      product_name: "[FILL]",
      product_url: "[FILL: https://shop.tiktok.com/view/product/<id>]",
      positioning_hypothesis: "[FILL: one sentence — what this product is and who bounces off the alternatives]",
      research_notes: null,
      product: {
        name: "[FILL]",
        name_match: "[FILL: substring that matches the product in Cruva]",
        cruva_product_id: "[FILL]",
      },
      calibration: {
        window_days: 30,
        top_videos_per_product: 10,
        metric: "gmv",
        gemini_model: "gemini-3.5-flash",
        anthropic_model: "claude-sonnet-5",
        brand_context: "[FILL: what the brand sells, hero SKU and price, and any claims the category forbids]",
        voice_notes: "[FILL: tone for the written brief]",
      },
      _cruva_brand_id_comment:
        "The optional cross-shop baseline. This account's key CAN read /intelligence/* (probed 2026-09-04), so fill this in once the brand is resolved with intelligence/brands/search; leave null until then.",
      cruva_brand_id: null,
    }),
  };
}

function scaffold(c: ClientRow, force: boolean): string[] {
  const log: string[] = [`\n${c.display_name} ${DIM}(clients/${c.slug})${RESET}`];
  const dir = join(ROOT, "clients", c.slug);
  for (const [rel, body] of Object.entries(filesFor(c))) write(join(dir, rel), body, force, log);
  return log;
}

if (import.meta.main) {
  const clients = loadMap();
  const force = Bun.argv.includes("--force");
  const slug = arg("slug");
  const all = Bun.argv.includes("--all");

  if (!all && !slug) {
    console.error("usage: bun scripts/scaffold-client.ts (--all | --slug <slug>) [--force]");
    console.error(`known slugs: ${clients.map((c) => c.slug).join(", ")}`);
    process.exit(2);
  }

  const targets = all ? clients : clients.filter((c) => c.slug === slug);
  if (targets.length === 0) {
    console.error(`${RED}✗${RESET} no client with slug "${slug}" in clients/account-map.json`);
    console.error(`   add it there first — the map is the source of truth for which shops this repo may touch.`);
    process.exit(1);
  }

  if (force) {
    console.log(
      `${RED}--force${RESET} overwrites existing configs, including hand-filled fields ` +
        `(product, peer cohort) that the map cannot regenerate.\n` +
        `${DIM}Check \`git diff\` afterwards and restore anything you meant to keep.${RESET}`,
    );
  }
  for (const c of targets) console.log(scaffold(c, force).join("\n"));
  console.log(`\n${GREEN}OK${RESET} — scaffolded ${targets.length} client folder(s).`);
  console.log(`${DIM}Fill the [FILL] fields in configs/ and notes/brief.md before running a skill.${RESET}`);
}

/**
 * The forecast config. Growth rates are left null on purpose: the engine refuses to render until the
 * account team sets all three (0 = flat, written on purpose), because a default rate is how the
 * first real forecast shipped a flat base case.
 */
function forecastConfig(c: ClientRow): Record<string, unknown> {
  const ex = JSON.parse(readFileSync(join(ROOT, "skills", "forecast", "engine", "configs", "forecast.example.json"), "utf8"));
  const fill = (what: string) => `[FILL: ${what}]`;
  const kase = (title: string) => ({ affiliateGrowth: null, title, name: fill("what has to happen for this path") });
  return {
    _comment: "Affiliate P&L forecast. Set the three monthly growth rates with the account team (e.g. 0.1 = +10% a month; 0 = flat on purpose), mark unconfirmed cost inputs placeholder:true, and fill comps from the marketplace brand search. See skills/forecast/SKILL.md.",
    client: c.slug,
    brand: c.display_name,
    cruva_shop_id: c.cruva_shop_id,
    pull: ex.pull,
    assumptions: {
      referral: ex.assumptions.referral,
      cogsPctMsrp: { value: 0.25, source: `confirm with ${c.display_name}`, placeholder: true },
      shipUnit: { value: 5, source: `confirm with ${c.display_name}`, placeholder: true },
      returns: { value: 0.05, source: `confirm with ${c.display_name}`, placeholder: true },
    },
    projection: { horizon: 3, cases: { worst: kase("A · Worst case"), base: kase("B · Base case"), best: kase("C · Best case") }, seasonality: null, sensitivity: ex.projection.sensitivity },
    gmvMax: { include: true },
    comps: { basis: fill("window and basis, e.g. marketplace GMV, 30 days to <date>"), rows: [] },
    narrative: Object.fromEntries(
      Object.entries(ex.narrative as Record<string, unknown>).map(([k, v]) => [
        k,
        k === "reasons" ? Object.fromEntries(["worst", "base", "best"].map((c2) => [c2, { why: fill("why this path happens"), todo: fill("what makes it happen") }])) : k === "read" ? { headline: fill("the read in a few words"), body: fill("two or three sentences"), tone: "warn" } : fill(k),
      ]),
    ),
  };
}
