---
name: contest-launch
description: Launch a new Cruva community campaign for a client from a plain-English brief, verify the shop's wallet actually covers the budget before announcing, and hand the client's Discord bot an announcement to post via the drop-file seam. Invoke as /contest-launch <client> <brief> whenever asked to create or launch a new creator contest/campaign. Creates a real campaign — terms are always confirmed with the user first, never scheduled.
---

# Contest Launch (/contest-launch)

## Freshness (rules: [`../../reference/FRESHNESS.md`](../../reference/FRESHNESS.md))

Cruva-calling: Step-0 gate applies — check `reference/cruva/` staleness stamps;
`/cruva-probe <client>` refreshes. The announcement queue this skill writes carries the
freshness-contract envelope (`pulled_at` + `brand`) — the bot skips announcements from a stale or
wrong-brand file rather than posting them.

Turns a brief ("$500 for the top 5 creators by GMV this month, min 3 posts") into a live Cruva
campaign and a queued Discord announcement — without ever giving the bot process Cruva
credentials. See the bot repo's `src/ingest.ts` (creator-community-bot) for how the bot consumes
the output.

Not a candidate for unattended scheduling — contest terms are a business decision. Always
interactive.

## Prerequisites

- Cruva MCP connector for THIS client (two-accounts gotcha — verify before creating anything).
- `<CLIENT>_BOT_DATA_DIR` from `clients/<client>/.env`. **Stop if unset.**

## Steps

1. Confirm with the user (if any detail is ambiguous): prize structure, entry requirements,
   deadline, campaign type (leaderboard / cash / retainer — matches Cruva's community campaign
   types).
2. `create_community_campaign(shop_id, ...)` with the confirmed terms.
3. **Funding check — do this before announcing, not after:**
   - `get_community_balance(shop_id)` for current wallet balance.
   - Compare against the campaign's total possible payout (the brief's stated budget).
   - If balance < budget: **stop and tell the user** — "campaign created but underfunded by $X,
     top up before creators start earning payouts they can't be paid." Do not write the
     announcement file until this is resolved or the user explicitly says to announce anyway.
4. Write `$<CLIENT>_BOT_DATA_DIR/cruva/campaigns.json` — **append/update, don't blindly
   overwrite**: read the existing file first (if present), upsert this campaign by `id` inside the
   envelope, write the whole thing back. Envelope shape (the bot requires it):
   `{ pulled_at: <this run's ISO timestamp>, brand: <client slug>, campaigns: [{ id, name,
   announcement_text }, ...] }`. Refresh `pulled_at` on every write — the bot skips announcements
   from a file older than its staleness threshold. The bot's `posted_announcements` table tracks
   what it's already posted by `campaign_id`, so a new entry here triggers exactly one
   announcement post; re-running this skill for the same campaign with edited copy will NOT
   re-announce (edit the live Discord message manually if terms change after launch).
5. `announcement_text` should follow the researched community-announcement pattern (hook
   headline, urgency line, concrete numbers, a sign-up/details link, and a reminder to post —
   see the Goli-capture notes referenced in the bot repo's templates). Keep it
   plain-text-with-markdown — the bot posts it verbatim via `channel.send()`, no embed.

## After running

Tell the user: campaign id, funding status (funded / underfunded by $X), and that the
announcement will appear in the campaigns channel within 10 minutes (the bot's ingest cron
interval) or immediately on the bot's next restart.

## Posture

Creates a real Cruva campaign — terms confirmed with the user before `create_community_campaign`,
and the funding check gates the announcement. No payouts, no DMs, no unattended runs.
