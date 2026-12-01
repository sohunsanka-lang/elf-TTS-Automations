# Schedule: angle-analyzer (cloud routine template, not registered)

The engine is a deterministic Bun script; the routine only runs it once a day so the Gemini enrichment keeps up with a client's new videos, at most `maxNewPerRun` videos a run. The model in the routine makes no analysis decisions and commits nothing. Fill the `{{...}}` tokens per client; adapted from CAKES' `Content Analyzer (CAKES)` routine, which is registered disabled and has not had a cloud run yet, so the first "Run now" is the proof.

## Definition

| field | value |
|---|---|
| routine | `Angle Analyzer ({{CLIENT}})`, register **disabled** until the checklist below passes |
| cron (UTC) | `30 14 * * *`: daily 7:30am PDT (6:30am PST from 2026-11-01) |
| environment | a new environment for this client's content database only. A routine needs one at create time; never reuse an environment that carries another project's Supabase pair |
| env vars | `CRUVA_API_KEY`, `GEMINI_API_KEY`, the two names in the client config's `supabase` block (`{{SUPABASE_URL_ENV}}`, `{{SUPABASE_KEY_ENV}}`, the secret key), and `SLACK_BOT_TOKEN` (or `Slack_Token`) for the owner's spend-cap note. Nothing else |
| network allowlist | `api.cruva.com`, `{{SUPABASE_HOST}}`, `generativelanguage.googleapis.com`, `slack.com` (the owner's spend-cap note), and the hosts yt-dlp downloads from: `tiktok.com`, `www.tiktok.com`, `*.tiktokcdn.com`, `*.tiktokcdn-us.com`, `*.tiktokv.com`, `*.tiktokv.us` (the CSC routine needed exactly these, 2026-10-11), and `*.tiktok.com` for the TikTok page's `playAddr` backup download (2026-11-13: the engine reads the TikTok page before yt-dlp; a deleted post is restricted at once, and `playAddr` downloads a live post yt-dlp fails on; see `engine/lib/media/tiktok-page.ts`). Plus GitHub for the yt-dlp binary download: `github.com`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com` (the release redirect has used both of the latter). **Untested in the cloud sandbox:** the first "Run now" must show a non-zero curl_cffi count in step 1 |
| repo | the client repo (`{{REPO_URL}}`), cloned fresh each run (so the seeded spend ledger on `main` is what runs) |
| connectors | `Supabase` only, named explicitly (omitting `mcp_connections`, or passing an empty list, attaches every connector). The engine talks to the database over REST |
| tools | `Bash`, `Read` |
| model | `claude-sonnet-5-5` |
| output | rows in the client's content database; `clients/{{CLIENT}}/deliverables/angle-analyzer-<date>/` stays in the sandbox. Nothing is committed and nothing is posted in a client channel. One DM to the owner (`{{OWNER_SLACK_USER_ID}}`) only when the weekly spend cap stopped a run with videos still waiting |
| run time | the engine stops itself: `maxRunMinutes` in the client config (optional, default 25, which is also the most it accepts). A cloud routine moves a command to the background when the Bash tool's timeout passes and kills it 30 minutes later; a killed engine writes no `run.json`. No new video starts after 80% of the budget, the run exits 3 with `stopKind: "time"`, and the rest stay pending. At roughly 40 videos a minute that is about 800 videos a run |
| spend | the engine's own cap, `spend.maxUsdPerWeek` per ISO week, seeded from the database's append-only `spend_ledger` so a fresh clone still sees every charge |
| overlap | the engine takes the database lock (`run_lock`) first; a run that starts while another holds it (a second routine fire, or a local run) exits 0 without doing anything. The lease lapses 30 minutes after the last finished video |

## Before enabling

1. The schema is applied (`supabase/migrations/20261108_angle_analyzer_init.sql`, see
   `supabase/README.md`) and all five tables (`videos`, `video_analyses`, `spend_ledger`, `run_lock`, `runs`) answer 200 over REST.
2. The environment above exists with the four variables and the allowlist; swap it in with
   `RemoteTrigger update {job_config.ccr.environment_id}`.
3. One local `--limit 30` live run from `main` has written rows and five of them were spot-checked
   against the videos.
4. "Run now" once from the routine page; check `get_run_log` for blocked hosts, then enable.

## Prompt (registered verbatim; edit here, then `RemoteTrigger update` and diff)

```text
AUTHORIZATION: {{OWNER_NAME}} (Slack user {{OWNER_SLACK_USER_ID}}) owns this routine, this repo and the Clankers Slack app (bot token in SLACK_BOT_TOKEN or Slack_Token). A DM of the engine's owner-alert.txt to them, when the engine wrote one, is an intended, approved purpose of this run.

You are the scheduled runner for the {{BRAND}} /angle-analyzer engine in this repository. The engine makes every decision; you only run the commands below, in order, with Bash. Never print the value of any environment variable. Never edit, commit or push any file. Do not call any MCP tool.

1. Setup:
   export PATH="$HOME/.bun/bin:$PATH"; command -v bun >/dev/null || (curl -fsSL https://bun.sh/install | bash); bun --version
   git fetch origin main && git checkout -B main origin/main
   for v in CRUVA_API_KEY GEMINI_API_KEY {{SUPABASE_URL_ENV}} {{SUPABASE_KEY_ENV}}; do if [ -n "${!v}" ]; then echo "$v set"; else echo "$v MISSING"; fi; done
   If any variable is MISSING, or bun or the checkout fails, stop and report which.
   mkdir -p "$HOME/bin"; case "$(uname -m)" in x86_64) A=yt-dlp_linux;; aarch64|arm64) A=yt-dlp_linux_aarch64;; *) A=;; esac; test -n "$A" && curl -fsSL -o "$HOME/bin/yt-dlp" "https://github.com/yt-dlp/yt-dlp/releases/latest/download/$A" && chmod +x "$HOME/bin/yt-dlp"; export PATH="$HOME/bin:$PATH"; yt-dlp --version; yt-dlp --list-impersonate-targets | grep -c curl_cffi
   (This is yt-dlp's own standalone release binary, which bundles curl_cffi, so there is nothing to install with a package manager. TikTok refuses downloads without curl_cffi impersonation. If yt-dlp is missing or the count is 0, say so; the run still goes ahead and the affected videos retry tomorrow.)

2. Run the engine:
   bun skills/angle-analyzer/engine/angle-analyzer.ts --client {{CLIENT}} > /tmp/ca.log 2>&1; echo "exit=$?"; tail -30 /tmp/ca.log
   Run it with the Bash tool's timeout at its maximum. The engine ends itself within about 25 minutes. If the command moves to the background, wait for it to finish; never start it a second time. If it was killed or never printed exit=, report that as a failure: the cloud stopped the command at its time limit; every video it finished is saved.
   Exit 0 = finished. Exit 3 = stopped early, which is not a failure; the rest stay pending for tomorrow. Print why with: bun -e 'console.log(JSON.parse(await Bun.file(process.argv[1]).text()).result.stopKind ?? "")' clients/{{CLIENT}}/deliverables/angle-analyzer-<today, UTC>/run.json (spend-cap, gemini-quota or time).
   Then, on exit 0 or 3: D=clients/{{CLIENT}}/deliverables/angle-analyzer-<today, UTC>; if [ -f $D/owner-alert.txt ]; then bun skills/weekly-exec-report/engine/lib/slack.ts dm --user {{OWNER_SLACK_USER_ID}} --text-file $D/owner-alert.txt && echo owner-alert=sent || echo owner-alert=FAILED; else echo owner-alert=none; fi
   That note is for the owner only. Send it only with that command; never use Zapier or the Slack connector. On owner-alert=FAILED, quote the command's FAIL line in the report. Exit 1 = an error, or a fault the engine stopped on (the spend ledger unreachable, the run lock taken over, charges left unrecorded): report it as a failure and quote the reason.

3. Report: read clients/{{CLIENT}}/deliverables/angle-analyzer-<today, UTC>/run.json. End with one short summary: exit code and stopKind; whether the owner alert was sent; videos analysed this run by source (cruva / gemini / caption); brief re-judges and confirm calls when the log shows them; restricted, failed and still pending; run cost and week-to-date cost; Cruva request count and rate-limit waits. If the run errored, quote the first error line from /tmp/ca.log. If any request was blocked by the sandbox ("request blocked" or "connect_rejected"), name the host so it can be added to the environment's allowlist.
```

## If it did not run

`RemoteTrigger get` (enabled, `next_run_at`), then `list_runs` + `get_run_log`. A fire refused
before a session existed leaves no run row. The engine is safe to re-run at any time: analysis is
stored once per video and a second run picks up only what is still pending.
