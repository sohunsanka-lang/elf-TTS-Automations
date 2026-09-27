# TTS-Automations-Template

The starting point for every client's TikTok Shop automations repo. Click **Use this template**,
add the client's shop to the roster, scaffold, run. Every report it produces comes out of the
house presentation kit, so the first deliverable looks like the fiftieth.

Seven skills, all REST-only against the Cruva API, each with a frozen fixture and a golden render:

| Skill | What you get |
|---|---|
| `/competitor-gap-analysis` | The brand against its category peers on four levers, a six-week trajectory, catalogue concentration, a fix sequence |
| `/affiliate-health-score` | The affiliate program graded in one number, five pillars, Healthy / Stable / At-Risk / Critical |
| `/gmv-max-weekly-audit` | GMV Max creative fatigue audit: ROAS/CPA WoW, pacing, every creative sorted scale / hold / drop |
| `/biweekly-client-deck` | The 13-page biweekly account review PDF |
| `/weekly-client-report` | The Monday week-in-review plus a five-line Slack draft |
| `/creative-brief` | The creator-facing brief for one product, from the shop's own winning videos |
| `/dark-horse-outreach` | Creators ramping fast on competitors' products, plus DM drafts per creator tier |

Details: [`skills/INDEX.md`](skills/INDEX.md). Rules and API gotchas: [`CLAUDE.md`](CLAUDE.md).
Provenance: [`RUBRIC.md`](RUBRIC.md).

## Onboard a client (15 minutes)

Prerequisites: [Bun](https://bun.sh) 1.1+, `yt-dlp` (creative brief), `pdftoppm` from poppler
(deck PDF check), Google Chrome or `CHROME_BIN` (renders), `jq` (optional).

```bash
# 1. make the repo from this template on GitHub, then
git clone https://github.com/<org>/<Client>-TTS-Automations.git && cd <Client>-TTS-Automations
cp .env.example .env                      # paste the client's Cruva key into CRUVA_API_KEY
bun run install-engines
git config core.hooksPath .githooks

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
(gitignored) except the weekly report, which lands in `clients/<client>/reports/`.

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

bun skills/biweekly-client-deck/engine/biweekly-client-deck.ts --config $C/biweekly-client-deck.json \
  --out $D/biweekly-client-deck-$(date +%F).html --window-end $(date +%F)

bun skills/weekly-client-report/engine/weekly-client-report.ts --config $C/weekly-client-report.json --date $(date +%F)

bun skills/creative-brief/engine/creative-brief.ts --config $C/creative-brief.json --deliverables $D --no-visual
bun scripts/render-brief.ts $D/<product-slug>-$(date +%F)

bun skills/dark-horse-outreach/engine/dark-horse-outreach.ts --config $C/dark-horse-outreach.json --window-end $(date +%F)
```

Or in Claude Code: `/weekly-client-report <client>`, `/dark-horse-outreach <client>`, and so on.
Each `SKILL.md` walks through its own steps.

## Render any report through the kit

`lib/report-kit/` is the house presentation canon, vendored from
[`clankers-report-kit`](https://github.com/sohunsanka-lang/clankers-report-kit). A skill (or an agent
running one) produces JSON; the kit owns the HTML.

```bash
bun lib/report-kit/kit.ts pages                          # what can be rendered
bun lib/report-kit/kit.ts shape weekly-client-report     # the data contract, read first
bun lib/report-kit/kit.ts render weekly-client-report data.json --out report.html \
  --logo clients/<client>/brand/logo.png --brand clients/<client>/brand/brand-tokens.json
```

`render` refuses data that does not match the page shape, listing every problem. Never hand-write
report HTML; if a page needs a new component, add it in the kit and re-sync
(`bun run sync-to <this repo>` from the kit; `bun run check` here fails on a drifted copy).

## What is committed, and what is not

- **Committed:** skills, engines, configs, the weekly report's markdown + Slack draft, and for every
  skill a frozen **fixture** plus a **golden** HTML render. The goldens are the proof each skill
  works: `bun run check` re-renders all seven offline and diffs them. Fixtures were captured from
  the Alpine USA demo shop; they are test data, not a client.
- **Not committed:** `.env`, `clients/*/data/`, `clients/*/deliverables/`.

## Posture

Read-only. Nothing here sends a DM, approves a sample, toggles an automation, or writes to Cruva.
The weekly Slack message is a draft, and the DMs are drafts in a file.
