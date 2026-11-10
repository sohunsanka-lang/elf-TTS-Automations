/**
 * Product photos for the deck's product board.
 *
 * Cruva carries no product image (checked 2026-11-10: /timeseries/products rows, the connector's
 * search_brand_products and search_marketplace_products, inline and CSV, have no image field). The
 * photo comes from the product's public TikTok Shop page (og:image, an 800x800 product cover), the
 * same source /creative-brief uses. It is fetched ONCE per product by product-images.ts and kept in
 * the client's folder (config `product_images`), so the weekly run reads files from disk and makes
 * no TikTok request. An id with no file shows "Photo unavailable" and is named in the run log.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const pdpUrl = (id: string): string => `https://shop.tiktok.com/view/product/${id}`;

const MAX_IMAGE_BYTES = 3_000_000;
const MIN_IMAGE_BYTES = 5_000;
const EXT = ["webp", "jpg", "png"] as const;
type Ext = (typeof EXT)[number];
const MIME: Record<Ext, string> = { webp: "image/webp", jpg: "image/jpeg", png: "image/png" };

/** The og:image URL in a product page, HTML entities decoded. Null when the page has none. */
export function ogImage(html: string): string | null {
  const tag = /<meta[^>]+property=["']og:image["'][^>]*>/i.exec(html)?.[0] ?? /<meta[^>]+content=["'][^"']+["'][^>]+property=["']og:image["'][^>]*>/i.exec(html)?.[0];
  const url = tag ? /content=["']([^"']+)["']/i.exec(tag)?.[1] : undefined;
  if (!url) return null;
  const decoded = url.replaceAll("&amp;", "&").replaceAll("&#x2F;", "/").replaceAll("&#47;", "/");
  return /^https:\/\//.test(decoded) ? decoded : null;
}

/** The image format from its first bytes; null when the bytes are not a webp, jpeg or png. */
export function imageKind(b: Uint8Array): Ext | null {
  if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "webp";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  return null;
}

/** The saved photo for a product, if any. */
export function productImageFile(dir: string, id: string): string | null {
  for (const e of EXT) {
    const p = join(dir, `${id}.${e}`);
    if (existsSync(p)) return p;
  }
  return null;
}

/** The saved photo as an inline data URI (decks are one self-contained file), or undefined. */
export function productImageUri(dir: string | null, id: string): string | undefined {
  if (!dir) return undefined;
  const p = productImageFile(dir, id);
  if (!p) return undefined;
  const ext = p.slice(p.lastIndexOf(".") + 1) as Ext;
  return `data:${MIME[ext]};base64,${readFileSync(p).toString("base64")}`;
}

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36";

/** Fetch one product's page, then its og:image, check it is an image and save it. Never throws. */
export async function fetchProductImage(id: string, dir: string, fetcher: typeof fetch = fetch): Promise<{ ok: boolean; file?: string; note: string }> {
  if (!/^\d{8,}$/.test(id)) return { ok: false, note: `bad product id ${id}` };
  try {
    const page = await fetcher(pdpUrl(id), { headers: { "user-agent": UA, accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(30_000) });
    if (!page.ok) return { ok: false, note: `product page HTTP ${page.status}` };
    const img = ogImage(await page.text());
    if (!img) return { ok: false, note: "product page has no og:image" };
    const res = await fetcher(img, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) return { ok: false, note: `image HTTP ${res.status}` };
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length < MIN_IMAGE_BYTES || buf.length > MAX_IMAGE_BYTES) return { ok: false, note: `image is ${buf.length} bytes, not a plausible product photo` };
    const kind = imageKind(buf);
    if (!kind) return { ok: false, note: "downloaded file is not a webp, jpeg or png" };
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${id}.${kind}`);
    writeFileSync(file, buf);
    return { ok: true, file, note: `${kind}, ${Math.round(buf.length / 1024)} KB` };
  } catch (e) {
    return { ok: false, note: `fetch failed: ${(e as Error).message}` };
  }
}
