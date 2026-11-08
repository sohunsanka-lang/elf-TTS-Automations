---
name: sample-approval
description: Work a TikTok Shop brand's Cruva sample-request queue by the brand's own guardrails — approve one request per creator at or over an L30 affiliate GMV threshold (default $5k) who has had no sample approved inside a cooldown window (default 183 days), picking their best-selling product, and ignore every other request with Cruva's reversible Ignore (never a rejection) — on a schedule, with zero model tokens, a per-run approval cap, a dry-run default, and a committed report of every decision. Invoke as /sample-approval <client> [--apply] whenever a client wants sample approvals automated, a sample queue cleared by rules, or "approve $5k+ creators who haven't had a sample in 6 months".
---

# Sample approval (/sample-approval)

> Freshness: verified 2026-10-03 · method: live-probe · scope: `/affiliate/samples/{list,approve,ignore,unignore}` on the first production client shop; findings in `reference/cruva/CHANGELOG.md` 2026-10-03

## Freshness (rules: [`../../reference/FRESHNESS.md`](../../reference/FRESHNESS.md))

- Vendor: cruva. Depends on `POST /affiliate/samples/list`, `/affiliate/samples/approve` and
  `/affiliate/samples/ignore` (`../../reference/cruva/`, CHANGELOG 2026-10-03).
- Step 0: if that CHANGELOG entry is past the FRESHNESS threshold, re-probe the five facts below on
  the client's shop before the first `--apply` run.
- Any failed call, or a 2xx with an unexpected shape, is a FAILURE: the engine throws (schema drift,
  missing `has_more`, missing write count) rather than guess.
- Known drift surface (all probed 2026-10-03):
  - `med_gmv_revenue` on the list row is the creator's platform-wide L30 affiliate GMV (the tier
    basis), and can be `null`.
  - `filters.handle` is a substring match, and there is no creator filter (probed 2026-10-03:
    `creator_id`, `creator_ids`, `creator_oecuid` are ignored). The engine matches history by exact
    `creator_id` and sweeps `filters.approval_time` week by week.
  - The row's **status** decides whether it was an approval; `sample_approved` is not used on its
    own. On the first production shop the timestamp appeared only on post-approval statuses and on
    some Canceled rows (measured 2026-10-03), so status and timestamp agree there. The status rule is
    a defensive choice, not a fix for observed bad data.
  - Rows imported from before a shop joined Cruva can show a post-approval status with no
    `sample_approved`.
  - The ignore route `POST /affiliate/samples/ignore {apply_ids}` → `{data:{updated_count}}` is
    absent from the API spec (probed 2026-10-03). `/unignore` reverses it.

Each run produces a markdown run record for a human to read, plus one optional Slack line with the
approved count. The question it answers: which pending sample requests meet the brand's guardrails,
and were they approved?

## What it produces

- `clients/<client>/reports/sample-approval-<date>.md` (applied), `-dryrun.md` or `-FAILED.md`,
  committed. It holds:
  - counts;
  - approve, cooldown, extra-request and under-threshold tables, each row with handle, L30 GMV,
    TC/Open source, product/variant, last approval and apply_id;
  - a "left for a human" list;
  - a one-line callout for approved creators whose last sample is `Overdue`. This is information
    only and is not a rule.
- `clients/<client>/deliverables/<report name>-<mode>.{inputs,run,plan}.json` (gitignored): the
  raw pulled rows, the versioned run record (`lib/run-record.ts`, which links the report and lists
  every request left for a human under `degraded`), and the full decision plan. A second run on the
  same day gets a timestamped name and overwrites nothing.
- When `SLACK_WEBHOOK_URL` is set, one line per successful run:
  `<Brand> sample approvals, Tue, Oct 6: 10 samples approved.` No handles, GMV or failures go to the
  client channel.

## Rules (in order, per `To Review` request)

Already-ignored or hidden requests are left alone.

1. Handle on `exempt_handles` → **leave** for a human.
2. L30 GMV not returned → **leave**. Missing GMV is never read as $0.
3. Handle so short its history can't be paged (more than 1,000 rows) → **leave**, and that
   creator's other requests are left as well.
   A qualifying request with no handle returned → **leave** (history can't be looked up).
4. L30 GMV < `threshold_l30_gmv` → **ignore**.
5. An approval for this creator on or after today − `cooldown_days` → **ignore**. "Approval" means
   a post-approval status, or a Canceled request whose product actually shipped or arrived. A
   cancel before shipping is not a sample given. An undated approval is placed at the
   latest it could have happened. Every pending request expires 7 days after it is made, and the
   longest request-to-approval lag seen in 316 approvals was 6.9 days, so the estimate is the
   request date + 14 days.
6. Otherwise approve **one** request per creator: highest `units_sold` product, then the oldest
   request. Their other requests → **ignore**.
7. More approvals than `max_approves_per_run` → the run stops before any write.

Rules 4–6 are the guardrails agreed with the first client. Thresholds live in config. A brand that
wants under-threshold requests left for a human rather than ignored needs a code change in
`lib/decide.ts`; it isn't a config switch today.

## Prerequisites

- `clients/<client>/configs/sample-approval.json`, copied from `engine/config.example.json`. Fill
  every `[VERIFY]`. The shop id must be Cruva's 24-hex internal id; the engine refuses anything
  else.
- The client's Cruva key in `.env`. The engine reads it as `CRUVA_API_KEY`, or as the variable
  named by `--api-key-env <VAR>`.
- Bun + TypeScript. Run `bun install` inside `engine/` once (typecheck/test only; the run itself has
  no dependencies).

### Dependencies

| Dependency | Kind | Required? | When absent |
|---|---|---|---|
| `--config <path>` | flag | required | run stops: "--config … is required" (no default path) |
| `CRUVA_API_KEY` or `--api-key-env <VAR>` | env var | required | run stops naming the variable; a `-FAILED.md` saying nothing was written lands in `reports/` |
| config keys `brand, cruva_shop_id, timezone, threshold_l30_gmv, cooldown_days, max_approves_per_run, exempt_handles, apply` | config | required | named error per key; bad shop id or unknown timezone refused |
| `SLACK_WEBHOOK_URL` | env var | optional | no Slack post; a failed post never fails the run |
| `--apply` | flag | optional | dry run: pulls and decides, writes nothing to Cruva |

## Step 0: anchor

Today is the date in the config `timezone`. Cutoff = today − `cooldown_days`. Say whether this run
is a dry run (the default) or will write: it writes only with `apply: true` in config **and**
`--apply`.

## Step 1: dry run first, always

```bash
bun --env-file=clients/<client>/.env skills/sample-approval/engine/sample-approval.ts \
  --config clients/<client>/configs/sample-approval.json [--api-key-env <CLIENT>_CRUVA_API_KEY]
```

API calls per run:
- 1–2 for the queue;
- if anyone clears the threshold, about 45 for the approval sweep across a 6-month window;
- one per qualifying creator for their handle history.

It takes roughly 30–45 seconds. Read the `-dryrun.md` with the client before turning on writes.

## Step 2: go live

Set `"apply": true` and run with `--apply`. Writes happen in a fixed order:
1. Approvals go first, in chunks of 50. If Cruva confirms fewer than it was sent, the run stops and
   ignores nothing.
2. Then the ignores.

A non-zero exit means a failure. Read the `-FAILED.md`, check the queue in Cruva, and only then
re-run. A re-run is safe, because handled requests leave the To Review queue.

## Step 3: schedule

Use GitHub Actions, not a Claude routine. The engine has no judgment step, so a run costs zero
tokens. Copy `deploy/github-workflow.yml` into the client repo; `routine.md` has the setup and
go-live checklist.

## Presentation

A markdown run record, not a styled deliverable. It's the audit trail, so tables are fine and every
row carries its apply_id. The Slack line is the only client-facing output and stays one sentence.

## Operating constraints / Data-basis rules

- **Queue over 1,000 requests.** The list route can't page past 1,000. That run decides every
  request at or over the threshold (fetched with `filters.affiliate_performance.min_gmv`, which
  returned exactly the qualifying rows when probed 2026-10-03) plus the first 1,000 of the queue.
  The rest wait for the next run, and both the report and the run record say so.
- **Known blind spot.** If a creator renamed after an approval that has no date (rows from before the
  shop joined Cruva), neither the handle query nor the dated sweep can link them. There is no
  creator filter (probed 2026-10-03), so the engine can't see that approval.

- `med_gmv_revenue` is platform-wide L30 GMV, **not** GMV with this brand. Say so to the client;
  most qualifiers have $0 with the brand.
- Approval history is judged by status, never by `sample_approved` alone (see Freshness).
- No fabrication: a missing GMV, an unpageable history or an unknown shape leaves the request for a
  human or fails the run. It never becomes a guess.
- A half-success is a failure. A write that confirms fewer ids than it sent stops the run and is
  reported with Cruva's confirmed counts.

## Routine

Scheduled Tue + Thu by default, via GitHub Actions (`deploy/github-workflow.yml`, documented in
`routine.md`). There is no Claude cloud routine.

## Posture

This is a **rule-gated ACTION** skill, unlike the read-only default:
- It approves, which ships product and is irreversible, and it ignores, which is reversible.
- Both happen only with config `apply: true` AND `--apply`, capped by `max_approves_per_run`.
- It never rejects, never permanently ignores a creator, and never touches automations or invites.
- It is not invite-level `auto_approve_free_samples`; that stays off.

The client's written sign-off on the rules, plus one reviewed dry run, are the human gate before
`apply: true`.

## Tests

`cd skills/sample-approval/engine && bun test` runs 97 tests with fake fetchers and no network:
- every rule and the cutoff boundary;
- status-vs-timestamp approvals, undated history, substring-handle history, the renamed-creator
  sweep and window halving;
- the cap, a dry run making zero writes, approve-before-ignore, partial-write counts, schema drift
  and paging;
- the Slack line, config validation, the run record, and CLI failure paths (no config, no key).
