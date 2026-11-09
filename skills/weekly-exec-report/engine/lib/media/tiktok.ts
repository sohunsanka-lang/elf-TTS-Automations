/**
 * TikTok video URL helpers. Nothing here calls TikTok.
 *
 * The report does NOT use TikTok's oEmbed, Embed Player or video pages to check availability or get
 * covers: oEmbed answers 200 for removed videos and has no thumbnail, the player rate-limits (429)
 * and reports SERVER_ERROR for every video under load, and page scraping is undocumented. The tested
 * evidence is in reference/tiktok/video-media-notes.md. Availability and frames come from the Cruva
 * download tool via media.ts.
 */

/** The numeric video id from any TikTok video URL. */
export const videoIdOf = (url: string): string | null => /\/video\/(\d{8,})/.exec(url)?.[1] ?? null;

/** Cruva's history rows carry bare tiktok.com links; www.tiktok.com is the canonical host (oEmbed 400s on the bare one). */
export const canonicalUrl = (url: string): string => url.replace(/^https?:\/\/(?:www\.|m\.)?tiktok\.com\//, "https://www.tiktok.com/");
