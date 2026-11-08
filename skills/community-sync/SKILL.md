---
name: community-sync
description: Pull a client shop's Cruva community campaigns, participants, balance, stats, and creator roster via the Cruva MCP, and write them as JSON (each stamped with pulled_at + brand) into the client's Discord-bot drop directory so the bot process can read them without ever holding Cruva credentials — the roster write is also what arms the bot's roster-gated /verify. Invoke as /community-sync <client> <shop_id> whenever the bot's community data needs a refresh, before any /payout-run, or when a new client's /verify roster must be armed before creators are invited. Read-only against Cruva — never approves, pays, or mutates anything.
---

# Community Sync (/community-sync)

## Freshness (rules: [`../../reference/FRESHNESS.md`](../../reference/FRESHNESS.md))

Cruva-calling: Step-0 gate applies — check `reference/cruva/` staleness stamps before trusting
tool shapes; `/cruva-probe <client>` is the refresh mechanism. This skill is itself the freshness
*source* for the bot's community data: every file it writes carries `pulled_at` (this run's sync
time) and `brand` (the client slug), which is what the bot's staleness/provenance checks read.

The seam between Claude Code (which has the Cruva MCP connector) and the Discord bot process
(which has none [VERIFY: read from the bot repo's own src/ingest.ts, not from a probe]). This skill is the
read side only: pull, write files, done. It never approves applicants or pays creators — that's
`/payout-run` and `/applicant-review`.

Candidate for a scheduled routine later (it's fully read-only and idempotent — each run overwrites
the drop files with current state), but scheduled syncs are deliberately manual for now: the bot
host is a laptop and half-reliable cron is worse than a visible manual cadence.

## Prerequisites

- Cruva MCP connector available in this session for THIS client (mind the two-accounts gotcha —
  verify the connector matches the client before writing anything).
- `shop_id` for the client (from `list_shops`).
- `<CLIENT>_BOT_DATA_DIR` resolved from the library's `clients/<client>/.env` — the absolute path
  to the bot repo's `clients/<client>/data` directory. **Stop if unset.** The drop directory is
  `$<CLIENT>_BOT_DATA_DIR/cruva/`.

## Steps

1. `list_community_campaigns(shop_id)` — get all campaigns (active + past). For each, note
   `campaign_id`, `name`, `status`.
2. For each **active** campaign: `list_campaign_participants(shop_id, campaign_id)` (paginate if
   `total_count` exceeds one page — don't rely on `rows.length`). Keep `creator_id`,
   `creator_handle`, `amount_owed`, `status`.
3. `get_community_balance(shop_id)` — wallet balance available for payouts.
4. `get_community_stats(shop_id, scope="campaigns")` — last-30-days earnings/views/videos/spend,
   for the engagement/trend context.
5. Build the creator roster: the union of every `creator_handle` seen across campaigns and
   participants (plus `search_crm_affiliates` if the client wants all known affiliates eligible to
   /verify, not just campaign participants — ask once per client and note the choice in the
   client's notes).

## Output files (write to `$<CLIENT>_BOT_DATA_DIR/cruva/`)

Every JSON file gets top-level `pulled_at` (ISO timestamp of this sync) and `brand` (the client
slug exactly as the bot's `--client` name) — the bot refuses wrong-brand files and staleness-gates
the rest.

- **`campaigns-live.json`** — `{ pulled_at, brand, campaigns: [{ id, name, status, budget,
  deadline }] }`. This is a snapshot for reference only, deliberately a DIFFERENT file from
  `campaigns.json`. The bot's ingest (`ingestCampaignAnnouncements` in the bot repo's
  `src/ingest.ts`) auto-posts to the campaigns channel any campaign id in `campaigns.json` it
  hasn't seen before — that file is `/contest-launch`'s announcement queue exclusively. Writing
  the full campaign list here under the name `campaigns.json` would make the bot try to announce
  all of them at once (found live during scenario testing 2026-08-19). Never write to
  `campaigns.json` from this skill.
- **`participants-<campaign_id>.json`** — `{ pulled_at, brand, participants: [{ creator_id,
  creator_handle, amount_owed, status }] }`, one file per active campaign. `/payout-run` reads
  these.
- **`balance.json`** — `{ pulled_at, brand, shop_id, balance, currency }`.
- **`community-stats.json`** — `{ pulled_at, brand, ...the last-30-day rollup from step 4 }`.
- **`creator-roster.json`** — `{ pulled_at, brand, handles: [...] }`, the step-5 union. **This
  file arms the bot's roster-gated `/verify`**: under `rosterGatedVerify: "on"` (production
  posture) the bot rejects every claim until this file exists, so the first run of this skill for
  a client must happen BEFORE creators are invited. Keep it complete — a handle missing here
  cannot verify, which means no payout or feedback DMs reach that creator.
- Also refresh the jsonl sidecars this skill owns nothing of — none. (Sidecars for
  `payouts-log.jsonl` etc. are written by the skills that own those files.)

## Gotchas (from prior Cruva probing — see `reference/cruva/`)

- **Budget ≠ funding.** A campaign can show a $5k budget while `get_community_balance` returns
  $0. Always report both — don't let a healthy-looking budget hide an empty wallet.
- `list_campaign_participants` pagination: use `page`/`page_size`, and trust the server's
  `total_count`, not `rows.length`, to know when you're done.
- This is a **different data source** than `/shop/stats` or the `automations`/`groups` REST
  endpoints, which have their own 100-row/paging traps — those aren't touched by this skill.

## After running

Report a one-line summary per campaign: name, participant count, total owed, wallet balance, and
flag any campaign where owed > balance (the bot's payout DM ingest will silently skip anyone it
can't identity-map, but a funding shortfall needs a human, not silent skipping). Also report the
roster size written and whether this was the client's FIRST roster write (i.e. /verify just went
from fail-closed to armed).

## Posture

Read-only against Cruva — this skill never approves, pays, DMs, or mutates anything on the
platform. Its only writes are JSON drop files into the client's bot data directory.
