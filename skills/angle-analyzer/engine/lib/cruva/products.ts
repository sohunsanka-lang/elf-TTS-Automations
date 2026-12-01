/**
 * Product id → name for the window, from `POST /timeseries/products`. Vendored from
 * CSC-TTS-Automations `lib/cruva/endpoints.ts` `productsInWindow` (main 2ee6b48), with its
 * paging helper replaced by the shared ranked reader. This route wants `search_params.date_range`, not a top-level one.
 */

import { post, type CruvaConfig } from "./client.ts";
import { requireRowKeys, SchemaDriftError } from "./guard.ts";
import { readRanked } from "./paging.ts";

export interface ProductRow {
  product_id: string;
  product_name: string;
  total_gmv: number;
}

/**
 * The window's products, ranked by GMV and read from the top (paging.ts). The route gives no count
 * and no band filter (probed 2026-12-01), so it is read 1,000 rows a request and stopped at `cap`.
 */
export async function productsInWindow(cfg: CruvaConfig, window: { from: string; to: string }, opts: { cap?: number } = {}): Promise<ProductRow[]> {
  const search_params = { date_range: window, sort_by: "total_gmv", sort_direction: "DESC" };
  const { rows, report } = await readRanked<Record<string, unknown>>("/timeseries/products", {
    maxRows: opts.cap ?? 2000,
    pauseMs: 350,
    async page(page, pageSize) {
      const json = await post<any>(cfg, "/timeseries/products", { search_params, page_number: page, page_size: pageSize });
      const batch = json?.data;
      if (!Array.isArray(batch)) throw new SchemaDriftError(`/timeseries/products page ${page}`, ["<rows array>"], Object.keys(json ?? {}));
      return batch;
    },
  });
  if (report.deep) console.warn(`  WARNING ranked read past a slice (no count or band on this endpoint): ${report.deep}`);
  return requireRowKeys(rows, ["product_id", "product_name", "total_gmv"], "/timeseries/products row") as unknown as ProductRow[];
}
