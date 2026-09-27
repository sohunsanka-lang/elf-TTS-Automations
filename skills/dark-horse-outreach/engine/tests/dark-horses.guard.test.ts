/**
 * Behavioural tests for resolveCredentials' shop-id resolution.
 *
 * The bug this pins: `(r.body as {data?: …})?.data ?? []` silently produced an
 * empty shop list on a reshaped envelope, and a renamed `shop_id` resolved to
 * the empty string — after which every later call ran with a blank x-shop-id
 * and returned 200s scoped to nothing. Both failures were invisible.
 *
 * resolveCredentials calls http() without a fetcher argument, so it uses global
 * fetch; these tests stub it and restore afterwards.
 */

import { test, expect, describe, afterEach } from "bun:test";
import { resolveCredentials } from "../lib/dark-horses.ts";
import { SchemaDriftError } from "../lib/api-guard.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function stub(body: unknown) {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })) as unknown as typeof fetch;
}

describe("resolveCredentials", () => {
  test("an explicit shopId short-circuits without any call", async () => {
    const creds = await resolveCredentials("k", "explicit-shop");
    expect(creds.shopId).toBe("explicit-shop");
  });

  test("resolves the active shop from a well-formed response", async () => {
    stub({ data: [{ shop_id: "s1", shop_name: "Shop One", is_active: true }] });
    const creds = await resolveCredentials("k");
    expect(creds.shopId).toBe("s1");
  });

  test("THROWS when the `data` key is absent (envelope reshaped)", async () => {
    stub({ shops: [{ shop_id: "s1" }] });
    await expect(resolveCredentials("k")).rejects.toThrow(SchemaDriftError);
  });

  test("THROWS when shop_id is renamed — never resolves to a blank x-shop-id", async () => {
    stub({ data: [{ shopId: "s1", shop_name: "Shop One" }] });
    await expect(resolveCredentials("k")).rejects.toThrow(/shop_id/);
  });

  test("an empty `data` array is a real answer and keeps its own error", async () => {
    // A key with no shops is different from a reshaped envelope, and the two
    // need different fixes — so this must NOT surface as schema drift.
    stub({ data: [] });
    await expect(resolveCredentials("k")).rejects.toThrow(/returned no shops/);
  });

  test("a missing API key fails before any network call", async () => {
    await expect(resolveCredentials("")).rejects.toThrow(/no Cruva API key/);
  });
});
