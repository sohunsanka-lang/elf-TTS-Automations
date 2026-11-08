# Schedule: sample-approval (GitHub Actions, not a Claude routine)

The engine is a deterministic Bun script with no judgment step, so it runs on a **GitHub Actions
cron** in the client repo instead of a Claude Code cloud routine. A run costs zero model tokens. The
Cruva key lives in a repo secret instead of a cloud sandbox, which can't see `.env`. Decided
2026-10-03 on the first deployment.

## Definition

| field | value |
|---|---|
| workflow | copy `deploy/github-workflow.yml` to `<client-repo>/.github/workflows/sample-approval.yml`, replace `<client>` |
| cadence | Tuesday + Thursday, 9am America/Los_Angeles (the first client's agreed cadence; edit the crons for another) |
| cron (UTC) | `0 16 * * 2,4` (9am PDT) + `0 17 * * 2,4` (9am PST). A gate step lets only the one matching the current DST state run, keyed on which cron fired, so a late GitHub run is never dropped |
| command | `bun skills/sample-approval/engine/sample-approval.ts --config clients/<client>/configs/sample-approval.json --apply` |
| on/off switch | `"apply"` in the client config. While it is `false`, scheduled runs are dry runs |
| manual run | Actions → sample-approval → Run workflow. `mode: dry-run` (default) never writes, and `post_slack` defaults to off |
| secrets | `CRUVA_API_KEY` (required), `SLACK_WEBHOOK_URL` (optional) |
| output | commits `clients/<client>/reports/sample-approval-<date>[-dryrun\|-FAILED].md` as `github-actions[bot]`; the run record JSONs are a 90-day run artifact |
| Slack | one line per successful scheduled run with the approved count. Failures are not posted; GitHub emails the workflow owner on a failed scheduled run |
| cost | about 3 billed Actions minutes per run day (the job, the twin cron's gate-only job, and the client repo's CI on the report commit). That's about 25 min/month at Tue + Thu, well inside the free tier |

## Setup checklist

1. Copy `skills/sample-approval/` into the client repo (see `README.md`), add the workflow, and
   commit the client config with `"apply": false`.
2. Set the secrets:
   `gh secret set CRUVA_API_KEY --repo <owner>/<repo>`, then optionally `SLACK_WEBHOOK_URL`.
3. Prove the workflow before relying on the cron. Scheduled and manual runs only exist once the file
   is on the default branch. To prove it on a branch first:
   - add a temporary `push: { branches: [<branch>], paths: [.github/workflows/sample-approval.yml] }`
     trigger;
   - push, and check every step went green, the report was committed and nothing posted to Slack;
   - remove the trigger.
4. Review the dry-run table with the client and fill `exempt_handles`.
5. Go live: set `"apply": true` and commit. To pause, set it back to `false` or disable the workflow.
