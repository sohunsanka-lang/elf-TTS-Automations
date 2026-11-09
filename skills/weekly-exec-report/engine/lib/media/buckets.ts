/**
 * Video buckets: which videos the deck shows, and which of them are still available on TikTok.
 *
 * The engine ranks candidates per bucket (facts.videoBuckets). Availability comes from ONE source,
 * the Cruva connector tool `get_video_download_url`, called by the agent per video (media.ts next /
 * fetch / mark). A URL back = available (the MP4 also gives the frames); "No download URL found" =
 * private, deleted or region-blocked. Evidence for that choice: reference/tiktok/video-media-notes.md.
 *
 * Each bucket shows its top N AVAILABLE groups: walk the ranked groups, take each group's first
 * available video, skip a group whose videos are all unavailable (or that failed MAX_FAILS_PER_GROUP times). Nothing here calls the network.
 */

export interface VideoRef {
  id: string;
  handle: string;
  url: string;
  gmv: number;
  views: number;
  posted: string;
  product: string;
  hook: string | null;
  overview: string | null;
  /** Cruva's top selling points for this video, best first. */
  points: string[];
}

/** One ranked slot in a bucket: a video (newW, l30), a creator, a product, an ad creative or a competitor video. */
export interface Group {
  key: string;
  /** Ranking facts for the slide (creator GMV, product GMV, ad spend...). Numbers from the engine only. */
  meta: Record<string, string | number | null>;
  /** That group's candidate videos, best first. */
  videos: VideoRef[];
}

export type BucketKey = "newW" | "l30" | "creators" | "products" | "ads" | "competitors";
export type Buckets = Partial<Record<BucketKey, Group[]>>;

/**
 * Failed checks (unavailable or error) a group may use before the bucket moves to the next group.
 * A creator whose account went private fails on every video; without a cap one creator would eat the
 * whole round (seen 2026-11-09: @rileyknowsdeals, 3 of 3 videos "No download URL found").
 */
export const MAX_FAILS_PER_GROUP = 2;

/** How many available groups each bucket shows. */
export const NEED: Record<BucketKey, number> = { newW: 3, l30: 3, creators: 3, products: 3, ads: 3, competitors: 2 };

export type MediaStatus = "available" | "unavailable" | "error";
export interface MediaEntry {
  status: MediaStatus;
  /** Frame files relative to the data dir: [opening frame, mid-video frame]. Empty when ffmpeg was missing. */
  frames: string[];
  checkedAt: string;
  note?: string;
}
/** media.json: video id -> what the download tool said, and the frames cut from the MP4. */
export type MediaLedger = Record<string, MediaEntry>;

export interface Pick {
  group: Group;
  video: VideoRef;
  /** Rank of the group in its bucket, 1-based (so a slide can say "#2 new video" honestly). */
  rank: number;
}

/**
 * Walk one bucket. `picks` = groups whose chosen video is confirmed available. `needed` = unchecked
 * videos that must be checked before the bucket is settled (each counted optimistically, so a round
 * asks for no more than it could use). An `error` counts as not available: never guessed either way.
 */
export function walkBucket(groups: Group[], need: number, ledger: MediaLedger): { picks: Pick[]; needed: VideoRef[] } {
  const picks: Pick[] = [];
  const needed: VideoRef[] = [];
  for (const [i, g] of groups.entries()) {
    if (picks.length + needed.length >= need) break;
    let fails = 0;
    for (const v of g.videos) {
      const st = ledger[v.id]?.status;
      if (st === "unavailable" || st === "error") {
        if (++fails >= MAX_FAILS_PER_GROUP) break;
        continue;
      }
      if (st === "available") picks.push({ group: g, video: v, rank: i + 1 });
      else needed.push(v);
      break;
    }
  }
  return { picks, needed };
}

/** Every unchecked video any bucket still needs, deduped, in bucket order. */
export function nextToCheck(buckets: Buckets, ledger: MediaLedger): Array<VideoRef & { buckets: BucketKey[] }> {
  const out = new Map<string, VideoRef & { buckets: BucketKey[] }>();
  for (const k of Object.keys(NEED) as BucketKey[]) {
    for (const v of walkBucket(buckets[k] ?? [], NEED[k], ledger).needed) {
      const have = out.get(v.id);
      if (have) have.buckets.push(k);
      else out.set(v.id, { ...v, buckets: [k] });
    }
  }
  return [...out.values()];
}

export interface Resolved {
  picks: Record<BucketKey, Pick[]>;
  /** Videos still unchecked that a bucket needs. Non-zero means the media step did not finish. */
  unresolved: number;
}

/**
 * Settle every bucket against the ledger. With `checkAvailability` off (config video_media:false),
 * an unchecked video is taken as shown, without frames; the deck then says nothing was checked.
 */
export function resolveBuckets(buckets: Buckets, ledger: MediaLedger, checkAvailability = true): Resolved {
  const picks = {} as Record<BucketKey, Pick[]>;
  let unresolved = 0;
  for (const k of Object.keys(NEED) as BucketKey[]) {
    const groups = buckets[k] ?? [];
    if (!checkAvailability) {
      picks[k] = groups.slice(0, NEED[k]).filter((g) => g.videos.length).map((g, i) => ({ group: g, video: g.videos[0]!, rank: i + 1 }));
      continue;
    }
    const w = walkBucket(groups, NEED[k], ledger);
    picks[k] = w.picks;
    unresolved += w.needed.length;
  }
  return { picks, unresolved };
}
