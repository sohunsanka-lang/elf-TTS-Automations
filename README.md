# elf-TTS-Automations

TikTok Shop automations for e.l.f. Beauty. The first client on the roster is **Naturium**
(Cruva shop `Naturium US`). Built from TTS-Automations-Template; every report comes out of the house
presentation kit, with Naturium's accent and type from `clients/naturium/brand/`.

REST-only against the Cruva API with the one key in `.env`:

| Skill | What you get |
|---|---|
| `/competitor-gap-analysis` | The brand against its category peers on four levers, a six-week trajectory, catalogue concentration, a fix sequence |
| `/affiliate-health-score` | The affiliate program graded in one number, five pillars, Healthy / Stable / At-Risk / Critical |
| `/gmv-max-weekly-audit` | GMV Max creative fatigue audit: ROAS/CPA WoW, pacing, every creative sorted scale / hold / drop |
| `/weekly-exec-report` | The Monday exec deck (week vs prior week, 8-week trend, trending products) |
| `/sample-approval` | Rule-gated sample approval, dry run by default (`apply: false`) |
| `/angle-analyzer` | Every creator video themed (and judged against the month's brief when there is one) into a content database. Scaffold: needs a Gemini key and a Supabase project; `--dry-run` works today |
| `/anti-ai-design` | Any designed HTML checked against the 20 tells of AI-generated design, ruled against the client's brand guide; no key |

Discord creator community (scaffold, no server yet): `/brand-discord-build`, `/community-sync`,
`/content-feedback`, `/trend-brief`, `/contest-launch`, `/applicant-review`. Runbook:
[`clients/naturium/discord/DISCORD-SETUP.md`](clients/naturium/discord/DISCORD-SETUP.md).
| `/creative-brief` | The creator-facing brief for one product, from the shop's own winning videos |
| `/dark-horse-outreach` | Creators ramping fast on competitors' products, plus DM drafts per creator tier |
| `/forecast` | The affiliate P&L forecast: this month from what is booked plus the run rate, the measured GMV Max response, growth against same-size peers and last year, worst / base / best at derived rates you can override, a growth x product-cost sensitivity grid |

Details: [`skills/INDEX.md`](skills/INDEX.md). Rules and API gotchas: [`CLAUDE.md`](CLAUDE.md).
Provenance: [`RUBRIC.md`](RUBRIC.md).

## Onboard a client (15 minutes)

Prerequisites: [Bun](https://bun.sh) 1.1+ (the setup script checks for it and offers to install it),
`yt-dlp` (creative brief), `pdftoppm` from poppler (deck PDF check), Google Chrome or `CHROME_BIN`
(renders), `jq` (optional).

```bash
# 0. clone, then run setup FIRST: it checks for Bun and offers the bun.sh installer if it is missing,
#    installs every engine, enables the git hooks and creates .env from .env.example
git clone https://github.com/<org>/<Client>-TTS-Automations.git && cd <Client>-TTS-Automations
./scripts/setup.sh                        # no Bun yet? it prints: curl -fsSL https://bun.sh/install | bash
#    then paste the client's Cruva key into CRUVA_API_KEY in .env

# 2. find the shop id (read-only), add a row to clients/account-map.json, scaffold the folder
curl -s -H "x-api-key: $CRUVA_API_KEY" https://api.cruva.com/v1/account/shops | jq '.data[] | {shop_name, shop_id, plan}'
bun run scaffold-client -- --slug <client>

# 3. prove the account before trusting a run, then the gate
bun run cruva-probe -- --shop <client>
bun run check

# 4. the client's mark and accent (optional; the house look is the default)
#    clients/<client>/brand/logo.png and clients/<client>/brand/brand-tokens.json {"accent":"#…","_accent_source":"…"}
```

Fill the `[FILL]` fields in `clients/<client>/configs/*.json` and `notes/brief.md`. Ids are generated
from the roster, never typed: `scripts/check-shops.ts` refuses a config whose shop id is not on it.

## Run a skill

From the repo root (so Bun loads `.env`). Outputs land in `clients/<client>/deliverables/`
(gitignored).

```bash
C=clients/<client>/configs; D=clients/<client>/deliverables

bun skills/competitor-gap-analysis/engine/competitor-gap-analysis.ts --config $C/competitor-gap-analysis.json \
  --window-end $(date +%F) --data-out $D/gap-analysis-$(date +%F)/gap-data.json
bun scripts/render-gap-analysis.ts skills/competitor-gap-analysis/tests/fixtures \
  --data $D/gap-analysis-$(date +%F)/gap-data.json --out $D/gap-analysis-$(date +%F)/<client>-gap-analysis.html

bun skills/affiliate-health-score/engine/affiliate-health-score.ts --config $C/affiliate-health-score.json \
  --out $D/<client>-health-score-$(date +%F).html

bun skills/gmv-max-weekly-audit/engine/gmv-max-weekly-audit.ts --config $C/gmv-max-weekly-audit.json \
  --out $D/<client>-gmv-max-weekly-audit-$(date +%F).html

bun skills/weekly-exec-report/engine/weekly-exec-report.ts --client <client>   # W = 7 days ending yesterday

bun skills/sample-approval/engine/sample-approval.ts --config $C/sample-approval.json   # dry run; --apply only with apply: true

bun skills/angle-analyzer/engine/angle-analyzer.ts --client <client> --dry-run  # plan + estimate; live needs Gemini + Supabase

bun skills/creative-brief/engine/creative-brief.ts --config $C/creative-brief.json --deliverables $D --no-visual
bun scripts/render-brief.ts $D/<product-slug>-$(date +%F)

bun skills/dark-horse-outreach/engine/dark-horse-outreach.ts --config $C/dark-horse-outreach.json --window-end $(date +%F)

# growth rates left null in $C/forecast.json are derived; build the peer capture first (skills/forecast/SKILL.md step 2)
bun skills/forecast/engine/build-forecast.ts run --config $C/forecast.json \
  --out $D/forecast-$(date +%F)/<client>-affiliate-forecast.html
```

Or in Claude Code: `/weekly-exec-report <client>`, `/dark-horse-outreach <client>`, and so on.
Each `SKILL.md` walks through its own steps.

## Render any report through the kit

`lib/report-kit/` is the house presentation canon, vendored from
[`clankers-report-kit`](https://github.com/sohunsanka-lang/clankers-report-kit). A skill (or an agent
running one) produces JSON; the kit owns the HTML.

```bash
bun lib/report-kit/kit.ts pages                          # what can be rendered
bun lib/report-kit/kit.ts shape weekly-exec-report       # the data contract, read first
bun lib/report-kit/kit.ts render weekly-exec-report data.json --out report.html \
  --logo clients/<client>/brand/logo.png --brand clients/<client>/brand/brand-tokens.json
```

`render` refuses data that does not match the page shape, listing every problem. Never hand-write
report HTML; if a page needs a new component, add it in the kit and re-sync
(`bun run sync-to <this repo>` from the kit; `bun run check` here fails on a drifted copy).

## What is committed, and what is not

- **Committed:** skills, engines, configs, and for the report skills a frozen **fixture** plus a
  **golden** HTML render. The goldens are the proof each skill works: `bun run check` re-renders them offline and diffs them. Fixtures were captured from
  the Alpine USA demo shop; they are test data, not a client.
- **Not committed:** `.env`, `clients/*/data/`, `clients/*/deliverables/`.

## Posture

Read-only by default. `/sample-approval` can write to Cruva (approve qualifying requests, and use
Cruva's reversible Ignore on the rest), only when the config says `apply: true` AND the run passes
`--apply`, after a reviewed dry run; it never turns on invite-level auto-approve. `/contest-launch`
and `/applicant-review` write to Cruva and DM creators, each only on the user's confirmation.
`/angle-analyzer` writes only to the client's own content database. DMs are drafts in a file. Slack is draft-only.
