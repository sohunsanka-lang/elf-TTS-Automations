/**
 * "What's working" patterns from Cruva's own content analysis (hooks, selling points, tone,
 * lighting, how the product is integrated, face on camera, product in the first 3 seconds,
 * on-screen text, product screen time). Pure functions, no network.
 *
 * Method, identical for ad creatives and organic affiliate videos:
 *   1. Keep the cohort's videos Cruva has analysed (it analyses top earners first, so coverage
 *      is partial and is always reported).
 *   2. Rank them on the cohort's metric (ad ROI for creatives, GMV to date for affiliates) and
 *      split into a top half ("winners") and a bottom half ("others").
 *   3. Report where the winners differ: each categorical field's most common value among winners
 *      with its share in both halves (ordered by the gap), the yes/no traits' rates, the median product screen time, and the winners'
 *      highest-scored hooks and selling points, quoted as Cruva recorded them.
 * Fewer than MIN_ANALYSED analysed videos → `enough: false`, and the report says so.
 *
 * compute.py (the cloud routine's Python port) mirrors this file; the parity test holds them equal.
 */

import type { VideoAnalysis } from "./video-history.ts";

export const MIN_ANALYSED = 6;

export interface PatternInput {
  handle: string;
  url: string;
  /** The ranking metric: ad ROI for creatives, GMV to date for affiliate videos. */
  metric: number;
  an?: VideoAnalysis;
}

export interface PatternBlock {
  total: number;
  analysed: number;
  winnersN: number;
  othersN: number;
  enough: boolean;
  attrs: { label: string; value: string; win: number; other: number }[];
  flags: { label: string; win: number | null; other: number | null }[];
  screenSec: { win: number | null; other: number | null };
  hooks: { hook: string; score: number; handle: string; url: string }[];
  points: { point: string; score: number; handle: string }[];
}

const CATEGORICAL: { key: "tone" | "lighting" | "integration"; label: string }[] = [
  { key: "integration", label: "Product shown as" },
  { key: "tone", label: "Tone" },
  { key: "lighting", label: "Lighting" },
];

const FLAGS: { key: "productIn3s" | "faceVisible" | "onScreenText"; label: string }[] = [
  { key: "productIn3s", label: "Product on screen in the first 3 seconds" },
  { key: "faceVisible", label: "Creator's face on camera" },
  { key: "onScreenText", label: "On-screen text" },
];

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

function rate(group: VideoAnalysis[], key: (typeof FLAGS)[number]["key"]): number | null {
  const known = group.map((a) => a[key]).filter((v): v is boolean => v !== null && v !== undefined);
  return known.length ? known.filter(Boolean).length / known.length : null;
}

export function comparePatterns(rows: PatternInput[]): PatternBlock {
  const analysed = rows
    .filter((r) => r.an)
    .sort((a, b) => b.metric - a.metric || (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));
  const cut = Math.ceil(analysed.length / 2);
  const winners = analysed.slice(0, cut);
  const others = analysed.slice(cut);
  const W = winners.map((r) => r.an!);
  const O = others.map((r) => r.an!);
  const block: PatternBlock = {
    total: rows.length, analysed: analysed.length, winnersN: winners.length, othersN: others.length,
    enough: analysed.length >= MIN_ANALYSED,
    attrs: [], flags: [], screenSec: { win: null, other: null }, hooks: [], points: [],
  };
  if (!block.enough) return block;

  // Categorical: each field's most common winner value (ties: bigger gap, then name), fields ordered by gap.
  const picks: PatternBlock["attrs"] = [];
  for (const { key, label } of CATEGORICAL) {
    const wv = W.map((a) => a[key]).filter((v): v is string => !!v);
    const ov = O.map((a) => a[key]).filter((v): v is string => !!v);
    if (!wv.length) continue;
    const values = [...new Set(wv)].sort();
    let best: PatternBlock["attrs"][number] | null = null;
    for (const v of values) {
      const win = wv.filter((x) => x === v).length / wv.length;
      const other = ov.length ? ov.filter((x) => x === v).length / ov.length : 0;
      if (!best || win > best.win || (win === best.win && win - other > best.win - best.other)) best = { label, value: v, win, other };
    }
    if (best) picks.push(best);
  }
  block.attrs = picks
    .sort((a, b) => b.win - b.other - (a.win - a.other) || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0))
    .slice(0, 3);

  block.flags = FLAGS.map(({ key, label }) => ({ label, win: rate(W, key), other: rate(O, key) }));
  block.screenSec = {
    win: median(W.map((a) => a.productScreenSec).filter((v): v is number => v !== null)),
    other: median(O.map((a) => a.productScreenSec).filter((v): v is number => v !== null)),
  };

  const seenH = new Set<string>();
  block.hooks = winners
    .flatMap((r) => r.an!.hooks.map((h) => ({ hook: h.hook, score: h.score, handle: r.handle, url: r.url, metric: r.metric })))
    .sort((a, b) => b.score - a.score || b.metric - a.metric || (a.hook < b.hook ? -1 : a.hook > b.hook ? 1 : 0))
    .filter((h) => (seenH.has(h.hook.toLowerCase()) ? false : (seenH.add(h.hook.toLowerCase()), true)))
    .slice(0, 3)
    .map(({ hook, score, handle, url }) => ({ hook, score, handle, url }));

  const seenP = new Set<string>();
  block.points = winners
    .flatMap((r) => r.an!.sellingPoints.map((p) => ({ point: p.point, score: p.score, handle: r.handle, metric: r.metric })))
    .sort((a, b) => b.score - a.score || b.metric - a.metric || (a.point < b.point ? -1 : a.point > b.point ? 1 : 0))
    .filter((p) => (seenP.has(p.point.toLowerCase()) ? false : (seenP.add(p.point.toLowerCase()), true)))
    .slice(0, 3)
    .map(({ point, score, handle }) => ({ point, score, handle }));
  return block;
}
