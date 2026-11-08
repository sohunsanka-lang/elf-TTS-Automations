/**
 * Product id → name for the window, from `POST /timeseries/products`. Vendored from
 * CSC-TTS-Automations `lib/cruva/endpoints.ts` `productsInWindow` (main 2ee6b48), with its
 * paging helper inlined. This route wants `search_params.date_range`, not a top-level one.
 */

import { post, type CruvaConfig } from "./client.ts";
import { requireRowKeys, SchemaDriftError } from "./guard.ts";

export interface ProductRow {
  product_id: string;
  product_name: string;
  total_gmv: number;
}

export async function productsInWindow(cfg: CruvaConfig, window: { from: string; to: string }, opts: { pageSize?: number; cap?: number } = {}): Promise<ProductRow[]> {
  const pageSize = opts.pageSize ?? 100;
  const cap = opts.cap ?? 2000;
  const search_params = { date_range: window, sort_by: "total_gmv", sort_direction: "DESC" };
  const rows: Record<string, unknown>[] = [];
  for (let page = 1; page <= 500; page++) {
    const json = await post<any>(cfg, "/timeseries/products", { search_params, page_number: page, page_size: pageSize });
    const batch = json?.data;
    if (!Array.isArray(batch)) throw new SchemaDriftError(`/timeseries/products page ${page}`, ["<rows array>"], Object.keys(json ?? {}));
    rows.push(...batch);
    if (batch.length < pageSize || rows.length >= cap) break;
    await new Promise((r) => setTimeout(r, 350));
  }
  return requireRowKeys(rows.slice(0, cap), ["product_id", "product_name", "total_gmv"], "/timeseries/products row") as unknown as ProductRow[];
}
