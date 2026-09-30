# Skills

One folder per skill (`<slug>/SKILL.md`). The folder name is the `/slug`, made invokable by a symlink
in `.claude/skills/`. Skills are client-agnostic: nothing here names a client. Per-skill mechanics
and provenance: [`../RUBRIC.md`](../RUBRIC.md).

Every skill is **REST-only** against the Cruva API with the one key in the root `.env`. None of them
needs the Cruva MCP connector (see `../CLAUDE.md`, "REST only").

## The eight

| # | Skill | What it produces |
|---|---|---|
| 1 | [Competitive gap analysis](competitor-gap-analysis/SKILL.md) | The brand against its category peers on a four-lever funnel (recruitment, retention, conversion, sales), a six-week trajectory, catalogue concentration and a fix sequence. Engine writes `gap-data.json`; `scripts/render-gap-analysis.ts` renders it. |
| 2 | [Affiliate health score](affiliate-health-score/SKILL.md) | The whole affiliate program graded in one number: five pillars against the shop's own trailing baseline plus a trend, banded Healthy / Stable / At-Risk / Critical. |
| 3 | [GMV Max creative fatigue audit](gmv-max-weekly-audit/SKILL.md) | A media buyer's weekly GMV Max read: ROAS and CPA week over week, pacing, CTR/CPM/CVR, and every creative sorted into scale / maintain / replace / cut. |
| 4 | [Biweekly client deck](biweekly-client-deck/SKILL.md) | The 13-page 16:9 account review PDF sent every two weeks. Same spine and skin for every client. |
| 5 | [Weekly Slack report](weekly-client-report/SKILL.md) | Monday week-in-review (last 7 days vs the prior 7) with three next moves, as markdown + HTML + a five-line Slack draft. Slack is draft-only. |
| 6 | [Creative brief](creative-brief/SKILL.md) | The creator-facing brief for one product: the shop's own winning videos torn down, merged with cited research, rendered to one page. |
| 7 | [Dark-horse outreach](dark-horse-outreach/SKILL.md) | Creators ramping fast on competitors' top products (a poach list) plus 2-3 DM drafts per creator tier. Draft only: nothing is sent, nothing is written to Cruva. |
| 8 | [Affiliate P&L forecast](forecast/SKILL.md) | Monthly P&L, creator cohort, peer matrix, worst / base / best cases compounded at monthly growth rates the account team sets, GMV Max below contribution, and a growth x product-cost sensitivity grid. Rendered through `lib/report-kit`. |

## Supporting

- [Cruva probe](cruva-probe/SKILL.md): confirm what the shop's API actually does before trusting a
  report built on it (`bun run cruva-probe -- --shop <slug> --candidates`).
- [Market research](research/SKILL.md): cited market context with no engine and no key; this is
  `/creative-brief`'s research step.

## What each skill needs

| Skill | Cruva key | Other |
|---|---|---|
| `/competitor-gap-analysis` | yes | intelligence routes (10/10 reachable on this key, 2026-09-24) |
| `/affiliate-health-score` | yes | none |
| `/gmv-max-weekly-audit` | yes | a connected TikTok Ads account (Alpine USA has one) |
| `/biweekly-client-deck` | yes | Google Chrome (or `CHROME_BIN`) + `pdftoppm` for the PDF |
| `/weekly-client-report` | yes | Slack connector only if `slack_channel` is set, and then draft-only |
| `/creative-brief` | yes | `yt-dlp`; `GEMINI_API_KEY` optional (`--no-visual` without it); `ANTHROPIC_API_KEY` optional (keyless merge otherwise) |
| `/dark-horse-outreach` | yes | `ANTHROPIC_API_KEY` optional (keyless merge otherwise) |
| `/forecast` | yes | peer rows from the marketplace brand search (Cruva MCP or the dashboard); `/ads/campaigns` optional (section 8 drops without it) |
| `/cruva-probe` | yes | none |
| `/research` | no | your own web search |

## Adding a skill

1. Create `skills/<slug>/SKILL.md`. Frontmatter is exactly two keys: `name` (= the slug) and
   `description` (ending `Invoke as /<slug> ...`).
2. `ln -s ../../skills/<slug> .claude/skills/<slug>`, or it is not invokable.
3. Add it above and a block in `../RUBRIC.md`.
4. An engine lives at `skills/<slug>/engine/` with `typecheck` and `test` scripts. The gate, the
   pre-commit hook and CI all find it by glob (`scripts/check-engines.ts`); nothing to register.
5. **If it renders anything client-facing**, register it: `RENDERERS` in
   `scripts/check-presentation.ts`, a fixture + golden in `scripts/check-golden.ts`, and
   `VENDOR_TARGETS`/`CHASSIS_TARGETS` in `scripts/sync-house-skin.ts` if it vendors the skin.
6. **If a client runs it on a schedule**, give it a config in `scripts/scaffold-client.ts`, and keep
   design out of that config.
7. `bun run check` before you push.
