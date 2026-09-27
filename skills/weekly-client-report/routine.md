# Routine: weekly-client-report

> **UNREGISTERED.** A cloud routine has no local .env, and the Cruva connector available to routines
> does not see Alpine USA. Register only after a connector that sees this shop exists.

The schedule slot for this skill. A **routine** is a Claude Code cloud agent that fires on a cron,
clones the repo from GitHub into a sandbox, and runs the prompt below with zero local context. It
cannot see your machine, your `.env`, or Doppler. It can use **claude.ai connectors** and whatever is
committed in the repo.

This skill's engine is REST and needs `CRUVA_API_KEY`, which a routine does not have. Two ways to
unblock it, either of which must be proven before registering:

1. A Cruva connector that sees the client's shop is attached to the routine, and the prompt is
   switched to the library's MCP-only procedure (`Automations-for-Customers/skills/weekly-client-report`).
2. The routine environment gains a secret store the engine can read.

Until then, run it locally each Monday (`/weekly-client-report <client>`).

Register with `/schedule` (create). Record the routine id in the client's
`clients/<client>/routines.md`. Manage or delete at https://claude.ai/code/routines.

## Definition (template for `alpine-usa`)

| field | value |
|---|---|
| routine name | `alpine-usa-weekly-client-report` |
| cadence | weekly, Monday 8am America/Los_Angeles |
| cron (UTC) | `0 15 * * 1`: UTC does not shift with DST, so this is 8am PDT / 7am PST |
| model | `claude-sonnet-5` |
| repo | this repo's GitHub remote |
| connectors | a Cruva connector that sees the shop (none exists yet); add `Slack` when `slack_channel` is set |
| allowed tools | `Bash, Read, Write, Edit, Glob, Grep` |
| output | `clients/<CLIENT>/reports/weekly-client-report-<date>.md` and `.slack.md`, committed to `main` |
| secrets | `CRUVA_API_KEY` (not available to routines today: the blocker) |

## Cloud prompt

Self-contained. Replace `<CLIENT>`, `<SHOP_ID>` when instantiating.

```text
You are running the /weekly-client-report skill from this repository on a schedule for client <CLIENT>.

Read skills/weekly-client-report/SKILL.md fully and follow it exactly, including its Presentation
section. The client config is clients/<CLIENT>/configs/weekly-client-report.json (shop id
<SHOP_ID>). The run date is today in America/Los_Angeles; the window is the 7 days ending yesterday,
the prior window is the 7 days before that.

Run, from the repo root:
  bun install --cwd skills/weekly-client-report/engine
  bun skills/weekly-client-report/engine/weekly-client-report.ts \
    --config clients/<CLIENT>/configs/weekly-client-report.json --date <today> --no-html

If the engine exits non-zero (any call denied, erroring, or returning a shape it does not expect),
STOP: write clients/<CLIENT>/reports/weekly-client-report-<date>-FAILED.md saying which call failed
and how (the engine's error text, with no key in it), commit that, and end. Never produce a report
with invented, estimated, or zero-filled numbers.

Output: the engine writes clients/<CLIENT>/reports/weekly-client-report-<date>.md and .slack.md. If
they already exist, the engine overwrites them; a rerun on the same date replaces the day's report.
Before committing, run `git checkout -B main origin/main` (the sandbox clone is a detached HEAD, and
`git push` from it fails). Commit only those two files to main with the message
"weekly-client-report: <CLIENT> <date>" and `git push origin main`. Do not add any Co-Authored-By,
Claude-Session, or other trailer to the commit.

Slack: if slack_channel in the config is null, skip Slack entirely. If it is set, stage the contents
of the .slack.md with slack_send_message_draft to that channel. Never call slack_send_message.

Do not touch any other file. Do not call any write or ACTION endpoint or tool (no DMs, no sample
approve/reject, no automation, workflow, or campaign changes).
```

## Proving it (when unblocked)

1. Run by hand locally against `clients/<client>` for the target Monday; keep the md as the
   reference output. (Done 2026-09-24: `clients/<client>/reports/weekly-client-report-2026-09-24.md`.)
2. Create the routine via `/schedule` with the connectors above; run it now; read the run log. Look
   for permission denials and for whether the push landed.
3. Only then record the routine id in `clients/<client>/routines.md`.
