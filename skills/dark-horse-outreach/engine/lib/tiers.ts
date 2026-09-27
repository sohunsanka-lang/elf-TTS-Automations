/**
 * tiers: follower-size bands for DM drafting.
 *
 * Thresholds match the library competitor-scout observations() follower mix
 * exactly: micro <10K, mid 10K to <100K, big >=100K. A creator with an unknown
 * (0) follower count lands in micro, the conservative default for tone.
 */

export type Tier = "micro" | "mid" | "big";

export const TIER_ORDER: readonly Tier[] = ["micro", "mid", "big"] as const;

export const TIER_BOUNDS = { midFrom: 10_000, bigFrom: 100_000 } as const;

export const TIER_LABEL: Record<Tier, string> = {
  micro: "Micro (under 10K followers)",
  mid: "Mid (10K to 100K followers)",
  big: "Big (100K+ followers)",
};

export function tierOf(followers: number): Tier {
  if (!Number.isFinite(followers) || followers < TIER_BOUNDS.midFrom) return "micro";
  if (followers < TIER_BOUNDS.bigFrom) return "mid";
  return "big";
}

/** Group rows by tier, preserving the input order inside each tier. */
export function groupByTier<T extends { follower_cnt: number }>(rows: T[]): Record<Tier, T[]> {
  const out: Record<Tier, T[]> = { micro: [], mid: [], big: [] };
  for (const r of rows) out[tierOf(r.follower_cnt)].push(r);
  return out;
}
