# Naturium routines

Cloud routines for the Naturium shop (`6adba19eb9636dd660d577b0`). Every Slack message goes out as the
Clankers Slack app through `skills/weekly-exec-report/engine/lib/slack.ts`; see the library's
`docs/slack-delivery.md`.

## weekly-exec-report (deck)

| Field | Value |
|---|---|
| Name | `Naturium weekly exec report - Deck` |
| Trigger id | `trig_01D7EWbCrUcBXZZdwobKJQch` (enabled; first run 2026-11-16) |
| Schedule | Mondays 17:00 UTC (`0 17 * * 1`) |
| Connectors | Cruva (`77431e91-5231-418d-a329-a45d2f3508ab`, mcp.cruva.com, lists "Naturium US"). Nothing else |
| Repo | this one, branch `main` |
| Environment | `Naturium` `env_01SyJV2ZZD7JztCRhf8TZunb`: `Cruva_API_Key` (Naturium's key) and `Slack_Token` (Clankers); the prompt maps them to `CRUVA_API_KEY` / `SLACK_BOT_TOKEN` in a run-local `.env` |
| Delivery | `#elf-automations` `C0CFRUK6VU3` (Clankers is a member); failure notes DM Sohun `U0B5J6NH44T` |
| Prompt | [`routine-prompt.md`](routine-prompt.md), the exact prompt the trigger runs |

The prompt lives only in `routine-prompt.md`. When you change it, update the trigger with the same
text in the same change, so the file and the live routine never differ. The build steps (compute,
media, product photos, video analysis, insights, deck, number check, Slack post) are described in
`skills/weekly-exec-report/SKILL.md`.
