#!/usr/bin/env bun
/**
 * check-shops.ts — every shop id in this repo must belong to a client in
 * clients/account-map.json.
 *
 * WHY THIS EXISTS:
 *
 * A Cruva API key is scoped to an ACCOUNT, not to a shop. The same key that
 * reads this roster can read every other shop on the account, and the header
 * that picks between them is a 24-character hex string. Nothing about a wrong
 * shop id looks wrong: the call returns 200, the report renders, and the numbers
 * belong to somebody else. There is no runtime error to catch.
 *
 * So the id is checked where it is cheap to check — statically, against the one
 * committed roster — before a run ever happens. Adding a client means adding a
 * row to the map, which is also what makes scaffold-client.ts able to build it.
 *
 *   bun scripts/check-shops.ts   # also runs in `bun run check`
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const RED = "\x1b[31m", GREEN = "\x1b[32m", DIM = "\x1b[2m", RESET = "\x1b[0m";

interface ClientRow { display_name: string; slug: string; cruva_shop_id: string }

const map = JSON.parse(readFileSync(join(ROOT, "clients", "account-map.json"), "utf8"));
const rows: ClientRow[] = map.clients;
const byId = new Map(rows.map((c) => [c.cruva_shop_id, c]));
const bySlug = new Map(rows.map((c) => [c.slug, c]));

/** Anything shaped like a Cruva internal shop id. */
const SHOP_ID = /^[0-9a-f]{24}$/;

const errors: string[] = [];
let checked = 0;

// 1. The map itself: unique slugs, unique ids, well-formed ids.
const seenId = new Set<string>(), seenSlug = new Set<string>();
for (const c of rows) {
  if (!SHOP_ID.test(c.cruva_shop_id))
    errors.push(`account-map.json: ${c.slug} has a malformed shop id "${c.cruva_shop_id}" (want 24 hex chars).`);
  if (seenId.has(c.cruva_shop_id))
    errors.push(`account-map.json: shop id ${c.cruva_shop_id} is listed for more than one client.`);
  if (seenSlug.has(c.slug))
    errors.push(`account-map.json: slug "${c.slug}" is listed twice.`);
  seenId.add(c.cruva_shop_id);
  seenSlug.add(c.slug);
}

// 2. Every config: its shop id must be in the map, and must be THIS client's.
const clientsDir = join(ROOT, "clients");
for (const slug of readdirSync(clientsDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && d.name !== "_template")
  .map((d) => d.name)) {
  const expected = bySlug.get(slug);
  if (!expected) {
    errors.push(
      `clients/${slug}/ has no row in account-map.json.\n     ` +
        `${DIM}Add it to the map (then scaffold-client.ts can generate it), or delete the folder.${RESET}`,
    );
    continue;
  }
  const configDir = join(clientsDir, slug, "configs");
  if (!existsSync(configDir)) continue;

  for (const f of readdirSync(configDir).filter((f) => f.endsWith(".json"))) {
    const rel = `clients/${slug}/configs/${f}`;
    let cfg: Record<string, unknown>;
    try {
      cfg = JSON.parse(readFileSync(join(configDir, f), "utf8"));
    } catch (e) {
      errors.push(`${rel} is not valid JSON: ${(e as Error).message}`);
      continue;
    }
    const id = cfg.cruva_shop_id;
    if (id === undefined || id === null) continue; // not every config carries one
    checked++;

    if (typeof id !== "string" || !SHOP_ID.test(id)) {
      errors.push(`${rel}: cruva_shop_id "${String(id)}" is not a 24-hex-character Cruva shop id.`);
    } else if (!byId.has(id)) {
      errors.push(
        `${rel}: shop id ${id} is NOT in clients/account-map.json.\n     ` +
          `${DIM}A key can read shops outside this roster and the call still returns 200 — that is exactly the failure this check exists to stop.${RESET}`,
      );
    } else if (byId.get(id)!.slug !== slug) {
      errors.push(
        `${rel}: shop id ${id} belongs to ${byId.get(id)!.display_name} (clients/${byId.get(id)!.slug}), not to ${expected.display_name}.`,
      );
    }
  }
}

console.log(`\nShop allowlist — ${rows.length} client(s) in clients/account-map.json`);
console.log(`${DIM}${checked} config shop id(s) checked. A key is account-scoped; the shop id is the only thing choosing whose data you read.${RESET}\n`);

if (errors.length === 0) {
  console.log(`${GREEN}OK${RESET} — every config points at a shop on this roster.`);
  process.exit(0);
}
for (const e of errors) console.log(`${RED}✗${RESET} ${e}`);
console.log(`\n${RED}${errors.length} shop error(s).${RESET} See clients/README.md.`);
process.exit(1);
