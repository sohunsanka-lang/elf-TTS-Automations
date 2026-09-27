# creative-brief engine (vendored)

The whole creative-brief pipeline, self-contained. Clone the skill folder and it runs —
nothing points at an external repo. Genericized from the AI-CMO source of truth
(`winning-dna.ts` + `build-brief-data.ts`); re-vendor from there if it advances.

```
creative-brief.ts        CLI: runs every leg in one pass, writes deliverables/<product_slug>-<DATE>/
lib/
  pipeline.ts            LEG 1 — the Winning-DNA core (resolveProducts, processProduct, renderers)
  cruva.ts               POST /timeseries/videos — top videos + Cruva AI enrichment
  cruva-products.ts      POST /timeseries/products — product ranking for the scope match
  video-download.ts      mp4 fetch (direct URL, else yt-dlp fallback), size-capped
  gemini.ts              Gemini Files API upload -> poll ACTIVE -> generateContent -> delete
  schema.ts              per-video visual-analysis schema + validator
  visual-prompt.ts       Gemini system/user prompt for the visual pass
  dna-prompt.ts          Claude prompt + WinningDna types/validator
  cruva-videos.ts        LEG 1b — optional cross-shop /intelligence baseline
  brief-data.ts          LEG 2 — Claude merges teardown + cited notes -> brief-data.json
config.example.json · package.json · tsconfig.json
```

Leg 3 (the render) is **not** in this engine — it is driven by `SKILL.md` through
`scripts/render-brief.ts`, which inlines the product photo and cover frames into a single
self-contained HTML file.

## No research API — the skill is the research leg

This engine has **no EXA / search-API stage and no key for one**. Market context instead arrives as
`research-notes.md`: a cited markdown file Claude writes in-session with its own web search
(SKILL.md step 2). The engine reads it from `<outDir>/research-notes.md` by default —
override with `--research-notes <path>` or the config's `research_notes` — and passes it into the
merge. Nothing is fetched here.

Three input tiers, enforced in the merge prompt:

- **measured** — the shop's own winning videos (Cruva metrics, transcripts, hooks, and the
  Gemini frame-level teardown). Wins every disagreement.
- **researched** — the notes, where each claim carries its source inline. The source rides through
  into the brief's `evidence` string so the render can cite it.
- **declared** — `positioning_hypothesis` and `calibration.brand_context` from the config. Shapes
  tone and framing; never becomes a cited claim.

With no notes file the merge is told it has no market context and must not produce competitor
comparisons, category statistics, or review counts from memory.

## Keyless mode (no ANTHROPIC_API_KEY)

`ANTHROPIC_API_KEY` is **optional**. Without it the engine still does every fetch and analysis, then
writes `merge-request.md` — system prompt, user prompt with all inputs inlined, and a
`brief-data.json` scaffold — instead of calling the API. The in-session Claude answers it and writes
`brief-data.json`, copying `winners[]` across verbatim (those cards are built from real Cruva rows in
code, never model-generated). The per-product DNA rollup is deferred to that same answer, and the
prompt hands over the raw winners to derive it from.

Same brief, no API key, no spend. With the key set, the engine does the merge itself and the run is
fully unattended — that path is unchanged.

## Run

```bash
# from clients/<client>/, keys in .env
bun ../../skills/creative-brief/engine/creative-brief.ts --config configs/creative-brief.json
```

Flags: `--config <path>` · `--product <name-match>` · `--window N` · `--research-notes <path>`
· `--date <YYYY-MM-DD>` · `--refresh` · `--no-visual` · `--no-research` · `--dry-run`
· `--deliverables <dir>` — the output ROOT (default `deliverables/`, resolved against the working
directory). Running from the repo root, pass `clients/<client>/deliverables` so the run lands in the
client's folder rather than the repo root.
Key-env overrides: `--cruva-key-env` (alias `--api-key-env`), `--anthropic-key-env`.

Each leg caches per output folder, so a run is safe to resume. `--refresh` regenerates.

## Degradation

| Missing | Effect |
|---|---|
| `GEMINI_API_KEY` (or `--no-visual`) | No per-video visual pass. `visual_analysis_present:false`; the brief's lighting/framing/pacing stay generic and the render must not assert them. |
| `cruva_brand_id` (or a 403) | No cross-shop baseline. Not a gap — the DNA leg is the performance read. This account's key CAN reach `/intelligence/*`, so a 403 here means the key changed, not the plan. |
| `research-notes.md` (or `--no-research`) | No market context. `research_present:false`; the brief carries no competitor comparisons, category statistics, or review counts. |
| `ANTHROPIC_API_KEY` | Keyless mode: `merge-request.md` is written for the in-session Claude instead of calling the API. **Not** a degradation — the brief is identical. |
| `cruva_shop_id` / `CRUVA_API_KEY` | **Hard error.** The teardown is the brief's measured spine and nothing substitutes for it. |

A run that fetches **no winners at all** is a hard error — the engine refuses to write a
`brief-data.json` with nothing behind it. (A missing *rollup* is fine when the raw winners are
there; that is exactly the keyless case.)

## Typecheck

```bash
bun install && bunx tsc --noEmit
```
