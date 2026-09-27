# clients/_template

**This template documents the folder shape. It is not something to copy.**

Client folders are generated:

```bash
bun run scaffold-client -- --slug <new-slug>
```

Copying a folder by hand means typing a shop id by hand, and a wrong-but-valid shop id returns a
clean 200 for the wrong business. `bun scripts/check-shops.ts` fails any config whose shop id is not
in [`../account-map.json`](../account-map.json), so add the client there first and let the
scaffolder write the rest. See [`../README.md`](../README.md).

## What gets generated

```
README.md       The shop, its Cruva id, and a run command.
notes/brief.md  Engagement scope, with [FILL] fields for scope, cadence and contacts.
configs/        One JSON per skill (7). Shop id pre-filled; judgement calls left as [FILL].
.env.example    Only needed if this client sits on a different Cruva account.
reports/        Committed weekly-client-report markdown + Slack draft, created on first run.
data/           Gitignored, created on first run.
deliverables/   Gitignored, created on first run.
```

## Running a skill

From the **repo root**, with `CRUVA_API_KEY` in the root `.env`:

```bash
bun skills/<slug>/engine/<slug>.ts \
  --config clients/<client>/configs/<slug>.json \
  --out clients/<client>/deliverables/<client>-<slug>-$(date +%F).html
```

The repo-root README has the exact command for each of the seven skills.

An optional `configs/brand-tokens.json` recolours the **accent only**: `{ "accent", "accent2",
"heading_font"?, "body_font"? }`. Neutrals and the green/amber/red status tones are house-locked, so
a Critical grade never renders in the client's own brand colour. Only add one with a real source
for the hex, recorded in an `_accent_source` field. Never invent a brand colour.
