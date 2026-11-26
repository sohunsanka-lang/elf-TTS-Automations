/**
 * Forecast model — the projection math, pure and network-free.
 *
 * pull.ts measures; this file decides what the measurements imply for the
 * forward months, and adapt-kit.ts turns the result into the page. Everything
 * here is a function of its arguments so it is unit-tested (tests/model.test.ts)
 * without a Cruva key.
 *
 * The model, in four parts:
 *
 *  1. GMV Max response. Daily shop GMV is fitted against daily GMV Max spend
 *     over the settled months: gmv/day = organic + k × spend/day. `k` is the
 *     shop GMV that has come with each extra ad dollar. It is a correlation,
 *     not a lift test, so it is only used to move GMV when the spend plan moves
 *     away from the current pace, and spend above the highest month in the fit
 *     earns k/2 (diminishing returns past the measured range).
 *
 *  2. Run-rate anchor. The current month is the month-to-date actual plus the
 *     remaining days at the trailing daily rate. Later months start from that
 *     same daily rate. A trailing compound rate is never applied to a single
 *     settled month, which is how one spike month used to become a trend.
 *
 *  3. Comps. Peer growth comps (scale-matched brands over the same windows) set
 *     the upside rate; the shop's own same-month-last-year comps set a seasonal
 *     index only once last year's month is past the shop's launch ramp.
 *
 *  4. Scenarios. Down = the lower quartile of the shop's own settled
 *     month-over-month changes; base = hold the run rate; up = the peer median
 *     change in the latest comp window. Derived rates are clamped to ±25%; a
 *     rate the account team sets in the config is used as given. A scenario
 *     moves each forward month j (1-based) by (1 + r)^j, spend effect included,
 *     so the page's sensitivity grid can reproduce every card. The booked part
 *     of the current month is identical in every scenario.
 */

export const RATE_CLAMP = 0.25;

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
export function quantile(xs: readonly number[], q: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}
export const medianOf = (xs: readonly number[]) => quantile(xs, 0.5);

// ── 1. GMV Max response ────────────────────────────────────────────────────

export interface SpendPoint {
  label: string;
  days: number;
  gross: number;
  adSpend: number;
  /** Ad-attributed revenue. Used only to cap k: shop GMV per ad dollar above the platform's own attributed ROAS is not credible. */
  adRevenue?: number;
}

export interface GmvMaxFit {
  /** Shop GMV per extra ad dollar. null when the fit is not usable (see `reason`). */
  k: number | null;
  /** GMV per day with zero spend, on the fitted line. */
  organicPerDay: number;
  r2: number;
  n: number;
  /** Highest daily spend in the fit window — the edge of the measured range. */
  maxSpendPerDay: number;
  /** Median ad-attributed ROAS across the window; the cap on k. */
  medianRoas: number | null;
  /** True when k was cut back to medianRoas. */
  capped: boolean;
  reason?: string;
}

export const MIN_FIT_MONTHS = 4;
export const MIN_FIT_R2 = 0.3;

export function fitGmvMax(points: readonly SpendPoint[]): GmvMaxFit {
  const pts = points.filter((p) => p.days > 0).map((p) => ({ x: p.adSpend / p.days, y: p.gross / p.days, p }));
  const n = pts.length;
  const roas = points.filter((p) => p.adSpend > 0 && p.adRevenue != null).map((p) => p.adRevenue! / p.adSpend);
  const medianRoas = medianOf(roas);
  const maxSpendPerDay = n ? Math.max(...pts.map((q) => q.x)) : 0;
  const base = { n, maxSpendPerDay, medianRoas, capped: false };
  const meanY = n ? pts.reduce((a, q) => a + q.y, 0) / n : 0;
  if (n < MIN_FIT_MONTHS) return { ...base, k: null, organicPerDay: meanY, r2: 0, reason: `only ${n} settled months; the fit needs ${MIN_FIT_MONTHS}` };
  const meanX = pts.reduce((a, q) => a + q.x, 0) / n;
  let sxx = 0, sxy = 0, syy = 0;
  for (const q of pts) {
    sxx += (q.x - meanX) ** 2;
    sxy += (q.x - meanX) * (q.y - meanY);
    syy += (q.y - meanY) ** 2;
  }
  if (sxx === 0) return { ...base, k: null, organicPerDay: meanY, r2: 0, reason: "ad spend did not vary across the settled months" };
  const kRaw = sxy / sxx;
  const r2 = syy > 0 ? (sxy * sxy) / (sxx * syy) : 0;
  if (kRaw <= 0) return { ...base, k: null, organicPerDay: meanY, r2, reason: "shop GMV did not rise with ad spend across the settled months" };
  if (r2 < MIN_FIT_R2) return { ...base, k: null, organicPerDay: meanY, r2, reason: `ad spend explains only ${(r2 * 100).toFixed(0)}% of the month-to-month GMV movement` };
  const capped = medianRoas != null && kRaw > medianRoas;
  const k = capped ? medianRoas! : kRaw;
  return { ...base, k, organicPerDay: meanY - k * meanX, r2, capped };
}

/** GMV the fitted line attributes to a day's spend, with k halved above the measured range. */
function spendResponsePerDay(fit: GmvMaxFit, spendPerDay: number): number {
  if (fit.k == null) return 0;
  const inRange = Math.min(spendPerDay, fit.maxSpendPerDay);
  const above = Math.max(0, spendPerDay - fit.maxSpendPerDay);
  return fit.k * inRange + (fit.k / 2) * above;
}

/** Change in GMV over `days` when spend moves from `refPerDay` to `planPerDay`. */
export function spendDelta(fit: GmvMaxFit, days: number, refPerDay: number, planPerDay: number): number {
  return days * (spendResponsePerDay(fit, planPerDay) - spendResponsePerDay(fit, refPerDay));
}

// ── 3. comps ───────────────────────────────────────────────────────────────

export interface PeerWindow {
  key: string;
  from: string;
  to: string;
}
export interface PeerBrand {
  id: string;
  name: string;
  /** window key → marketplace GMV. Keys exist only for windows whose export listed the brand. */
  gmv: Record<string, number>;
  videos: Record<string, number>;
}
export interface PeerCapture {
  capturedAt: string;
  category: string;
  selfBrandId: string;
  /** The band brands were kept in, as a multiple of this shop's GMV in some window. */
  band: number;
  minVideos: number;
  windows: PeerWindow[];
  brands: PeerBrand[];
  /** window key → the lowest GMV in that export. A brand absent from a window sold less than this (or left the category). */
  floors?: Record<string, number>;
}

/** On disk a brand's figures are arrays aligned to `windows` (null = absent from that export), which keeps the committed file small. */
export interface PeerCaptureFile extends Omit<PeerCapture, "brands"> {
  brands: { id: string; name: string; gmv: (number | null)[]; videos: (number | null)[] }[];
}

export function expandCapture(file: PeerCaptureFile): PeerCapture {
  const keys = file.windows.map((w) => w.key);
  const rec = (xs: (number | null)[]) => {
    const out: Record<string, number> = {};
    xs.forEach((v, i) => { if (v != null && keys[i]) out[keys[i]!] = v; });
    return out;
  };
  return { ...file, brands: file.brands.map((b) => ({ id: b.id, name: b.name, gmv: rec(b.gmv), videos: rec(b.videos) })) };
}

export interface GrowthComp {
  label: string;
  prevKey: string;
  curKey: string;
  /** This shop's change, prev → cur, as a ratio − 1. */
  self: number | null;
  p25: number | null;
  median: number | null;
  p75: number | null;
  /** Peers in the panel for this pair. */
  n: number;
  /** Panel brands missing from the later export, counted at that export's floor (an upper bound on their change). */
  atFloor: number;
  /** Panel brands missing from the later export with no floor recorded for it; left out, so the median leans high. */
  missing: number;
  /** Share of peers this shop grew faster than, 0..1. */
  selfPercentile: number | null;
}

const lastDayOfMonth = (d: string) => {
  const [y, m] = d.split("-").map(Number);
  return new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10);
};
export const isFullMonth = (w: PeerWindow) => w.from.endsWith("-01") && w.to === lastDayOfMonth(w.from);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monLabel = (d: string) => MON[Number(d.slice(5, 7)) - 1]!;
const dayOf = (d: string) => Number(d.slice(8, 10));

/**
 * The comparison pairs a capture supports: each consecutive pair of full
 * calendar months, plus the current month-to-date against the same days of
 * the prior month when both were captured.
 */
export function compPairs(windows: readonly PeerWindow[]): { label: string; prevKey: string; curKey: string }[] {
  const full = windows.filter(isFullMonth).sort((a, b) => a.from.localeCompare(b.from));
  const out: { label: string; prevKey: string; curKey: string }[] = [];
  for (let i = 1; i < full.length; i++) {
    out.push({ label: `${monLabel(full[i - 1]!.from)} → ${monLabel(full[i]!.from)}`, prevKey: full[i - 1]!.key, curKey: full[i]!.key });
  }
  // The newest month-to-date window (latest start, then latest end), against the same days of the month before.
  const partial = windows.filter((w) => w.from.endsWith("-01") && !isFullMonth(w)).sort((a, b) => b.from.localeCompare(a.from) || b.to.localeCompare(a.to));
  const cur = partial[0];
  const prevFrom = cur && new Date(Date.UTC(Number(cur.from.slice(0, 4)), Number(cur.from.slice(5, 7)) - 2, 1)).toISOString().slice(0, 10);
  const prevTo = prevFrom && `${prevFrom.slice(0, 8)}${String(Math.min(dayOf(cur!.to), dayOf(lastDayOfMonth(prevFrom)))).padStart(2, "0")}`;
  const prior = cur && windows.find((w) => w.from === prevFrom && w.to === prevTo);
  if (cur && prior) {
    out.push({ label: `${monLabel(cur.from)} 1–${dayOf(cur.to)} vs ${monLabel(prior.from)} 1–${dayOf(prior.to)}`, prevKey: prior.key, curKey: cur.key });
  }
  return out;
}

/**
 * Growth comps against a scale-matched panel. The panel for each pair is
 * chosen on the PRIOR window (brands within `band`× of this shop's GMV then),
 * never on the later one: picking peers that ended up near this shop would
 * select for brands that grew into the band and inflate the peer median.
 */
export function growthComps(cap: PeerCapture, opts: { band?: number; minVideos?: number } = {}): GrowthComp[] {
  const band = opts.band ?? 2;
  const minVideos = opts.minVideos ?? cap.minVideos;
  const self = cap.brands.find((b) => b.id === cap.selfBrandId);
  return compPairs(cap.windows).map(({ label, prevKey, curKey }) => {
    const selfPrev = self?.gmv[prevKey];
    const selfCur = self?.gmv[curKey];
    const selfChange = selfPrev && selfCur != null ? selfCur / selfPrev - 1 : null;
    // The panel is fixed on the earlier window. A panel brand absent from the later export is kept at
    // that export's floor: dropping it would leave only the brands that held up.
    const panel = selfPrev
      ? cap.brands.filter((b) => {
          const p = b.gmv[prevKey];
          return b.id !== cap.selfBrandId && p != null && p >= selfPrev / band && p <= selfPrev * band && (b.videos[prevKey] ?? 0) >= minVideos;
        })
      : [];
    const floor = cap.floors?.[curKey];
    let atFloor = 0, missing = 0;
    const changes: number[] = [];
    for (const b of panel) {
      const cur = b.gmv[curKey] ?? (floor != null ? (atFloor++, floor) : null);
      if (cur == null) { missing++; continue; }
      changes.push(cur / b.gmv[prevKey]! - 1);
    }
    return {
      label, prevKey, curKey,
      self: selfChange,
      p25: quantile(changes, 0.25),
      median: medianOf(changes),
      p75: quantile(changes, 0.75),
      n: changes.length,
      atFloor,
      missing,
      selfPercentile: selfChange != null && changes.length ? changes.filter((c) => c < selfChange).length / changes.length : null,
    };
  });
}

/** The `n` brands nearest this shop's GMV in window `key` (log distance), skipping thin brands. */
export function matrixPeers(cap: PeerCapture, key: string, n: number, minVideos = cap.minVideos): PeerBrand[] {
  const self = cap.brands.find((b) => b.id === cap.selfBrandId);
  const target = self?.gmv[key];
  if (!target) return [];
  return cap.brands
    .filter((b) => b.id !== cap.selfBrandId && b.gmv[key] != null && (b.videos[key] ?? 0) >= minVideos)
    .sort((a, b) => Math.abs(Math.log(a.gmv[key]! / target)) - Math.abs(Math.log(b.gmv[key]! / target)))
    .slice(0, n);
}

// ── 3b. own same-period comps (year over year) ─────────────────────────────

export interface YoyComp {
  label: string;
  /** Last year's month GMV ÷ last year's reference-window daily rate × days. */
  index: number | null;
  /** False when last year's month sits inside the shop's launch ramp; such an index is shown but not used. */
  usable: boolean;
  note: string;
}

/** Months after the first meaningful month before a same-month-last-year comp is trusted. */
export const RAMP_MONTHS = 6;

/**
 * Same-period-last-year index: last year's daily rate in the target period ÷
 * last year's daily rate in the window that matches this year's trailing
 * window. Applied to this year's trailing rate it carries last year's seasonal
 * shape forward. Not spend-adjusted, so it is only trusted once last year's
 * period is past the launch ramp (`monthsSinceLaunch ≥ RAMP_MONTHS`).
 */
export function yoyComp(opts: {
  label: string;
  target: { gross: number; days: number } | null;
  ref: { gross: number; days: number } | null;
  monthsSinceLaunch: number | null;
}): YoyComp {
  const { label, target, ref, monthsSinceLaunch } = opts;
  if (!target || !ref || !ref.gross || !target.days || !ref.days) {
    return { label, index: null, usable: false, note: "no history for last year's period" };
  }
  const index = target.gross / target.days / (ref.gross / ref.days);
  if (monthsSinceLaunch == null || monthsSinceLaunch < RAMP_MONTHS) {
    return { label, index, usable: false, note: `last year's period was ${monthsSinceLaunch ?? 0} month(s) after launch, inside the ramp, so it is shown but not used` };
  }
  return { label, index, usable: true, note: "used as the seasonal index" };
}

// ── 4. projection + scenarios ──────────────────────────────────────────────

export interface ProjectionInput {
  current: {
    label: string;
    days: number;
    /** Days already booked (0 on the 1st). */
    daysBooked: number;
    mtdGross: number;
    mtdSpend: number;
    /** Spend planned for the rest of the month, total $. null = hold the trailing pace. */
    planSpendRemaining: number | null;
    /** Seasonal index for the remaining days, relative to the trailing window. */
    seasonal: number;
  };
  trailing: { days: number; gross: number; spend: number };
  forward: { label: string; days: number; seasonal: number; planSpend: number | null }[];
  fit: GmvMaxFit;
  /** Monthly rates per scenario, used as given (clamp derived rates with scenarioRates). */
  rates: { down: number; base: number; up: number };
}

export interface ProjectedMonth {
  label: string;
  days: number;
  gross: number;
  adSpend: number;
  /** Booked GMV for the current month; 0 for later months. */
  booked: number;
  /** GMV moved by a spend plan that differs from the trailing pace. */
  spendEffect: number;
  /** Compounding periods: 0 for the current month, j for the j-th forward month. */
  steps: number;
}

export interface Projection {
  ratePerDay: number;
  spendPerDay: number;
  months: ProjectedMonth[];
  scenarios: { down: number[]; base: number[]; up: number[] };
}

export function project(inp: ProjectionInput): Projection {
  const rate = inp.trailing.days > 0 ? inp.trailing.gross / inp.trailing.days : 0;
  const spendRate = inp.trailing.days > 0 ? inp.trailing.spend / inp.trailing.days : 0;
  const c = inp.current;
  const remDays = Math.max(0, c.days - c.daysBooked);
  const remSpend = c.planSpendRemaining ?? spendRate * remDays;
  const remEffect = remDays ? spendDelta(inp.fit, remDays, spendRate, remSpend / remDays) : 0;
  // A spend cut can move the remaining days below zero on the fitted line; booked GMV is never given back.
  const curGross = Math.max(c.mtdGross, c.mtdGross + remDays * rate * c.seasonal + remEffect);
  const months: ProjectedMonth[] = [
    { label: c.label, days: c.days, gross: curGross, adSpend: c.mtdSpend + remSpend, booked: c.mtdGross, spendEffect: remEffect, steps: 0 },
  ];
  const forwardFor = (r: number) =>
    inp.forward.map((f, j) => {
      const spend = f.planSpend ?? spendRate * f.days;
      const effect = spendDelta(inp.fit, f.days, spendRate, spend / f.days);
      return { label: f.label, days: f.days, gross: Math.max(0, (rate * f.days * f.seasonal + effect) * Math.pow(1 + r, j + 1)), adSpend: spend, booked: 0, spendEffect: effect, steps: j + 1 };
    });
  const r = inp.rates;
  months.push(...forwardFor(r.base));
  const path = (x: number) => [curGross, ...forwardFor(x).map((m) => m.gross)];
  return { ratePerDay: rate, spendPerDay: spendRate, months, scenarios: { down: path(r.down), base: path(r.base), up: path(r.up) } };
}

/** Scenario rates from the evidence. Each is clamped to ±RATE_CLAMP and ordered down ≤ base ≤ up. */
export function scenarioRates(ownMoms: readonly number[], latestComp: GrowthComp | undefined): { down: number; base: number; up: number; downBasis: string; upBasis: string } {
  const p25 = quantile(ownMoms, 0.25);
  const down = clamp(Math.min(p25 ?? 0, 0), -RATE_CLAMP, 0);
  const peer = latestComp?.median ?? null;
  const up = clamp(Math.max(peer ?? 0, 0), 0, RATE_CLAMP);
  const pct = (x: number) => `${x > 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;
  const limit = `${(RATE_CLAMP * 100).toFixed(0)}%`;
  const ownText = p25 == null ? "" : `the lower quartile of this shop's own month-over-month changes (${pct(p25)})`;
  const peerText = peer == null ? "" : `the median change of ${latestComp!.n} scale-matched peers, ${latestComp!.label} (${pct(peer)})`;
  return {
    down,
    base: 0,
    up,
    downBasis:
      p25 == null ? "no settled month-over-month history"
      : p25 > 0 ? `${ownText} was a gain, so the worst case holds the run rate`
      : p25 < -RATE_CLAMP ? `${ownText}, held at the −${limit} limit`
      : ownText,
    upBasis:
      peer == null ? "no peer comp was captured"
      : peer < 0 ? `${peerText} was a decline, so the best case holds the run rate`
      : peer > RATE_CLAMP ? `${peerText}, held at the +${limit} limit`
      : peerText,
  };
}
