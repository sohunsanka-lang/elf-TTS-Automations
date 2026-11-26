# Skills

One folder per skill (`<slug>/SKILL.md`). The folder name is the `/slug`, made invokable by a symlink
in `.claude/skills/`. Skills are client-agnostic: nothing here names a client. Per-skill mechanics
and provenance: [`../RUBRIC.md`](../RUBRIC.md).

Every skill is **REST-only** against the Cruva API with the one key in the root `.env`. None of them
needs the Cruva MCP connector (see `../CLAUDE.md`, "REST only").

## Reports

| # | Skill | What it produces |
|---|---|---|
| 1 | [Competitive gap analysis](competitor-gap-analysis/SKILL.md) | The brand against its category peers on a four-lever funnel (recruitment, retention, conversion, sales), a six-week trajectory, catalogue concentration and a fix sequence. Engine writes `gap-data.json`; `scripts/render-gap-analysis.ts` renders it. |
| 2 | [Affiliate health score](affiliate-health-score/SKILL.md) | The whole affiliate program graded in one number: five pillars against the shop's own trailing baseline plus a trend, banded Healthy / Stable / At-Risk / Critical. |
| 3 | [GMV Max creative fatigue audit](gmv-max-weekly-audit/SKILL.md) | A media buyer's weekly GMV Max read: ROAS and CPA week over week, pacing, CTR/CPM/CVR, and every creative sorted into scale / maintain / replace / cut. |
| 4 | [Weekly exec report](weekly-exec-report/SKILL.md) | The Monday exec deck: the week against the prior week, an 8-week trend, trending products and written takeaways. REST path here (the library's MCP compute step is Python and is not shipped). |
| 5 | [Sample approval](sample-approval/SKILL.md) | Rule-gated approval of pending sample requests (L30 GMV threshold, cooldown, per-run cap), Cruva's reversible Ignore on the rest. Dry run unless the config says `apply: true` and the run passes `--apply`. |
| 6 | [Creative brief](creative-brief/SKILL.md) | The creator-facing brief for one product: the shop's own winning videos torn down, merged with cited research, rendered to one page. |
| 7 | [Dark-horse outreach](dark-horse-outreach/SKILL.md) | Creators ramping fast on competitors' top products (a poach list) plus 2-3 DM drafts per creator tier. Draft only: nothing is sent, nothing is written to Cruva. |
| 8 | [Affiliate P&L forecast](forecast/SKILL.md) | Monthly P&L with the current month anchored on booked GMV plus the run rate, creator cohort, growth against scale-matched peers and last year's same period, worst / base / best at derived rates the account team can override, GMV Max as a cost with its measured response, and a growth x product-cost sensitivity grid. Rendered through `lib/report-kit`. |
| 9 | [Angle analyzer](angle-analyzer/SKILL.md) | Every creator video since a start date: transcript, hook, selling points, creative idea, tone and one theme from the client's list, plus a strong/partial/none verdict against the month's brief when `configs/briefs/<YYYY-MM>.json` exists. Stored in the client's own Supabase database. |

## Discord creator community (scaffold)

No server is built. `brand-discord-build` runs from `~/projects/creator-community-bot`; the other five
write drop files the bot reads (`NATURIUM_BOT_DATA_DIR`). Runbook: `../clients/naturium/discord/DISCORD-SETUP.md`.

- [Brand Discord build](brand-discord-build/SKILL.md): template, roles, channels, About chain, seeded content.
- [Community sync](community-sync/SKILL.md): Cruva community campaigns, participants and roster to the bot.
- [Content feedback](content-feedback/SKILL.md): queued content-review submissions into coaching DMs.
- [Trend brief](trend-brief/SKILL.md): weekly top-video breakdown as an engagement post.
- [Contest launch](contest-launch/SKILL.md): a Cruva community campaign from a brief, wallet checked first. Writes to Cruva.
- [Applicant review](applicant-review/SKILL.md): approve or reject campaign applicants on confirmation. Writes to Cruva.

## Creator email

- [Creator-community newsletter](creator-community-newsletter/SKILL.md): creator email templates as a six-artboard Claude Design canvas in Naturium's tokens (default), or a single Figma newsletter frame. Copied from the library. Mode 1's Cruva reads use the MCP, which this repo does not configure (REST only).

## Supporting

- [Anti-AI design check](anti-ai-design/SKILL.md): any designed HTML (deck, brief, newsletter, page)
  against the 20 tells of AI-generated design, ruled against the client's brand guide. A Bun lint
  for the mechanical tells plus a render pass; no key, no Cruva call
  (`bun skills/anti-ai-design/engine/anti-ai-design.ts <file.html> --config clients/<client>/configs/anti-ai-design.json`).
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
| `/weekly-exec-report` | yes | Slack connector only if `slack_channel` is set; Supabase storage env names only if you publish the deck |
| `/sample-approval` | yes | none; writes only with `apply: true` and `--apply` |
| `/angle-analyzer` | yes | `GEMINI_API_KEY` and the Supabase pair named in its config for a live run (dry run needs neither); `yt-dlp` |
| `/creative-brief` | yes | `yt-dlp`; `GEMINI_API_KEY` optional (`--no-visual` without it); `ANTHROPIC_API_KEY` optional (keyless merge otherwise) |
| `/dark-horse-outreach` | yes | `ANTHROPIC_API_KEY` optional (keyless merge otherwise) |
| `/forecast` | yes | optional peer capture built from marketplace brand search exports (Cruva MCP), committed as `clients/<client>/configs/forecast-peers.json`; `/ads/campaigns` optional (section 8 loses its campaign table without it) |
| `/cruva-probe` | yes | none |
| `/research` | no | your own web search |
| `/anti-ai-design` | no | the client's `configs/anti-ai-design.json`; a browser or PDF rasteriser to look at the render |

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
