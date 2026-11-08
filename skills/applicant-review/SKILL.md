---
name: applicant-review
description: Review pending applicants on a client's invite-only Cruva community campaign, recommend approve/reject from their Cruva creator data, and — per the user's confirmation — approve or reject them, queueing Discord decision DMs through the bot's drop-file seam when that notification path is chosen. Invoke as /applicant-review <client> <campaign_id> whenever an approval-gated campaign has a pending queue.
---

# Applicant Review (/applicant-review)

## Freshness (rules: [`../../reference/FRESHNESS.md`](../../reference/FRESHNESS.md))

Cruva-calling: Step-0 gate applies — check `reference/cruva/` staleness stamps;
`/cruva-probe <client>` refreshes. When the DM notification path is used, this skill maintains the
`applicant-decisions.meta.json` sidecar every run (the bot annotates stale decision DMs).

For campaigns with `require_approval=true`. Approvals/rejections are reversible in the sense that
a rejected creator can reapply, but still ask before acting — this changes who's in the program.

## Prerequisites

- Cruva MCP connector for THIS client (two-accounts gotcha).
- `<CLIENT>_BOT_DATA_DIR` from `clients/<client>/.env` if the Discord-DM notification path will be
  used.

## Steps

1. `list_campaign_participants(shop_id, campaign_id, status="pending")` — the applicant queue.
2. For each applicant, pull enough Cruva creator context to judge fit — prior GMV, follower count,
   content category, whatever `get_creator_data` / `search_crm_affiliates` surfaces for that
   `creator_id`. Don't over-fetch; this should stay fast for a queue of a dozen+ applicants.
3. Present a table with a recommendation per applicant (approve / reject / unsure) and the reason,
   then ask the user to confirm each recommendation or override it. Batch-confirm is fine here
   (unlike `/payout-run`) since no money moves — but still surface every recommendation, don't
   silently auto-approve.
4. `set_campaign_participant_status(shop_id, campaign_id, creator_id, status="approved" |
   "rejected")` per the user's decision.

## Gotcha

**Approval SMS notifications only fire when approving from the Cruva dashboard, not via this
API call.** So an approval here is silent to the creator unless something else notifies them.
Two options, pick with the user: (a) approve here and separately queue a Discord DM — append to
`$<CLIENT>_BOT_DATA_DIR/cruva/applicant-decisions.jsonl` (one line per decision:
`{ campaign_id, creator_id, tiktok_handle, decision: "approved" | "rejected", timestamp }`, same
append-only pattern as `payouts-log.jsonl`) and update
`applicant-decisions.meta.json` (`{ pulled_at, brand }`) whether or not new lines were added; or
(b) tell the user to also click approve in the dashboard for the SMS. Don't leave a batch of
"approved but never told" creators — always resolve this explicitly with the user before
finishing.

## After running

Summarize: N approved, M rejected, and confirm which notification path was used for the approved
group.

## Posture

Changes program membership — every approve/reject sits behind the user's explicit per-batch
confirmation with all recommendations surfaced. No money moves; DMs are queued only via the bot
seam and only when that path was chosen with the user.
