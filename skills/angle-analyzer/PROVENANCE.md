# /angle-analyzer: provenance

**Merged on 2026-11-08 from two client ports of the same engine:**

- **Base:** Cakesbody-TTS-Automations `skills/content-analyzer` at `7d77a65` (PR #5), itself CSC's
  `/angle-tracker` with brief matching removed plus the PR #5 review fixes (append-only
  `spend_ledger`, shared `run_lock`, null-not-zero metrics, race-free stale-lock takeover, billed
  unreadable answers charged, download deadline, formula-safe CSV, ordered paging).
- **Brief mode:** CSC-TTS-Automations `skills/angle-tracker` at `0a6fd67`: `loadBrief`, the angle
  block in the prompt, the verdict schema and validation, the per-month brief lookup and version,
  the re-pend-on-brief-change loop, the caption confidence cap, the optional confirm pass
  (`needsConfirm`), and the angle x week rollup.

Nothing imports from either client repo. A fix there must be ported by hand.

## What changed on purpose

1. **Client-agnostic.** `--client <slug>` derives every path (`clients/<slug>/configs`,
   `configs/briefs`, `data/angle-analyzer`, `deliverables`). `brand_line` and `themes` come from the
   config, not code. The Supabase env var names come from the config's `supabase` block, so each
   client points at its own project; `tests/isolation.test.ts` fails on a hard-coded client path,
   shop id, Supabase host or `SUPABASE_` literal in the engine.
2. **Brief mode is optional per month.** No brief file = CAKES behaviour exactly (themes only, null
   verdict columns). The version is `angle-v1:<prompt hash>:<brief tag>`; a brief change is detected
   from the brief tag alone, so it re-judges without `--rejudge`, while a theme edit still needs it.
3. **Confirm pass is opt-in.** CSC always ran Flash on flagged verdicts; here it runs only when the
   config names `models.confirm` (price and `confirmWhen` required). Default: one Flash Lite call.
4. **`tracker_runs` → `runs`, widened.** CSC's table had exit code, analysed and pending; `runs` adds
   holder, model, stop reason, every count and the run's cost, and is closed even when the run throws.
   **Not ported:** CSC's `run-log.ts` local log, and CSC's Google Sheets angle report
   (`report-sheet.ts`, Zapier-delivered; client-specific).

## Tests

149 (`bun test --cwd skills/angle-analyzer/engine`): CAKES' 142 adapted to a fictional fixture
brand (`engine/tests/fixtures/config.json`), plus brief mode: verdict stored per month, a brief that
arrives later re-judges from stored text without a download and is stable afterwards, caption cap,
confirm pass charged twice, verdict validation, brief loading, and the version hashes.

- 2026-11-13: TikTok page check + `playAddr` backup download ported from Cakesbody-TTS-Automations content-analyzer PR #36 (0aae89e): `engine/lib/media/tiktok-page.ts` verbatim, wired in `angle-analyzer.ts`'s `download()`.
