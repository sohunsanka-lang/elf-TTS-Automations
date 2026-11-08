# sample-approval: deploy guide

Automates a TikTok Shop brand's Cruva sample-request queue by rules:
- **approve** one request per creator at **$5k+ L30 affiliate GMV** who has had **no sample approved
  in the last 6 months**;
- **ignore** everything else (reversible, nothing sent to the creator);
- runs **Tue + Thu at 9am PT** on GitHub Actions, at **zero model tokens**;
- posts **one Slack line** with the approved count.

First built and live for one client on 2026-10-03; this folder is the client-agnostic copy. Rules
and procedure: [`SKILL.md`](SKILL.md). Schedule: [`routine.md`](routine.md).

## What's in here

```
SKILL.md                     the skill: rules, dependencies, steps, posture
routine.md                   GitHub Actions schedule + setup / go-live checklist
deploy/github-workflow.yml   copy into the client repo's .github/workflows/
engine/
  sample-approval.ts         entrypoint (CLI)
  config.example.json        per-client config; copy to clients/<client>/configs/
  lib/decide.ts              the rules, one pure function (the part to read first)
  lib/cruva.ts               Cruva REST: list / approve / ignore, approval sweep, retries
  lib/render.ts              markdown run record
  lib/slack.ts               the one-line Slack count
  lib/run-record.ts          inputs snapshot + versioned run record (library standard)
  lib/api-guard.ts           schema-drift guard (library standard)
  tests/                     97 tests, no network
```

## Retrieve it

```bash
cd ~/projects/Automations-for-Customers && git pull
ls skills/sample-approval
```

## Deploy to a new client (about 15 minutes)

```bash
# 1. copy the skill into the client repo
CLIENT=<client>; REPO=~/projects/<Client-Repo>
mkdir -p "$REPO/skills" "$REPO/.claude/skills"
cp -R ~/projects/Automations-for-Customers/skills/sample-approval "$REPO/skills/"
rm -rf "$REPO/skills/sample-approval/engine/node_modules"
(cd "$REPO" && ln -s ../../skills/sample-approval .claude/skills/sample-approval)

# 2. client config: fill brand + Cruva's 24-hex shop id (dashboard → shop → View Info); keep apply:false
mkdir -p "$REPO/clients/$CLIENT/configs"
cp "$REPO/skills/sample-approval/engine/config.example.json" "$REPO/clients/$CLIENT/configs/sample-approval.json"

# 3. tests + a live dry run (reads only)
(cd "$REPO/skills/sample-approval/engine" && bun install && bun test)
(cd "$REPO" && bun --env-file=.env skills/sample-approval/engine/sample-approval.ts \
   --config clients/$CLIENT/configs/sample-approval.json)
#    → clients/<client>/reports/sample-approval-<date>-dryrun.md: review it with the client

# 4. schedule: workflow + secrets
mkdir -p "$REPO/.github/workflows"
sed "s/<client>/$CLIENT/g" "$REPO/skills/sample-approval/deploy/github-workflow.yml" \
  > "$REPO/.github/workflows/sample-approval.yml"
gh secret set CRUVA_API_KEY --repo <owner>/<repo>        # paste the client's key
gh secret set SLACK_WEBHOOK_URL --repo <owner>/<repo>    # optional: client channel webhook

# 5. go live after sign-off: "apply": true in the config, commit, push
```

If the client repo has a `bun run check` or CI engine list, add
`skills/sample-approval/engine` to it (typecheck + `bun test`).

## Confirm with the client before going live

- **Their guardrails.** The defaults are $5k L30 GMV, 183-day cooldown and one request per
  creator. Change them in the config.
- **What "L30 GMV" means.** It is the creator's platform-wide 30-day GMV (the TikTok tier basis),
  not GMV with this brand.
- **Under-threshold requests are ignored, not rejected and not left pending.** If a brand wants
  them left for a human, that's a code change in `lib/decide.ts`.
- **Any VIP handles to keep manual.** These go in `exempt_handles`.
- **Where the Slack line goes.** That's the webhook's channel. It only says
  "N samples approved."

## Make a Slack webhook

Go to api.slack.com/apps → Create New App → From scratch → pick the workspace. Then Incoming
Webhooks → On → Add New Webhook to Workspace → pick the channel → copy the URL into the
`SLACK_WEBHOOK_URL` secret.
