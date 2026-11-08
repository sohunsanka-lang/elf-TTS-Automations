# Naturium Discord: setup runbook (scaffold only)

Nothing here has touched a Discord server. Every step that changes the client's server needs the
account owner's explicit go first.

## What is in place

| Piece | Where | State |
|---|---|---|
| Build skill | `skills/brand-discord-build/` (`/brand-discord-build`) | reference copy; it runs from `~/projects/creator-community-bot` |
| Ongoing ops skills | `/community-sync`, `/content-feedback`, `/trend-brief`, `/contest-launch`, `/applicant-review` | invokable; they write drop files to `NATURIUM_BOT_DATA_DIR` (community-sync, content-feedback, trend-brief and contest-launch stop when it is unset; applicant-review needs it only for decision DMs) |
| Intake | `clients/naturium/discord/intake.md` | A6, A7 and section C pre-filled from the brand guide; everything else `[BRAND TEAM: fill]` |
| Bot client folder | `creator-community-bot` branch `naturium-scaffold`, `clients/naturium/` | copied from `clients/_template`; no guild id, no channel ids, no token; not merged, not deployed |
| Not included | `/payout-run` | moves money; add only on request |

## Order of operations

1. **Intake.** Send `intake.md` to the brand team. Ship nothing until A1 to A5 are answered; aim for
   every B key answered so the server goes out in one pass (`--require-answers`).
2. **Bot app (brand team or us with their go).** A Discord application named Naturium, avatar from
   the logo PNG (A7), invited with `268536912`, role dragged under Admin. Token into the bot repo's
   `clients/naturium/.env` only.
3. **Build** from `~/projects/creator-community-bot` on `naturium-scaffold`: follow
   `/brand-discord-build` (template, scaffold `--apply`, About chain from exported guide frames,
   seed content). Brand canon comes from this repo's `clients/naturium/brand/BRAND.md`; never
   retype a hex from a slide.
4. **Wire the drop directory.** In this repo's gitignored `clients/naturium/.env` set
   `NATURIUM_BOT_DATA_DIR=<absolute path to creator-community-bot/clients/naturium/data>`. The ops
   skills write their JSON drops there; the bot reads them.
5. **Ops skills, one at a time, dry first.** `/community-sync naturium` (read-only) first.
   `/contest-launch` and `/applicant-review` write to Cruva (a campaign, approvals) and DM creators:
   each run needs the user's confirmation, per the skill.
6. **Merge** `naturium-scaffold` in the bot repo only after the server is live and checked.

## Needs from the user

- The server invite link and owner, the bot application (A1 to A5).
- Answers to section B.
- A frame export or edit link for the brand guide (the prototype cannot be screenshotted per frame).
- The logo PNG.
