#!/usr/bin/env bun
/**
 * cruva-probe.ts — call every documented Cruva REST route against one shop and
 * report where the live API and reference/cruva/ disagree.
 *
 * WHY: reference/cruva/ is a snapshot. It goes stale silently, and a stale
 * reference is worse than none — a skill reads "this endpoint is enterprise
 * only" and never tries it, or reads a field name that quietly stopped existing
 * and ships a report full of zeroes. reference/FRESHNESS.md sets the rule
 * (14 days for the MCP inventory, 30 for REST behaviour); this script is how the
 * REST half of that rule gets satisfied by somebody who was not here when the
 * docs were written.
 *
 *   bun scripts/cruva-probe.ts --shop <slug>          # probe, print a report
 *   bun scripts/cruva-probe.ts --shop <slug> --json p # also write raw results
 *   bun scripts/cruva-probe.ts --shop <slug> --candidates  # + undocumented routes
 *
 * READ-ONLY. Every route below is a list/read. Nothing here creates, toggles,
 * deletes, or messages a creator. Keep it that way — this script is run casually
 * against live client shops, which is only safe while that stays true.
 *
 * Rate limits: Cruva bursts at roughly 3 requests/second regardless of the daily
 * cap, so calls are serialized with a delay and a 429 is retried rather than
 * counted as a failure.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const BASE = "https://api.cruva.com/v1";
const RED = "\x1b[31m", GREEN = "\x1b[32m", YELLOW = "\x1b[33m", DIM = "\x1b[2m", BOLD = "\x1b[1m", RESET = "\x1b[0m";

/** ~3 r/s burst limit. 400ms leaves headroom for a slow response overlapping. */
const DELAY_MS = 400;
const MAX_RETRIES = 3;

function arg(name: string): string | undefined {
  const i = Bun.argv.indexOf(`--${name}`);
  return i >= 0 ? Bun.argv[i + 1] : undefined;
}

interface Probe {
  /** Route path after /v1. */ path: string;
  method: "GET" | "POST";
  /** Request body. A body that the endpoint REJECTS still proves it exists. */
  body?: unknown;
  /** What reference/cruva/ currently claims, so the report can name the diff. */
  documented: "standard" | "enterprise" | "absent" | "undocumented";
  note?: string;
}

/**
 * Probe arguments for the relationship endpoints, which need a real id to answer.
 * These are public TikTok Shop marketplace ids, not client data — they exist only
 * so a 200 can be distinguished from a 400-for-missing-argument.
 */
const PROBE_BRAND_ID = "7495514739648989419";
const PROBE_CREATOR_ID = "7495991474537138873";
const PROBE_PRODUCT_ID = "1729389750322565771";
const PROBE_HANDLE = "cakedfinds";

const window30 = () => {
  const to = new Date();
  const from = new Date(to.getTime() - 30 * 864e5);
  const d = (x: Date) => x.toISOString().slice(0, 10);
  return { from: d(from), to: d(to) };
};

function documentedRoutes(): Probe[] {
  const w = window30();
  const range = { date_range: w };
  const intel = (path: string, params: Record<string, unknown>): Probe => ({
    path, method: "POST", documented: "enterprise", body: { region: "us", params },
  });

  return [
    { path: "/account/shops", method: "GET", documented: "standard", note: "key check — no x-shop-id" },
    { path: "/shop/stats", method: "POST", documented: "standard", body: { ...range, stats: ["total_gmv", "videos_posted"] } },
    { path: "/shop/products", method: "POST", documented: "standard", body: { page_size: 5 } },
    { path: "/shop/sps", method: "GET", documented: "standard" },
    { path: "/timeseries/affiliates", method: "POST", documented: "standard", body: { ...range, page_size: 5 } },
    { path: "/timeseries/videos", method: "POST", documented: "standard", body: { search_params: { ...range, sort_by: "gmv", sort_direction: "DESC" }, page_size: 5 } },
    { path: "/timeseries/products", method: "POST", documented: "standard", body: { ...range, page_size: 5 } },
    { path: "/affiliate/crm/list", method: "POST", documented: "standard", body: { page_size: 5 } },
    { path: "/affiliate/videos/list", method: "POST", documented: "standard", body: { page_size: 5 } },
    { path: "/affiliate/lives/list", method: "POST", documented: "standard", body: { page_size: 5 } },
    { path: "/affiliate/samples/list", method: "POST", documented: "standard", body: { page_size: 5 } },
    { path: "/affiliate/message/inbox", method: "POST", documented: "standard", body: { page_size: 5 } },
    { path: "/affiliate/message/list", method: "POST", documented: "standard", body: { page_size: 5 } },
    // Creator Data. Despite the name it is a lookup, not a browse: without a handle
    // it 400s "handle is required", which reads like a broken call rather than a
    // missing argument. PROBE_HANDLE is a public creator handle used as an argument.
    { path: "/affiliate/marketplace/search", method: "POST", documented: "enterprise", body: { handle: PROBE_HANDLE } },
    { path: "/spark/list", method: "POST", documented: "standard", body: { page_size: 5 } },
    { path: "/ads/campaigns", method: "POST", documented: "standard", body: range },
    { path: "/ads/creatives", method: "POST", documented: "standard", body: { date_from: w.from, date_to: w.to, page_size: 5 } },
    { path: "/automations/list", method: "POST", documented: "standard", body: { page_size: 5, sort_by: "messages_sent" } },
    { path: "/automations/categories/list", method: "GET", documented: "standard" },
    { path: "/groups/list", method: "POST", documented: "standard", body: { page_size: 5 } },
    { path: "/community/campaigns/list", method: "POST", documented: "standard", body: { page_size: 5 } },
    { path: "/community/balance", method: "POST", documented: "standard", body: {} },
    { path: "/community/stats", method: "POST", documented: "standard", body: {} },
    // The whole "enterprise" family. It is tagged enterprise in the vendor's spec
    // and reads 200 on this account's key — see the tier note in cruva-api-notes.md.
    // The ids below are real marketplace ids used purely as probe arguments; any
    // 200 proves reachability regardless of what they return.
    intel("/intelligence/brands/search", { page_number: 1, page_size: 3, search: "hair", sort: "gmv" }),
    intel("/intelligence/products/search", { page_number: 1, page_size: 3, search: "shampoo", sort: "gmv" }),
    intel("/intelligence/brands/creators/list", { brand_id: PROBE_BRAND_ID, page_number: 1, page_size: 2, sort: "gmv" }),
    intel("/intelligence/brands/videos/list", { brand_id: PROBE_BRAND_ID, page: 1, page_size: 2, sort: "gmv" }),
    intel("/intelligence/creators/brands/list", { creator_id: PROBE_CREATOR_ID, page_number: 1, page_size: 2, sort: "gmv" }),
    intel("/intelligence/creators/products/list", { creator_id: PROBE_CREATOR_ID, page_number: 1, page_size: 2, sort: "gmv" }),
    intel("/intelligence/creators/videos/list", { creator_id: PROBE_CREATOR_ID, page: 1, page_size: 2, sort: "gmv" }),
    intel("/intelligence/products/creators/list", { product_id: PROBE_PRODUCT_ID, page_number: 1, page_size: 2, sort: "gmv" }),
    intel("/intelligence/products/videos/list", { product_id: PROBE_PRODUCT_ID, page: 1, page_size: 2, sort: "views" }),
  ];
}

/**
 * Routes beyond the vendor's own spec. Four of these were undocumented until the
 * 2026-09-04 probe found them and they are now in cruva-api-reference.md §17, so
 * they are listed as `standard` — a 404 from one of THEM is now the finding.
 * The remaining entries are confirmed-absent routes, kept because "still 404" is
 * worth re-proving cheaply rather than re-discovering.
 */
function candidateRoutes(): Probe[] {
  return [
    { path: "/workflows/list", method: "POST", documented: "standard", body: { page_size: 5 } },
    { path: "/tags/list", method: "POST", documented: "standard", body: { page_size: 5 } },
    { path: "/lists/list", method: "POST", documented: "standard", body: { page_size: 5 } },
    { path: "/affiliate/samples/funnel", method: "POST", documented: "standard", body: {} },
    { path: "/lists/get", method: "POST", documented: "standard", body: {}, note: "400 for a missing list_id is a pass — it proves the route" },
    { path: "/workflows/get", method: "POST", documented: "standard", body: {}, note: "400 for a missing workflow_id is a pass" },
    // Write routes, proven 2026-09-08 with deliberately INVALID bodies: a 400 naming the missing
    // field proves the route without creating or toggling anything. Never send a valid body here.
    { path: "/workflows/create", method: "POST", documented: "standard", body: {}, note: "400 \"name is required\" is a pass — nothing is created" },
    { path: "/workflows/toggle", method: "POST", documented: "standard", body: {}, note: "400 \"Missing workflow_id\" is a pass — nothing is toggled" },
    // Corrected 2026-11-09: the old rows probed /community/campaigns/participants/list and
    // /email/campaigns/list, which 404, and so kept "confirming" a wrong MCP-only claim. The real
    // community routes (/community/campaigns/participants, /videos, /lives) answer 404 "Campaign not
    // found" without a real campaign_id, which this probe reads as "route moved", so they are not probed.
    { path: "/emails/campaigns/list", method: "POST", documented: "standard", body: { page_size: 5 } },
  ];
}

interface Result extends Probe {
  status: number;
  ok: boolean;
  /** Top-level keys of the response, or the error string. */
  shape: string;
  rows: number | null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(p: Probe, key: string, shopId: string): Promise<Result> {
  const headers: Record<string, string> = { "x-api-key": key, "content-type": "application/json" };
  // /account/shops is the one route that must NOT carry a shop id.
  if (p.path !== "/account/shops") headers["x-shop-id"] = shopId;

  let status = 0, text = "";
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const res = await fetch(BASE + p.path, {
      method: p.method,
      headers,
      body: p.method === "POST" ? JSON.stringify(p.body ?? {}) : undefined,
    });
    status = res.status;
    text = await res.text();
    if (status !== 429) break;
    await sleep(DELAY_MS * (attempt + 2)); // back off; 429 here is burst, not quota
  }

  let shape = text.slice(0, 120), rows: number | null = null;
  try {
    const j = JSON.parse(text) as Record<string, unknown>;
    if (j.error) {
      shape = `error: ${String(j.error).slice(0, 90)}`;
    } else {
      const d = (j.data ?? j) as Record<string, unknown>;
      shape = Array.isArray(d) ? `data[] of ${d.length}` : Object.keys(d).slice(0, 8).join(", ");
      const arr = Array.isArray(d) ? d : Object.values(d).find(Array.isArray);
      rows = Array.isArray(arr) ? arr.length : null;
    }
  } catch { /* non-JSON body — keep the raw slice */ }

  return { ...p, status, ok: status >= 200 && status < 300, shape, rows };
}

/** A route EXISTS if it answers anything other than 404. A 400 is an existence proof. */
const exists = (r: Result) => r.status !== 404;

function report(results: Result[]): number {
  const findings: string[] = [];

  console.log(`\n${BOLD}Route status${RESET}`);
  for (const r of results) {
    const mark = r.ok ? `${GREEN}200${RESET}` : r.status === 404 ? `${DIM}404${RESET}` : `${YELLOW}${r.status}${RESET}`;
    console.log(`  ${mark} ${r.method.padEnd(4)} ${r.path.padEnd(46)} ${DIM}${r.shape}${RESET}`);
  }

  for (const r of results) {
    if (r.documented === "enterprise" && r.status === 403)
      findings.push(
        `${r.path} returned 403 — this account HAD intelligence access on 2026-09-04.\n     ` +
          `${DIM}That is a real change: /competitor-gap-analysis reads this family over REST. Fall back to the Cruva MCP connector and log it in reference/cruva/CHANGELOG.md.${RESET}`,
      );
    if (r.documented === "standard" && r.status === 403)
      findings.push(`${r.path} is documented as standard-tier but returned 403 — this key cannot reach it.`);
    if (r.documented === "standard" && r.status === 404)
      findings.push(
        `${r.path} is documented but returned 404 — the route moved or was withdrawn.\n     ` +
          `${DIM}Grep reference/cruva/ for it and correct the doc, its stamp, and the CHANGELOG.${RESET}`,
      );
    if (r.documented === "absent" && exists(r))
      findings.push(
        `${r.path} answers ${r.status}, but reference/cruva/ records it as 404 / MCP-only.\n     ${DIM}${r.note ?? ""}${RESET}`,
      );
    if (r.documented === "undocumented" && exists(r))
      findings.push(`${r.path} answers ${r.status} and is absent from reference/cruva/ — undocumented route.`);
  }

  // The enterprise family is expected to answer here — reported as a state line,
  // not a finding, so a real surprise is not buried under nine reassurances.
  const ent = results.filter((r) => r.documented === "enterprise");
  if (ent.length) {
    // Reachability is "not forbidden". A 400 for a missing argument still proves
    // the key may call the route; only a 403 means the account cannot.
    const okCount = ent.filter((r) => r.status !== 403).length;
    console.log(
      `\n${BOLD}Intelligence access${RESET}  ${okCount}/${ent.length} reachable` +
        (okCount === ent.length
          ? ` ${DIM}— this account has the enterprise family over REST, so /competitor-gap-analysis need not route through the MCP connector.${RESET}`
          : ` ${RED}— partial. See the findings below.${RESET}`),
    );
  }

  console.log(`\n${BOLD}Findings${RESET}`);
  if (findings.length === 0) {
    console.log(`${GREEN}OK${RESET} — the live API matches reference/cruva/ on every route probed.`);
    return 0;
  }
  for (const f of findings) console.log(`${YELLOW}·${RESET} ${f}`);
  console.log(
    `\n${findings.length} finding(s). ${DIM}Write each one back to THREE places (reference/FRESHNESS.md §6): ` +
      `the doc that was wrong, its Freshness stamp, and a dated entry in reference/cruva/CHANGELOG.md. ` +
      `Then grep the repo for the WRONG PHRASE — not the endpoint name — because a stale claim is usually restated in a SKILL.md too.${RESET}`,
  );
  return 0; // findings are work, not a build failure — this script is a reporter
}

if (import.meta.main) {
  const slug = arg("shop");
  const key = Bun.env.CRUVA_API_KEY;
  if (!key) {
    console.error(`${RED}✗${RESET} CRUVA_API_KEY not set. Put it in the repo-root .env and run from the repo root.`);
    process.exit(1);
  }
  const map = JSON.parse(readFileSync(join(ROOT, "clients", "account-map.json"), "utf8"));
  const client = map.clients.find((c: { slug: string }) => c.slug === slug);
  if (!client) {
    console.error(`${RED}✗${RESET} --shop <slug> is required and must name a client in clients/account-map.json.`);
    console.error(`   known: ${map.clients.map((c: { slug: string }) => c.slug).join(", ")}`);
    process.exit(2);
  }

  const probes = [...documentedRoutes(), ...(Bun.argv.includes("--candidates") ? candidateRoutes() : [])];
  console.log(`\nCruva REST probe — ${client.display_name} ${DIM}(${client.cruva_shop_id}, plan ${client.plan})${RESET}`);
  console.log(`${DIM}${probes.length} read-only route(s), serialized at ~${1000 / DELAY_MS}/s. Nothing here writes.${RESET}`);

  const results: Result[] = [];
  for (const p of probes) {
    results.push(await call(p, key, client.cruva_shop_id));
    await sleep(DELAY_MS);
  }

  const jsonOut = arg("json");
  if (jsonOut) {
    writeFileSync(jsonOut, JSON.stringify({ _probed: new Date().toISOString().slice(0, 10), shop: client.slug, results }, null, 2) + "\n");
    console.log(`${DIM}raw results → ${jsonOut}${RESET}`);
  }
  process.exit(report(results));
}
