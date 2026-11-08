# Naturium

Engagement folder for **Naturium** (Cruva lists this shop as "Naturium US"). Everything a skill needs to run against this
client lives here; the skills themselves are client-agnostic and live in `../../skills/`.

- **Cruva shop id:** `6adba19eb9636dd660d577b0` — generated from `clients/account-map.json`, not typed by hand.
- **Plan:** scale. Note that the plan name does **not** decide API access — `/intelligence/*` is gated per key, and this account's key reads it. See `../../reference/cruva/cruva-api-notes.md` §Tier.

## Run a skill

From the **repo root**, with the shared key in the root `.env`:

```bash
bun skills/affiliate-health-score/engine/affiliate-health-score.ts \
  --config clients/naturium/configs/affiliate-health-score.json \
  --out clients/naturium/deliverables/naturium-health-score-$(date +%F).html
```

Same shape for `gmv-max-weekly-audit`. Every skill has its own command block in the repo-root
README, and every `SKILL.md` explains its inputs. All of them are REST-only.

## Layout

```
configs/        Committed. One JSON per skill; shop id is pre-filled.
notes/          Committed. brief.md is the engagement scope.
reports/        Committed. weekly-client-report markdown + Slack draft (HTML is ignored).
data/           Gitignored. Raw pulls, created on first run.
deliverables/   Gitignored. Rendered reports, created on first run.
```

A per-client `.env` is optional and only needed if this client sits on a different Cruva account
(`NATURIUM_CRUVA_API_KEY`). The shop id comes from the config above, not from the environment.
