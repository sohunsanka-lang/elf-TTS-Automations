---
name: dark-horse-outreach
description: Scouts competitors' top products for creators whose sales are ramping fast week over week but who are not yet established, outputs a poach list (CSV + house-format HTML) and 2-3 DM drafts per creator tier (micro, mid, big). Draft only, never sends anything, and makes no Cruva writes (only read calls to intelligence product search and product creators). Invoke as /dark-horse-outreach <client> whenever asked to find competitor creators to poach, build a dark-horse list, or draft recruitment DMs for creators growing on a rival's product.
---

# Dark horse outreach (/dark-horse-outreach)

Find the creators ramping fast on a competitor's best-selling product before they break out, then
draft the DMs a person sends by hand. Two library skills composed into one engine:
`competitor-scout` (the dark-horse math, unchanged) and `outreach` (the Anthropic call, lifted
verbatim with a new prompt).

**Posture: draft only.** The engine makes two kinds of call to the shop platform, both reads:
`POST /intelligence/products/search` and `POST /intelligence/products/creators/list`. No lists,
workflows, DMs, samples, tags or any other write. DM copy lands in a markdown file for review;
sending is a separate human step, never part of this skill.

## Engine

```
engine/
  dark-horse-outreach.ts   CLI: config -> pull (or fixture) -> compute -> poach list -> DM drafts
  config.example.json
  lib/
    fetchers.ts            the two intelligence reads; 429 retry; sequential pulls (~3 req/s cap)
    dark-horses.ts         pullRaw() (network) + computeDarkHorses() (pure); CSV
    windows.ts             week 1 / week 2 = the two complete Sun-Sat weeks ending --window-end
    tiers.ts               micro <10K followers, mid 10K-100K, big >=100K (the library's bands)
    dm-drafts.ts           prompt builder, verbatim Anthropic call, keyless merge-request, draft lint
    render.ts              poach-list HTML on the house chassis (Skin B), no clock
    api-guard.ts, metrics.ts, house-skin/, report-chassis/   (vendored; house-skin + chassis byte-identical to repo-root lib/)
```

## Steps

1. **Config.** `clients/<client>/configs/dark-horse-outreach.json`, from `engine/config.example.json`:
   - `search_term`: one category keyword. Pick it with a read-only product search (region, two
     recent weeks) so every competitor's analog product appears in the **top 50 by sales**.
     Resolution reads one page of 50: a competitor ranked lower is skipped with a warning, and
     the page shows a "not found" banner.
   - `competitors[]`: `{brand, needles}`. Needles are case-insensitive substrings of
     `product_name + shop_name`; the top-selling match is that brand's product. Make needles
     specific enough not to catch other brands (e.g. "bloom nutrition clear protein", not "clear protein").
   - `thresholds` (optional): defaults `min_growth 0.5`, `min_week1_gmv 50`, `min_week2_gmv 500`,
     `max_week2_gmv 10000`. They were tuned on an electrolyte category. Run defaults first, read the
     per-brand funnel, and only then loosen here, with a `_thresholds_comment` saying why.
   - `windows: null` = auto. `offer`: product name, a plain one-liner with no health claims (the
     only product description the drafts may use), the sample offer, `commission_pct` (null =
     drafts never mention a rate).
2. **Run** from the repo root (Bun loads the root `.env`):
   ```bash
   bun skills/dark-horse-outreach/engine/dark-horse-outreach.ts \
     --config clients/<client>/configs/dark-horse-outreach.json --window-end <last Saturday>
   ```
   Writes `clients/<client>/deliverables/dark-horse-outreach-<window-end>/`: `poach-list.csv`,
   `poach-list.html`, and `dm-drafts.md` (keyed) or `merge-request.md` (keyless). The terminal
   prints each competitor's funnel: wk1 · wk2 · in both · below wk1 floor · grew · over ceiling ·
   kept. A 40x from an intelligence endpoint stops the run. Never fill in data by hand.
   Flags: `--out-dir`, `--out <html>` (CSV lands beside it), `--fixture`, `--dump-fixture`,
   `--no-drafts`, `--api-key-env`, `--anthropic-key-env`.
3. **Keyless merge request.** With no `ANTHROPIC_API_KEY` the engine writes `merge-request.md`: the
   system prompt plus a user prompt with one section per non-empty tier (top handles, followers,
   week 1 to week 2 sales, growth, categories). Answer it **in-session** and write `dm-drafts.md` in
   the same folder: 2 or 3 variants per tier (short and direct, warm and personal, sample-led),
   bodies at most 450 characters, `{{handle}}` token, then the send notes. Then lint it:
   ```bash
   bun -e 'import {lintDrafts} from "./skills/dark-horse-outreach/engine/lib/dm-drafts.ts"; console.log(lintDrafts(await Bun.file("<folder>/dm-drafts.md").text()))'
   ```
   `[]` = clean. The lint checks length, the token, em-dashes and vendor names across the file,
   and health or performance words in bodies. It can't catch an "X, not Y" line or an
   invented product fact (a flavor, a price), so reread for those yourself.
4. **Read the poach list** in this order: signals (cross-competitor overlap is the strongest
   poach signal), the tier table, each competitor's table, then the funnel. Growth is on
   *that competitor's* product. The L30D column is the creator's sales across all products.

## Copy rules (poach list and DMs)

Number-led titles. No em-dashes. No "X, not Y". No vendor names in anything client-facing. DMs
never name the competitor, never make health, weight, energy, hydration or performance claims,
and never mention commission unless the config sets a rate.

## Golden

```bash
bun skills/dark-horse-outreach/engine/dark-horse-outreach.ts \
  --config skills/dark-horse-outreach/tests/example-config.json \
  --fixture skills/dark-horse-outreach/tests/fixtures/alpine-usa.json \
  --window-end 2026-09-19 --no-drafts --out {OUT}
```
The fixture is a real `--dump-fixture` capture. Re-capture it; never hand-edit it. The output
embeds no clock, so two renders are byte-identical.

## Posture

Read-only against the shop platform, draft-only for outreach. The output is a shortlist and
copy for a human to review. Any DM, list, tag or sample action is a separate step the user
confirms explicitly, and this skill never does it.
