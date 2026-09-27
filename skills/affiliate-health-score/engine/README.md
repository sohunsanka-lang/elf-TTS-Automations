# affiliate-health-score engine

Self-contained, brand-agnostic engine that grades a TikTok-Shop affiliate program in
one number (0–100 + a Healthy / Stable / At Risk / Critical band) over five pillars,
computed live from the Cruva REST API. Read-only. No imports from any other repo — its
own Cruva client lives in `lib/cruva-stats.ts`.

The scorecard is the v4 lead-magnet layout: a **radar hero** (N-gon vs the dashed
healthy-80 line, static SVG) with an **overview box** (key leaks / key fixes / analysis),
a score trajectory, **⚡ immediate fixes** (4 ranked, data-grounded), a per-pillar
**causal breakout** (cause → why → fix), and a model-computed **optimization key**
(headroom-ranked levers, `+pts = (100−score) × metric share × pillar share`; play copy
from config `lever_plays`). Optional co-brand bar from local assets inlined at build
time — the deliverable stays offline-safe.

## Two modes (auto-detected)

Mode is decided by whether the **current window's `/shop/stats`** returns a non-empty stat set.

- **Spec B — primary (production shops).** `/shop/stats` honors historical
  windows, so every metric is scored as a **LEVEL** = current window ÷ mean(trailing N windows),
  mapped through continuous ratio anchors (own norm ≈ 70 pts), plus a least-squares **TREND**
  slope. Five pillars: **Acquisition · Activation · Efficiency · Retention · Concentration.**
  Adds a retro score trajectory, `/shop/sps` as hero context, a degenerate sale-rate guard
  (N/A when `videos_with_sales` mirrors `videos_posted`), and a C1 GMV Max attribution
  guardrail with an organic-only concentration cross-check.
- **Spec A — structural fallback.** `/shop/stats` returns an empty
  stat set → grade from `/timeseries/affiliates` roster structure only: **Concentration**
  (top-10 GMV share), **Activation** (share of roster with GMV>0), **Growth** (`is_fast_growing`
  share), **Efficiency** (median GMV per 1k views). No trend; Acquisition & Retention are
  excluded, renormalized out, and disclosed in the hero + footer.

Both modes: any red pillar caps the grade at **At Risk** (floor rule); a red Concentration
pillar raises a **Fragile** tag.

## Run (flat client layout)

```bash
cd <client-run-dir>                       # holds configs/ and deliverables/
bun run <engine>/affiliate-health-score.ts \
  --config configs/affiliate-health-score.json \
  --api-key-env CLIENT_CRUVA_API_KEY \
  --window 30
```

Flags: `--config` (default `configs/affiliate-health-score.json`), `--api-key-env`
(default `CRUVA_API_KEY`), `--window <days>` (default 30), `--out <path.html>`, `--no-write`,
`--force-fallback` (force the Spec-A structural view).

Client config = `{ brand, cruva_shop_id, brand_tokens?, cobrand?, calibration? }`. The
`calibration` block deep-merges over the bundled `config.example.json` (weights, band cutoffs,
anchors, stat keys, lever plays, fallback anchors). `cobrand` (optional) lists local svg/png
assets + text for the hero co-brand bar, inlined at build time. Output →
`deliverables/affiliate-health-score-<YYYY-MM-DD>.html` (+ `.md`).
See `configs/affiliate-health-score.example.json`.

## Layout

```
affiliate-health-score.ts   entrypoint + orchestration + mode detection
lib/cruva-stats.ts          self-contained Cruva REST client (4 endpoints)
lib/scorer.ts               pure scoring (anchors, level, trend, composite, bands, floor, fragility)
lib/scorecard.ts            offline HTML scorecard (inline CSS, no CDN/fonts) + markdown twin
config.example.json         tunable calibration defaults (calibration-only)
configs/*.example.json      example client config
```

## Constraints

Read-only against Cruva. No fabrication — every number comes from a Cruva call, every
weight/anchor from config; N/A metrics are excluded, renormalized, and disclosed. The HTML
is fully offline-safe (system fonts, inline CSS, no remote assets). Typecheck with
`bunx tsc --noEmit`.
