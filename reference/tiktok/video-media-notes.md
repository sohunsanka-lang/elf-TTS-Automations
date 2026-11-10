# Video media and product photos: which source, and why (tested 2026-11-09, photos 2026-11-10)

The weekly deck needs two things per shown video: is it still public, and a frame to show. Every
source below was called with the exact request shown, on 2026-11-09. Re-test before switching sources.

Test videos:
- `7702402635566976286` (@gghb474, Naturium): public.
- `7567940517485382942`: removed (TikTok page statusCode 10204).
- `7595380362486877454`: not viewable (statusCode 10222).
- `6718335390845095173` (@scout2015): the example video in TikTok's own docs.

| Source | Request | Result | Used? |
|---|---|---|---|
| TikTok oEmbed (documented; docs say "Embed Videos will be deprecated soon", no date) | `GET https://www.tiktok.com/oembed?url=https://www.tiktok.com/@scout2015/video/6718335390845095173` | 200. Fields: `version, type, width, height, html, provider_url, provider_name, embed_product_id, embed_type`. No thumbnail, title or author. | No |
| oEmbed, removed and 10222 videos | same shape | 200 for both. It cannot tell a removed video from a live one. A bare `tiktok.com` host returns 400. | No |
| TikTok Embed Player (documented) | `https://www.tiktok.com/player/v1/<id>` in headless Chrome, listening for `onPlayerError` (codes 1001, 2001, 3001, 3002) | No thumbnail in the docs. After a few hundred loads its data call returned 429, and every video, public or not, reported 2001 SERVER_ERROR. | No |
| TikTok video page | `GET https://www.tiktok.com/@h/video/<id>`, `__UNIVERSAL_DATA_FOR_REHYDRATION__` statusCode | Worked on 158 old Naturium videos (140 live, 16 with 10204, 2 with 10222), but the field is undocumented and scraping likely set off the 429 above. | No (removed 2026-11-09) |
| Cruva REST `POST /timeseries/videos` | documented body | Rows carry `video_link`, but no cover, thumbnail or status field. | Links only |
| Cruva REST download guesses (`/videos/download` and 7 variants, GET and POST) | | All 404. | No |
| **Cruva connector `get_video_download_url`** | `{shop_id:"6adba19eb9636dd660d577b0", url:"https://www.tiktok.com/@gghb474/video/7702402635566976286"}` | Presigned `https://uptikdownloads.s3.amazonaws.com/videos/<id>.mp4?...` (expires in 1 hour). Download: 200, 2.9 MB, h264 720x1280, 22.8 s. | **Yes** |
| same tool, removed and 10222 videos | `{shop_id, video_id, handle}` | Both: `API error 404: No download URL found for this video. It may be private, deleted, or unavailable in this region.` | **Yes** (unavailable) |
| same tool, a video from outside the shop (@scout2015) | | Returns a link. Competitor videos can be checked too. | Yes |
| ffmpeg on the downloaded MP4 | `ffmpeg -ss 0.5 -i v.mp4 -frames:v 1 -vf scale=540:-2 -q:v 4 a.jpg` | A clean frame with no player chrome or watermark. Playwright's bundled ffmpeg cannot decode h264 ("Invalid data found when processing input"); the system ffmpeg can. | Yes |

## Rules that follow

- Availability comes only from `get_video_download_url`. A link back means available. Only the text
  "No download URL found" means unavailable. Anything else is an `error`, never guessed either way.
- Only the videos a slide would show are checked (top 3 per section, 2 competitor videos), about
  12 to 16 calls a week, one at a time.
- The tool is connector-only, so the agent makes the calls and `engine/media.ts` records them.

## Product photos (tested 2026-11-10)

| Source | Request | Result | Used? |
|---|---|---|---|
| Cruva REST `POST /timeseries/products` | documented body, Naturium W | Rows carry name, price, GMV splits, units, GMV Max fields. No image field. | Figures only |
| Cruva connector `search_brand_products` (catalog and CSV) | `{shop_id, search:"Glow Getter Bundle"}` | Columns `product_id, product_name, status, is_open_plan, price, units_sold, stock`. No image. | No |
| Cruva connector `search_marketplace_products` (inline and CSV) | `{search:"Glow Getter"}` | Columns `product_id, product_name, price_value, creator_count, shop_name, gmv, units_sold, views, video_count, brand_id`. No image. | No |
| Brand store `naturium.com/products.json` | `GET ?limit=250` | 200, 134 products, 2000x2000 photos. Titles differ from the TikTok listings (bundles are named differently), so matching by name risks the wrong photo. | No |
| **TikTok Shop product page** | `GET https://shop.tiktok.com/view/product/<product_id>` (301 to the /us/pdp/ page), `og:image` | 200 for all 5 Naturium top products; an 800x800 webp product cover (`ttcdn-us.com`). Keyed by the same product id as Cruva, and the source /creative-brief already uses. Undocumented page, so it is fetched once per product by `product-images.ts` and the file is committed; weekly runs read files only. | **Yes** |

## Open questions for Cruva

- Can product rows (`/timeseries/products`) carry the product's image URL? That would replace the page fetch.

- Is there a REST route for the download URL, so the engine can call it without the agent?
- Can video rows carry a private or deleted flag?
- Are about 15 download calls per shop per week fine?
