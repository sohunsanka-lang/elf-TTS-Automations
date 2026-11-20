/**
 * Pure formatting helpers and the two agent-written file shapes, shared by the Slack-thread renderer
 * (weekly-exec-report.ts) and the deck (deck.ts). No I/O and no Cruva calls, so the cloud deck path
 * loads this without any REST code.
 */
import { displayCohorts, type Win, type CohortRow } from "./lib/cruva/retention.ts";
import type { PatternBlock } from "./lib/cruva/patterns.ts";

// ─── formatting ───────────────────────────────────────────────────────────── //

export const usd = (n: number | null | undefined, cents = false) =>
  n == null || !Number.isFinite(n) ? "unavailable" : "$" + n.toLocaleString("en-US", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
export const int = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "unavailable" : Math.round(n).toLocaleString("en-US"));
export const pct = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "unavailable" : `${n.toFixed(1)}%`);
export const signed = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "n/a" : `${n >= 0 ? "+" : ""}${n.toFixed(1)}%`);
export const md = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
export const span = (w: Win) => (w.from.slice(0, 7) === w.to.slice(0, 7) ? `${md(w.from)}-${Number(w.to.slice(8))}` : `${md(w.from)}-${md(w.to)}`);
/** Listing titles run 200 characters; keep the part before the first comma, capped at 60. */
export const shortName = (n: string) => {
  const head = n.split(/,| - | \| /)[0]!.trim();
  return head.length > 60 ? head.slice(0, 57).trimEnd() + "..." : head;
};
export const monthName = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

/** isOwn marks the client's own rows in the marketplace pull (brand_id equals tiktok_brand_id in the config). */
export interface Trending {
  query: string;
  window: Win;
  products: { name: string; brand: string; gmv: number; units?: number; videos?: number; isOwn: boolean }[];
  competitorVideos?: { brand: string; handle: string; gmv?: number; views?: number; hook?: string | null; url: string }[];
  note?: string;
}
export interface Insights {
  hookClusters?: string;
  takeaways?: string;
  /** One or two sentences each: what the winning pattern means for the next creator brief. */
  workingAds?: string;
  workingAffiliates?: string;
  /** One entry per deck spotlight, in order: two "why this works" cards each. */
  spotlights?: { why: { title: string; body: string }[]; brief?: string }[];
  /** One sentence under the products slide. */
  productTakeaway?: string;
  /** Paid slide title when the agent re-checked GMV Max after the pull (e.g. spend still $0 to the run day); under 70 characters. */
  paidTitle?: string;
  /** At-a-glance page: the headline figure, a short read, up to four tagged decisions. */
  glance?: { figure: string; figureLabel: string; read: string; actions: { tag: string; title: string; body: string }[] };
  /** Category context: the divider lead, up to two tagged actions under the peer table, and one caption per peer video (by video id). */
  category?: { lead?: string; actions?: { tag: string; title: string; body: string }[]; captions?: Record<string, string> };
  /** The closing action list, 3 to 5 rows. Owner is left as a placeholder for the account team to fill. */
  actions?: { action: string; detail?: string; owner: string; due: string }[];
  /** Numbers the agent used that are not in the pulled data (a Cruva MCP re-check after the pull), each with where it came from. check-numbers.ts accepts only these. */
  checked?: { value: string; source: string }[];
}

/** Cohort rows to show: settled plus still-filling cohorts. Facts without the full cohort list fall back to the settled ones. */
export const shownCohorts = (f: { cohorts?: CohortRow[]; settled: CohortRow[] }): CohortRow[] =>
  f.cohorts?.length ? displayCohorts(f.cohorts) : f.settled;
/** One cohort cell: a finished month as a share, a month still running as "x% so far", a month not reached as "-". */
export const cohortCell = (c: CohortRow, kind: "posted" | "earned", k: number): string => {
  const v = c[kind][k];
  if (v === undefined || v === null) return "-";
  return c.partial.includes(k) ? `${pct(v)} so far` : pct(v);
};

/** Cohorts whose month 1 is finished (a share, not "so far"), oldest first. */
const m1Settled = (rows: CohortRow[]): CohortRow[] => rows.filter((c) => c.posted[1] != null && !c.partial.includes(1));

/**
 * The retention direction sentence, shared by the Slack renderer and the deck. It reads the cohorts the
 * slide shows (pass the same rows), on month-1 posting only where month 1 is finished, and names the months
 * so the sentence can be checked against the table beside it.
 */
export function retentionRead(rows: CohortRow[]): string {
  const r = m1Settled(rows);
  if (r.length < 2) return "not enough finished cohorts to call a direction";
  const list = r.map((c) => `${monthName(c.cohort)} ${pct(c.posted[1])}`).join(", ");
  const up = r.every((c, i) => i === 0 || (c.posted[1] ?? 0) >= (r[i - 1]!.posted[1] ?? 0));
  const down = r.every((c, i) => i === 0 || (c.posted[1] ?? 0) <= (r[i - 1]!.posted[1] ?? 0));
  return up
    ? `improving: the share posting again in month 1 rose with each newer cohort (${list})`
    : down
      ? `declining: the share posting again in month 1 fell with each newer cohort (${list})`
      : `mixed: the share posting again in month 1 moved both ways across cohorts (${list})`;
}

/** The retention slide title: led by what its chart and table show, active creators this week against last week. */
export function retentionTitle(rw: { active: number; activePrevious: number; retained: number }): string {
  const p = rw.activePrevious ? ((rw.active - rw.activePrevious) / rw.activePrevious) * 100 : null;
  const move = p == null ? "" : Math.abs(p) < 0.05 ? ", flat on the prior week" : `, ${p > 0 ? "up" : "down"} ${Math.abs(p).toFixed(1)}% on the prior week`;
  return `${int(rw.active)} active creators${move}; ${int(rw.retained)} also posted last week`;
}

/** One line under the cohort table: the newest finished month-1 share against the one before, by name; a still-filling cohort is called that. */
export function cohortRead(rows: CohortRow[]): string | undefined {
  const r = m1Settled(rows);
  const last = r.at(-1), prev = r.at(-2);
  const filling = rows.filter((c) => c.partial.includes(1) && c.posted[1] != null).at(-1);
  const tail = filling ? ` ${monthName(filling.cohort)} is still in month 1 (${pct(filling.posted[1])} so far).` : "";
  if (!last || !prev) return tail.trim() || undefined;
  const a = last.posted[1]!, b = prev.posted[1]!;
  const verb = Math.abs(a - b) < 0.05 ? "level with" : a > b ? "up from" : "down from";
  return `Posted again in month 1: ${pct(a)} of the ${monthName(last.cohort)} cohort, ${verb} ${pct(b)} for ${monthName(prev.cohort)}.${tail}`;
}


// ─── what's working: the three winning traits ─────────────────────────────── //

export const WINNING_TRAITS = 3;

export interface WinningTrait {
  kind: "attr" | "flag" | "screen";
  label: string;
  /** Categorical value ("demo"), for kind "attr" only. */
  value?: string;
  /** Share of top performers with the trait, 0..1; null for screen time, which is a median. */
  win: number | null;
  /** Median seconds the product is on screen among top performers, for kind "screen" only. */
  sec?: number;
}

/**
 * Exactly WINNING_TRAITS traits per block (fewer only when Cruva returned fewer), so the ads and
 * affiliates slides always carry the same number of bubbles. Order: traits top performers show more
 * often than the other analysed videos (by share of top performers, then by the gap; the product
 * screen time, a median with no share, after them), then the traits most common among top performers.
 * A trait no top performer has is never shown.
 */
export function winningTraits(b: PatternBlock): WinningTrait[] {
  type C = WinningTrait & { lead: boolean; gap: number };
  const shares: C[] = [
    ...b.attrs.map((a): C => ({ kind: "attr", label: a.label, value: a.value, win: a.win, lead: a.win > a.other, gap: a.win - a.other })),
    ...b.flags
      .filter((x): x is { label: string; win: number; other: number | null } => x.win != null)
      .map((x): C => ({ kind: "flag", label: x.label, win: x.win, lead: x.other == null || x.win > x.other, gap: x.win - (x.other ?? 0) })),
  ]
    .filter((c) => c.win! > 0)
    .sort((a, b) => b.win! - a.win! || b.gap - a.gap || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
  const ss = b.screenSec;
  const screen: C[] = ss.win != null ? [{ kind: "screen", label: "Product on screen", win: null, sec: ss.win, lead: ss.other == null || ss.win > ss.other, gap: 0 }] : [];
  const ordered = [...shares.filter((c) => c.lead), ...screen.filter((c) => c.lead), ...shares.filter((c) => !c.lead), ...screen.filter((c) => !c.lead)];
  return ordered.slice(0, WINNING_TRAITS).map(({ lead: _l, gap: _g, ...t }) => t);
}
