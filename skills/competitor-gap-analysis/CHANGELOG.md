# /competitor-gap-analysis — changelog

## v5 (2026-09-03) — Recruitment lever basis corrected AGAIN: `creator_count` is cumulative, `gmv`/`video_count` are windowed

v4 imported a sibling repo's live-probe finding and applied it to all three fields. Re-probed here
against a live shop and it only holds for two of them.

| Window | GMV | Videos | Creators |
|---|---|---|---|
| 30d | $45,578.96 | 283 | 2,934 |
| 7d  | $7,103.88  | 48  | 2,934 |

`gmv` and `video_count` move with the window exactly as v4 said. `creator_count` does not move at
all — it is the brand's cumulative attached roster. v3's original reading was right about this field
and v4 over-corrected it along with the other two.

**Changed:** the Freshness "known drift surface" bullet and the first Data-basis rule in `SKILL.md`
now split the two behaviours; the client-facing caveat in `template.html` (the copy that actually
ships) was rewritten to match, along with the posting-rate caveat that referenced "that same 30-day
creator count."

**Added:** a new Data-basis rule requiring the hero thesis to be reconciled against the shop's
`/affiliate-health-score` before it is written. This skill's Retention lever (videos ÷ full attached
roster) and a health-score Retention pillar (videos per *already-active* creator) are different
measurements, and a brand can be last on one and strong on the other with no contradiction — the gap
this lever exposes is usually the health score's **Activation** problem. Shipping both reports in one
week without saying so hands the client two opposite headlines. The same distinction applies to
Recruitment (attached roster, a stock) versus a health-score Acquisition pillar (first-time posters,
a flow).

**Not changed:** the four-lever math, the ranking, and the render structure. Every brand in a cohort
is measured the same way, so only the labels and the caveats move. Evidence:
`reference/cruva/CHANGELOG.md` 2026-09-03 (2). **Backport candidate — the library still ships v4's
reading.**


## v4 (2026-08-19) — Recruitment lever basis corrected: windowed, not lifetime

Found while adopting the repo's new `reference/FRESHNESS.md` convention, importing a live-probe
finding from a sibling repo (see `reference/cruva/CHANGELOG.md`).
<!-- claims-check: off — quoting the retracted claim to explain the correction, not asserting it -->
The skill and its "Data-basis
rules" section claimed `search_marketplace_brands`/`_products`' `creator_count`/`video_count` were a
cumulative lifetime roster that "reads the same in every period."
<!-- claims-check: on -->
A live call against the sibling
repo's Cruva connector proved otherwise: the tool is explicitly windowed (30 days by default) —
confirmed both by its own description and by the response echoing the search window. This means the
Recruitment lever, and any period-over-period comparison of it, was mislabeled. Fixed the four-lever
table and the Data-basis rules section in `SKILL.md` to describe it as "creators active in the
trailing 30 days," and fixed the identical claim in `template.html`'s client-facing caveat — the copy
that actually ships to clients. No template/render structure change; this is a labeling and
interpretation fix.

## v3 (2026-07-15) — PDF-safe charts, data formatting, copy hygiene, render guardrails

Found on the same Cocokind engagement after v2, when the report was exported to PDF. Five changes:

### 1. Charts are inline CSS/SVG, never canvas (template)
The Chart.js/canvas charts raced the webfont load during headless PDF render and garbled the
lever chart's axis labels (whole lever names went missing from the exported PDF). Canvas paints
once at render time; markup text always renders. Both charts are now in the template as markup:
the lever chart as CSS bars, the trajectory as a hand-built SVG. This also removes the Chart.js
CDN dependency, so the report is offline-safe by default instead of "inline it if needed".
Guardrail: **no `<canvas>` in any deliverable that will be exported to PDF.**

### 2. Absolute-positioned overlays must stay inside their panel (template)
The dashed 100% reference line was drawn with a negative top offset that escaped its container
and bled through the sections above it in the PDF. Overlays anchor to a positioned ancestor
inside the panel, never reach outside it.

### 3. Posting rate renders as a percentage everywhere (SKILL + template)
Raw ratios like `0.24 videos per rostered creator` are hard to read and were inconsistent across
sections. Retention/posting is now formatted as a % (24%, not 0.24) in the scorecard, snapshot
cards, strategy text, and benchmark table; the benchmark column header is `Posting %`; the footer
legend says "shown as %". Long bar values sit inside the bar in a contrast color; the
behind/far-behind statuses must be visually distinct colors (amber vs red), not two tints of one.

### 4. Copy hygiene: em-dashes vs hyphens are different characters (SKILL)
Client copy avoids em-dashes, but stripping them must not take compound-modifier hyphens with
them: "re-activate", "all-around leader", "30-video week", "7-day window" are correct English and
read as typos without the hyphen. Also scan for AI-tell phrasing before shipping.

### 5. PDF render guardrails (SKILL, new section)
The failures above only surfaced in the exported PDF, not the browser preview. The skill now
carries an explicit PDF-export procedure: set the viewport to the page width **before** `page.pdf()`
(paper size doesn't drive layout), await `document.fonts.ready` + networkidle, emulate screen
media, render one continuous page sized to `scrollHeight`, and **verify by rasterizing the PDF
itself** (e.g. `pdftoppm`), never by trusting the browser preview.


## v2 (2026-07-15) — peer-cohort scale check, competitor snapshot, conditional recruitment sizing

Built and validated live on a Cocokind vs. Naturium/Prequel/Bubble Skincare run, then generalized
into the root skill. Four changes, all now part of the default procedure:

### 1. Peer cohort gets a scale sanity check (Step 2)
**Problem found:** a straight "top-8 by 30d sales in category" cohort can mix brands 30–45x the
target's GMV with brands that are effectively dormant. The median ends up dominated by outliers
that aren't real comps, and levers benchmarked against it (especially Monthly sales) read as
catastrophic gaps that are actually artifacts of cohort composition, not the brand's performance.
**Fix:** after building the top-8, check the cohort's GMV spread against the target. If it spans
more than ~10x above or below the target on either side, supplement the cohort with additional
same-category brands whose GMV sits closer to the target's own scale (found via the same brand
search, sorted by GMV-distance rather than raw sales) until the median is no longer dominated by
scale outliers. Document the final cohort composition and the reason for any supplementing in the
report's caveats — never silently swap peers without saying so.

### 2. Benchmark table always shows conversion ($/video) (Step 7 / template)
The benchmark table previously showed Sales, Creators, Videos, Posting — leaving out the one lever
(Conversion) that most often tells the real story. Added a `$/Video` column so every peer's
efficiency is visible at a glance, not just their scale.

### 3. New standing section: Competitor snapshot (Step 7, new)
A new report section, positioned after the lever chart, giving each peer a **standalone one-line
diagnosis based on their own numbers** — not a comparison to the target. E.g. "the cohort's
all-around leader," "recruitment-led but low posting rate," "highest video count relative to
sales — a caution against volume without conversion." This explains *who's in the cohort and why*
before the reader hits the benchmark table, and was validated as a clear improvement over just
showing raw numbers with no read on them.

### 4. New conditional section: Recruitment math (Step 8, new — conditional)
When Recruitment is the flagged gap **and the client has stated an actual monthly sample-sending
capacity**, add a sizing table: samples/month × an activation-rate band → new active creators →
new videos → incremental monthly GMV (using the target's own *proven* $/video conversion rate,
which is real marketplace data). Recommend one scenario as the target.

**Do not invent the sample capacity.** This section is conditional on the client actually stating a
number — if they haven't, skip the section entirely rather than assuming one. The activation-rate
band (this run used 15/25/35%) is also not brand-specific data — Cruva's marketplace reads don't
expose a brand's own sample funnel (requested → approved → shipped → posted); that only comes from
the brand's *connected* shop via `get_sample_funnel` / `shop/stats`, which this account can't reach
for a brand it doesn't manage. Always mark the activation-rate band `[VERIFY]` and note it should be
swapped for the brand's real rate once available.

### 5. "Where to start" ranks by impact; catalog cleanup becomes conditional (Step 6)
Previously the prescribed steps were fixed cheapest-first, always leading with catalog cleanup.
Found in practice that catalog cleanup can be a rounding error next to a recruitment gap worth
tens of thousands of dollars a month — leading with it undersells the real opportunity. Steps are
now ranked by estimated $ impact (ties broken cheapest/fastest first), and catalog cleanup is only
included when it's actually material — a high dead-listing rate against a meaningful share of
*tracked* revenue, or duplicate/mispriced SKUs actively cannibalizing sales — rather than a
guaranteed first step in every report.

## v1 (baseline)
Top-8-by-category cohort, four-lever scorecard, 6-week trajectory, catalog table, fixed
cheapest-first "where to start," two data-basis caveats. See git history for the original.
