/**
 * check-numbers: the numbers-and-claims check that runs on every deck build (SKILL.md Step 6b).
 *
 * Every figure on a slide comes from facts.json, tiers.json or competitor-brands.json, and every
 * headline must say what the data beside it says. This file proves both before a deck can go out:
 *
 *   1. Sums: the groups on a slide add up (new + returning = active; levels + below L3 = eligible orders...).
 *   2. Deltas: each week-over-week % on a KPI tile matches (W - P) / P from the raw values.
 *   3. Direction words: "up / rose / more" or "down / fell / less" next to a metric agree with that
 *      metric's change. ("Newer cohorts are posting less" on a slide where active creators rose is the
 *      failure this exists for, e.l.f. review 2026-11-18.)
 *   4. Same name, same number: "affiliate GMV $X" or "shop GMV $X" anywhere must equal the tile, unless
 *      the text names its other basis ("affiliate order GMV", "marketplace").
 *   5. Traced numerals: every number in a title or a written passage is found in the data, or is declared
 *      in insights.json `checked` with where it came from (a Cruva MCP re-check after the pull).
 *   6. Dates: each action's due date is a real weekday/date pair and falls after the report week.
 *
 * deck.ts writes checks.md and checks.json next to the deck; `--final` refuses while any check fails.
 */
import type { WeeklyExecData } from "./lib/report-kit/decks/weekly-exec-deck.ts";
import type { Facts } from "./weekly-exec-report.ts";
import type { Insights } from "./format.ts";
import type { TiersFile } from "./tiers.ts";

export type CheckStatus = "pass" | "fail" | "warn";
export interface CheckRow { group: string; check: string; status: CheckStatus; detail: string }

/** A displayed number: its value and the half-width of its displayed precision. */
interface Num { raw: string; value: number; tol: number; pct: boolean }

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Numbers in a string, skipping dates ("Nov 13", "11/02"), handles (@x123) and video ids. */
export function numbersIn(text: string): Num[] {
  const out: Num[] = [];
  const re = /(@[\w.]+)|((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:\s*(?:to|-|–)\s*\d{1,2})?)|(\d{1,2}\/\d{1,2})|([L]\d)\b|(\$?-?\d[\d,]*(?:\.\d+)?)\s*([KMB]\b|%|x\b)?/gi;
  for (const m of text.matchAll(re)) {
    if (m[1] || m[2] || m[3] || m[4]) continue;
    const tok = m[5]!;
    const unit = (m[6] ?? "").toUpperCase();
    const digits = tok.replace(/[$,]/g, "");
    if (/^\d{7,}$/.test(digits)) continue; // ids
    const v = Number(digits);
    if (!Number.isFinite(v)) continue;
    const dec = digits.includes(".") ? digits.split(".")[1]!.length : 0;
    const scale = unit === "K" ? 1e3 : unit === "M" ? 1e6 : unit === "B" ? 1e9 : 1;
    // small bare integers ("3 actions", "the 9 days", "4 of 5") are counts of slide items: not traced
    if (!tok.startsWith("$") && !unit && dec === 0 && Math.abs(v) <= 12) continue;
    if (!tok.startsWith("$") && !unit && dec === 0 && v >= 1990 && v <= 2100) continue; // years
    out.push({ raw: m[0].trim(), value: v * scale, tol: (0.5 * scale) / 10 ** dec + 1e-9, pct: unit === "%" });
  }
  return out;
}

/** Every number in a JSON value, recursively (facts, tiers, competitor rows). */
export function numbersOf(x: unknown, acc: number[] = []): number[] {
  if (typeof x === "number" && Number.isFinite(x)) acc.push(x);
  else if (typeof x === "string") for (const n of numbersIn(x)) acc.push(n.value);
  else if (Array.isArray(x)) for (const y of x) numbersOf(y, acc);
  else if (x && typeof x === "object") for (const y of Object.values(x)) numbersOf(y, acc);
  return acc;
}

const traced = (n: Num, bank: number[]): boolean =>
  bank.some((b) => Math.abs(b - n.value) <= n.tol || Math.abs(Math.abs(b) - Math.abs(n.value)) <= n.tol || (n.pct && Math.abs(b * 100 - n.value) <= n.tol));

/** Metric phrases the direction check knows, each with the change that decides its direction. */
function metricChanges(f: Facts, d: WeeklyExecData): Array<{ name: string; re: RegExp; change: number | null; shopOnly?: boolean }> {
  const s = f.statsW, p = f.statsP;
  const pc = (k: keyof typeof s) => (s[k]?.percent_change ?? null) as number | null;
  const aovW = s.total_units_sold.total_count ? s.total_gmv.total_count / s.total_units_sold.total_count : null;
  const aovP = p.total_units_sold.total_count ? p.total_gmv.total_count / p.total_units_sold.total_count : null;
  const tile = (label: string) => d.kpis.find((k) => k.label.toLowerCase() === label.toLowerCase())?.delta ?? null;
  return [
    { name: "shop GMV", re: /\bshop gmv\b/i, change: pc("total_gmv"), shopOnly: true },
    { name: "affiliate GMV", re: /\baffiliate gmv\b(?! per)/i, change: pc("affiliate_gmv"), shopOnly: true },
    { name: "units", re: /\bunits?\b(?! down| up)?/i, change: pc("total_units_sold") },
    { name: "video views", re: /\b(video )?views\b/i, change: pc("video_views") },
    { name: "active creators", re: /\bactive creators\b/i, change: pc("distinct_creators"), shopOnly: true },
    { name: "first-time posters", re: /\bfirst-time posters\b/i, change: pc("first_time_posters"), shopOnly: true },
    { name: "samples shipped", re: /\bsamples? shipped\b/i, change: pc("samples_shipped"), shopOnly: true },
    { name: "AOV", re: /\baov\b|average order value/i, change: aovW != null && aovP ? ((aovW - aovP) / aovP) * 100 : null, shopOnly: true },
    { name: "GMV per video", re: /\bgmv per video\b/i, change: tile("GMV per video"), shopOnly: true },
  ];
}

const UP = /\b(up|rose|rise|rising|grew|grow|growing|gained?|increased?|higher|more|improv\w*|climb\w*|jump\w*|ahead)\b/i;
const DOWN = /\b(down|fell|fall|falling|dropped?|declin\w*|decreased?|lower|less|fewer|slipp\w*|shrank|dipp?\w*|worse)\b/i;

/** Clauses: split on sentence ends, semicolons and "while"/"but", so "GMV rose while AOV slipped" reads as two. */
const clauses = (t: string) => t.split(/(?<=[.;!?])\s+|;\s*|\s+(?:while|but|whereas)\s+|,\s+(?=and\s)/i).map((x) => x.trim()).filter(Boolean);

export interface CheckInput {
  facts: Facts;
  data: WeeklyExecData;
  insights: (Insights & { checked?: Array<{ value: string; source: string }> }) | null;
  tiers: TiersFile | null;
  competitors: unknown;
  /** Other pulled files whose numbers may be quoted (competitor-videos.json, trending.json). */
  extra?: unknown[];
  headline: string;
  /** Run date YYYY-MM-DD (today in the shop's timezone). */
  today: string;
}

/** The texts a person reads as claims: slide titles and every passage the agent wrote. */
function claimTexts(d: WeeklyExecData, ins: CheckInput["insights"], headline: string): Array<{ where: string; text: string; agent: boolean }> {
  const out: Array<{ where: string; text: string; agent: boolean }> = [];
  const add = (where: string, text: string | undefined | null, agent: boolean) => { if (text && text.trim()) out.push({ where, text, agent }); };
  add("cover verdict", d.verdict, false);
  add("retention title", d.retention.label, false);
  add("retention cohort read", d.retention.cohortRead, false);
  add("daily title", d.daily?.title, false);
  add("products title", d.productBoard?.title, false);
  add("pyramid title", d.tiers?.title, false);
  add("peer table title", d.category?.table.title, false);
  add("paid title", d.adsTitle, !!ins?.paidTitle);
  add("Slack headline", headline, false);
  if (ins) {
    add("glance read", ins.glance?.read, true);
    add("glance figure", ins.glance ? `${ins.glance.figure} ${ins.glance.figureLabel}` : undefined, true);
    (ins.glance?.actions ?? []).forEach((a, i) => add(`glance decision ${i + 1}`, `${a.title}. ${a.body}`, true));
    add("category lead", ins.category?.lead, true);
    (ins.category?.actions ?? []).forEach((a, i) => add(`category card ${i + 1}`, `${a.title}. ${a.body}`, true));
    add("product takeaway", ins.productTakeaway, true);
    add("takeaways", ins.takeaways, true);
    add("hook clusters", ins.hookClusters, true);
    add("working: ads", ins.workingAds, true);
    add("working: affiliates", ins.workingAffiliates, true);
    (ins.actions ?? []).forEach((a, i) => add(`action ${i + 1}`, `${a.action}. ${a.detail ?? ""}`, true));
    (ins.spotlights ?? []).forEach((s, i) => { add(`spotlight ${i + 1} brief`, s.brief, true); s.why.forEach((w, j) => add(`spotlight ${i + 1} card ${j + 1}`, `${w.title}. ${w.body}`, true)); });
  }
  return out;
}

/** Fields of the deck data written by the agent: excluded from the number bank so a passage cannot trace to itself. */
function engineOnly(d: WeeklyExecData): unknown {
  const { glance: _g, takeaways: _t, hookClusters: _h, actions: _a, ...rest } = d as WeeklyExecData & Record<string, unknown>;
  const r = JSON.parse(JSON.stringify(rest)) as Record<string, any>;
  if (r.category) { delete r.category.divider?.lead; delete r.category.table?.actions; if (r.category.videos) for (const v of r.category.videos.items ?? []) delete v.caption; }
  if (r.productBoard) delete r.productBoard.takeaway;
  if (r.products) delete r.products.takeaway;
  for (const k of ["workingAds", "workingAffiliates"]) if (r[k]) delete r[k].lead;
  if (r.spotlights) for (const s of r.spotlights.items ?? []) { delete s.why; delete s.brief; }
  delete r.adsTitle;
  delete r.coverPhoto;
  return r;
}

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export function checkNumbers(inp: CheckInput): CheckRow[] {
  const { facts: f, data: d, insights: ins, tiers: t } = inp;
  const rows: CheckRow[] = [];
  const row = (group: string, check: string, ok: boolean | "warn", detail: string) => rows.push({ group, check, status: ok === "warn" ? "warn" : ok ? "pass" : "fail", detail });

  // 1. sums
  const rw = f.retentionW;
  row("Sums", "new + returning = active", rw.new + rw.returning === rw.active, `${rw.new} + ${rw.returning} = ${rw.new + rw.returning}; active ${rw.active}`);
  row("Sums", "retained + reactivated = returning", rw.retained + rw.reactivated === rw.returning, `${rw.retained} + ${rw.reactivated} = ${rw.retained + rw.reactivated}; returning ${rw.returning}`);
  row("Sums", "retained + churned = last week's active", rw.retained + rw.churned === rw.activePrevious, `${rw.retained} + ${rw.churned} = ${rw.retained + rw.churned}; last week ${rw.activePrevious}`);
  row("Sums", "active creators = Cruva distinct_creators", f.crossCheck.activeHandles === f.crossCheck.distinctCreatorsStat, `${f.crossCheck.activeHandles} from the video history; Cruva ${f.crossCheck.distinctCreatorsStat}`);
  const lastWeek = f.weeks.at(-1);
  if (lastWeek) row("Sums", "8-week chart's last bar = this week's active", lastWeek.active === rw.active, `chart ${lastWeek.active}; table ${rw.active}`);
  if (t) {
    row("Sums", "samples shipped rows = shop stat", t.check.shippedRows === t.check.shippedStat, `${t.check.shippedRows} rows; stat ${t.check.shippedStat}`);
    if (t.total.orderGmvW != null) {
      const lv = t.total.orderGmvW + (t.belowL3.orderGmvW ?? 0);
      row("Sums", "pyramid levels + below L3 = eligible order GMV", Math.abs(lv - t.check.orderGmvEligible) < 0.01, `${lv.toFixed(2)} vs ${t.check.orderGmvEligible.toFixed(2)}`);
    }
    row("Sums", "funnel: posted ≤ shipped, earning ≤ posted", t.funnel.posted <= t.funnel.shipped && t.funnel.earning <= t.funnel.posted, `${t.funnel.shipped} → ${t.funnel.posted} → ${t.funnel.earning}`);
  }
  if (f.productBoard?.length && d.productBoard) {
    const sum = f.productBoard.slice(0, 5).reduce((a, x) => a + x.gmv, 0);
    const shown = numbersIn(d.productBoard.title).find((n) => n.raw.startsWith("$"));
    row("Sums", "products title = sum of the rows", !!shown && Math.abs(shown.value - sum) <= shown.tol, `rows sum ${sum.toFixed(0)}; title ${shown?.raw ?? "none"}`);
  }

  // 2. deltas
  const statFor: Record<string, keyof Facts["statsW"]> = { "Shop GMV": "total_gmv", "Affiliate GMV": "affiliate_gmv", "Units sold": "total_units_sold", "Video views": "video_views", "Active creators": "distinct_creators", "First-time posters": "first_time_posters", "Samples shipped": "samples_shipped" };
  for (const k of d.kpis) {
    const key = statFor[k.label];
    if (!key || k.delta == null) continue;
    const w = f.statsW[key].total_count, p = f.statsP[key].total_count;
    const calc = p ? ((w - p) / p) * 100 : null;
    row("Deltas", `${k.label} tile change`, calc != null && Math.abs(calc - k.delta) < 0.15, `tile ${k.delta.toFixed(1)}%; (${w} - ${p}) / ${p} = ${calc == null ? "n/a" : calc.toFixed(1) + "%"}`);
  }

  // 3. direction words, 4. same name same number, 5. traced numerals
  const metrics = metricChanges(f, d);
  // a clause about one product, peer or creator is not about the shop's totals: skip the shop-level direction check there
  const subjects = [
    ...(f.productBoard ?? []).flatMap((x) => x.name.replace(/^naturium\s+/i, "").replace(/^the\s+/i, "").split(/\s+/).slice(0, 2).join(" ")),
    ...((inp.competitors as { brands?: Array<{ name: string; own?: boolean }> } | null)?.brands ?? []).filter((b) => !b.own).map((b) => b.name),
    "body wash", "bundle", "campaign", "its ", "peer", "@",
  ].map((x) => x.toLowerCase()).filter((x) => x.length > 2);
  const aboutOther = (cl: string) => subjects.some((x) => cl.toLowerCase().includes(x));
  const bank = [
    ...numbersOf(f), ...numbersOf(t), ...numbersOf(inp.competitors), ...numbersOf(engineOnly(d)),
    ...numbersOf(inp.extra ?? []),
    // per-product average sold price, this week and last (the products slide and its takeaway quote both)
    ...(f.productBoard ?? []).flatMap((x) => [x.units ? x.gmv / x.units : NaN, x.unitsP && x.gmvP != null ? x.gmvP / x.unitsP : NaN]).filter(Number.isFinite),
    ...(ins?.checked ?? []).flatMap((c) => numbersIn(c.value).map((n) => n.value)),
  ];
  const tileVal = (label: string) => { const k = d.kpis.find((x) => x.label === label); return k ? numbersIn(k.value)[0] : undefined; };
  const named = [{ re: /\baffiliate gmv\b/i, other: /affiliate order gmv|marketplace|order gmv/i, tile: tileVal("Affiliate GMV"), name: "affiliate GMV" }, { re: /\bshop gmv\b/i, other: /marketplace|per video|on (mon|tue|wed|thu|fri|sat|sun)\b|best day|a day/i, tile: tileVal("Shop GMV"), name: "shop GMV" }];
  for (const c of claimTexts(d, ins, inp.headline)) {
    let dirFail = "", dirSeen = 0;
    const skipped: string[] = [];
    for (const cl of clauses(c.text)) {
      const up = UP.test(cl), down = DOWN.test(cl);
      if (up === down) continue; // no direction, or both (a comparison sentence): not decidable here
      const other = aboutOther(cl);
      for (const m of metrics) {
        if (!m.re.test(cl) || m.change == null || Math.abs(m.change) < 0.05) continue;
        // "units" and "views" also describe one product or video; the named shop metrics never do
        if (other && !m.shopOnly) { skipped.push(`"${cl}" (${m.name})`); continue; }
        // a metric named next to a different number's direction ("AOV slipped to $20") still counts: same clause
        dirSeen++;
        if ((up && m.change < 0) || (down && m.change > 0)) dirFail += `"${cl}" says ${up ? "up" : "down"} but ${m.name} changed ${m.change.toFixed(1)}%. `;
      }
    }
    if (dirSeen) row("Direction", c.where, !dirFail, dirFail || `${dirSeen} direction word(s) agree with the data`);
    if (skipped.length) row("Direction", `${c.where}: read by a person`, "warn", `about a product or video, not checked against shop totals: ${skipped.join("; ")}`);
    for (const nm of named) {
      if (!nm.tile) continue;
      for (const cl of clauses(c.text)) {
        if (!nm.re.test(cl) || nm.other.test(cl)) continue;
        // a clause that also names a product or peer quotes that product's figure, not the shop's
        if (aboutOther(cl)) continue;
        const money = numbersIn(cl).filter((n) => n.raw.startsWith("$") && n.value >= 1000);
        const bad = money.filter((n) => Math.abs(n.value - nm.tile!.value) > Math.max(n.tol, nm.tile!.tol) && /K|M/.test(n.raw));
        if (money.length) row("Same name", `${c.where}: ${nm.name}`, bad.length === 0 || "warn", bad.length ? `"${cl}" puts ${bad.map((b) => b.raw).join(", ")} next to "${nm.name}"; the tile says ${nm.tile.raw}. Name the basis or use the tile figure.` : `matches the tile (${nm.tile.raw})`);
      }
    }
    if (c.agent || c.where.endsWith("title") || c.where === "Slack headline") {
      const nums = numbersIn(c.text);
      const miss = nums.filter((n) => !traced(n, bank));
      if (nums.length) row("Traced", c.where, miss.length === 0, miss.length ? `not found in the data: ${miss.map((m) => m.raw).join(", ")}. Fix it, or add it to insights.json "checked" with its source.` : `${nums.length} number(s) found in the data`);
    }
  }
  for (const c of ins?.checked ?? []) row("Traced", `declared: ${c.value}`, c.source.trim().length >= 10 || "warn", `source: ${c.source}`);

  // 5b. a stalled ad feed is not a finding. Nov 2-8 (2026-11-12): Cruva showed $0 GMV Max spend from Nov 3, the deck
  // led with "restart GMV Max", and the feed later backfilled $15.6K for Nov 3-8. With adsStale, a "$0 spend" or
  // "stopped spending" claim needs a source outside the Cruva feed (TikTok Ads Manager) declared in insights.checked.
  const stale = (f.daily as { adsStale?: { lastSpendDay: string } } | undefined)?.adsStale;
  if (stale) {
    const confirmed = (ins?.checked ?? []).some((c) => /ads manager|seller center|account team|confirmed by/i.test(c.source));
    const claims = claimTexts(d, ins, inp.headline).filter((c) => /\$0\b[^.]*\b(spend|spent)|\b(spend|spent)\b[^.]*\$0\b|no (ad )?spend|stopped spending|not spending|restart gmv max/i.test(c.text));
    row("Feed", "GMV Max spend stops before the week ends", claims.length === 0 || confirmed ? "warn" : false,
      claims.length && !confirmed
        ? `The ad feed shows no spend after ${stale.lastSpendDay}, and ${claims.map((c) => c.where).join(", ")} state(s) it as fact. Cruva's ad data can lag days behind. Say "no spend reported after ${stale.lastSpendDay}, confirming", or confirm in TikTok Ads Manager and declare it in insights.checked.`
        : `No spend reported after ${stale.lastSpendDay}: treat as a possible feed delay, not a finding.`);
  }

  // The daily ad spend and the campaign total disagree: one Cruva feed is lagging, so the engine left the daily ad
  // line off. Say so in checks.md; the person reading it decides whether the paid slide needs a note.
  const gap = (f.daily as { adSpendGap?: { daily: number; campaigns: number } | null } | undefined)?.adSpendGap;
  if (gap) row("Feed", "Daily ad spend matches the campaign total", "warn", `Daily GMV Max spend sums to $${gap.daily.toFixed(2)} for the week but the campaigns total $${gap.campaigns.toFixed(2)}: one feed is lagging. The daily ad line was left off; the paid slide uses the campaign totals.`);

  // 6. dates
  const year = Number(f.W.to.slice(0, 4));
  for (const [i, a] of (d.actions?.items ?? []).entries()) {
    const m = /^(sun|mon|tue|wed|thu|fri|sat)\w*\.?\s+([a-z]{3})\w*\.?\s+(\d{1,2})$/i.exec(a.due.trim());
    if (!m) { row("Dates", `action ${i + 1} due`, "warn", `"${a.due}" is not "Day Mon D"`); continue; }
    const mo = MONTHS.indexOf(m[2]!.toLowerCase());
    const dt = new Date(Date.UTC(mo < Number(f.W.to.slice(5, 7)) - 6 ? year + 1 : year, mo, Number(m[3])));
    const iso = dt.toISOString().slice(0, 10);
    const dayOk = DAYS[dt.getUTCDay()] === m[1]!.toLowerCase().slice(0, 3);
    row("Dates", `action ${i + 1} due ${a.due}`, dayOk && iso > f.W.to ? (iso < inp.today ? "warn" : true) : false, !dayOk ? `${iso} is a ${DAYS[dt.getUTCDay()]}, not ${m[1]}` : iso <= f.W.to ? `due ${iso} is inside the report week` : iso < inp.today ? `due ${iso} is before the run date ${inp.today}` : `due ${iso}`);
  }
  return rows;
}

export function checksMarkdown(rows: CheckRow[], title: string): string {
  const icon = { pass: "PASS", fail: "FAIL", warn: "WARN" } as const;
  const n = (s: CheckStatus) => rows.filter((r) => r.status === s).length;
  return [
    `# Numbers and claims check: ${title}`,
    ``,
    `${n("pass")} pass, ${n("warn")} warn, ${n("fail")} fail.`,
    ``,
    `| Result | Group | Check | Detail |`,
    `|---|---|---|---|`,
    ...rows.map((r) => `| ${icon[r.status]} | ${r.group} | ${r.check.replace(/\|/g, "/")} | ${r.detail.replace(/\|/g, "/").replace(/\n/g, " ")} |`),
    ``,
  ].join("\n");
}
