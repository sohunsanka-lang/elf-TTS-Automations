# API Freshness Rules

> Freshness: verified 2026-08-19 · method: authored · scope: the convention itself

Vendor APIs in this library change constantly and without notice — tools get added, renamed, and
re-tiered; response shapes drift; caps and windows move. Every doc under `reference/<vendor>/` is
**probe-verified, not contract-guaranteed**, and every skill that trusts one must know how old that
verification is.

**This file is vendor-neutral by design.** The rules below apply whether a skill calls Cruva, Euka,
or a vendor added later; only the *facts* live per-vendor, under `reference/<vendor>/`. This library
deploys skills OUT to client repos running different vendors, so a convention that assumed one
vendor would have to be rewritten on every transplant.

## 1. The stamp

Every reference doc carries one greppable line near the top:

```
> Freshness: verified YYYY-MM-DD · method: mcp-census | live-probe | docs-only · scope: <what was checked>
```

- **`mcp-census`** — the tool inventory was diffed against the live MCP tool list. **Existence only** — see §9.
- **`live-probe`** — behavior was confirmed by real calls against a real shop.
- **`docs-only`** — built from documentation with no live verification. Cite as "per the spec," never
  as observed behavior.

Machine-readable specs carry the same data as a top-level `"_freshness"` key.

## 2. Staleness thresholds — per vendor

The right number depends on how expensive re-verification is. A threshold nobody can afford to
satisfy gets switched off, which is worse than a generous one that actually runs.

| Vendor | MCP inventory | REST behavior | Why |
|---|---|---|---|
| **cruva** | 14 days | 30 days | The MCP census is free — the live tool list is already in the agent's context, so re-checking costs zero calls. |
| **euka** | 45 days | 30 days | MCP evidence must be re-recorded by hand from an agent session holding the connector; a Bun script cannot do it. A 14-day rule would fail every run. |
| **gemini** | n/a | 60 days | No MCP surface. The volatile part is model availability, which changes when Google retires an id — cheap to re-check (one `generateContent` call) but rarely worth doing more often, since the floating alias absorbs most rolls. Re-check immediately on any 404 naming a model. |

Skills cite the vendor and let this table resolve the number — never hardcode days in a skill.

## 3. Step-0 gate — run this at the start of EVERY vendor-calling skill

Before trusting any `reference/<vendor>/` doc:

1. **Read the stamp** of each doc the skill depends on (its Freshness block names them and its vendor).
2. **MCP doc past its threshold** → run the **census**: diff the live tool list against the doc's
   inventory. On Cruva this is free (the list is in context). On Euka it needs a session holding the
   connector — if you don't have one, say so rather than treating the evidence as current.
3. **REST notes past their threshold**, or the skill is about to make load-bearing calls for a shop
   with no recent probe → run `/cruva-probe <client>` (or the vendor's equivalent) before producing
   client-facing numbers.
4. **Any call in THIS run that errors, or succeeds with an unexpected shape (§4)** → stop and run the
   self-correction loop (§5) before continuing.

The census costs nothing and probes are read-only — when in doubt, verify. A skill that skips this
gate and ships numbers off a stale doc is the bug this file exists to prevent.

**This gate covers the shared API contract** — "does this tool/field still exist as documented," the
same answer for every client. It does **not** replace a skill's own per-shop calibration step (e.g.
`gmv-max-weekly-audit`'s "RE-PROBE the client"), which resolves the things that legitimately differ
shop to shop. Both run; neither substitutes for the other.

## 4. Success with the wrong shape IS a failure

A `2xx` (or a clean MCP result) whose payload is missing an expected key, carries a renamed key, or
returns an empty array where data is known to exist is a **FAILURE**, not a zero:

- **Never `?? 0` a load-bearing field.** Silent zeros become confident, well-formatted, wrong client
  deliverables. A zeroed stat key once turned an on-pace week into "BEHIND, need 400/day."
- Engines assert required keys at the fetch boundary via `requireKeys` / `expectNonEmpty` from their
  vendored `engine/lib/api-guard.ts`, which throws `SchemaDriftError` naming the missing keys.
  `?? 0` stays legal **only** for documented-optional fields — annotate those with the gotcha they
  rely on so an unannotated `?? 0` reads as a smell.
- **Distinguish "unrecognizable" from "empty."** No recognized row key anywhere in the envelope means
  the shape changed → throw. A recognized key holding an empty array is a legitimate answer for many
  endpoints → return it. A guard that throws on both breaks every quiet window and gets reverted.
- Prose-driven skills state "field X absent — halting" rather than filling.
- **Graceful-degradation tripwire:** any skip-and-continue fallback (a `skipped_competitors[]` list,
  a per-item try/catch) must fail loudly when **more than 50% of items skip**. A full outage must
  never look like a thin market.

## 5. Self-correction loop — on any failure or shape mismatch

1. **Stop.** Don't retry the same call verbatim, don't fall back to a default, don't narrow the
   question to whatever came back. A partial answer presented as the answer is the failure mode.
2. **Ask the live system, cheapest source first** — the tool list already in context for existence
   questions; the vendor's own introspection tools for vocabularies and enums (Cruva:
   `get_outreach_filter_schema`, `search_categories`, the echoed `available_statuses`, `list_shops`);
   one live call with the keys dumped for response shape.
3. **Adopt what the live system says** over any doc, and finish the task on the corrected basis —
   saying in the deliverable that the basis changed.
4. **Write back** (§6). A correction that lives only in this session gets rediscovered next month.

A failed call is recorded as `error`, never as `absent`. "The call broke" is not evidence about the
surface, and conflating the two is how bad claims get written down.

## 6. Write-back duty — close the loop

Any drift found — by census, probe, or a mid-run failure — lands in three places:

1. **The affected `reference/<vendor>/*.md` doc** — correct the claim in place, dated. Don't leave
   the old sentence standing next to the new one.
2. **Its Freshness stamp** — new date, and the method that found it.
3. **`reference/<vendor>/CHANGELOG.md`** — one appended entry: what changed, the evidence, which docs
   were updated, which skills are affected.

Updating only a per-client deliverable is **not** compliance — that is how corrections died before
this convention existed.

**After correcting a doc, grep the repo for the WRONG PHRASE — not the skill name.** The same
misconception gets restated in render templates, worked examples, and a second skill written by
someone who read the first. A correction that fixes `SKILL.md` and leaves the claim in a
`template.html` still ships the error to the client. This has already happened here.

**When write-back is impossible** (read-only session, deployed copy): emit a **`DRIFT NOTICE`** block
at the top of the deliverable — what drifted, the evidence, which doc needs the fix — and say the run
is not clean. Never silently proceed on knowledge you know is stale.

## 7. `[VERIFY: …]` markers are work orders, not decoration

A `[VERIFY]` resolvable with one live call (does a tool exist, what is a field named, what does this
schema accept) gets resolved at the next census or probe and **deleted**, with the answer written
into the doc. Only genuinely per-shop unknowns stay, rewritten as "confirm via `/cruva-probe` step N."

**A probe that answers a `[VERIFY]` must retire it.** A marker that outlives its own disproof is
worse than no marker: it reads as a live open question while standing in for a stale wrong answer.

## 8. The per-skill Freshness block

Every vendor-calling SKILL.md carries this near the top, filled in:

```markdown
## Freshness (rules: ../../reference/FRESHNESS.md)

- Vendor: <cruva | euka>. Depends on: <the reference/<vendor>/ docs this skill trusts>.
- Step 0: check those docs' stamps — stale per FRESHNESS.md §2 → run the census / probe first.
- Any failed call, or success with an unexpected shape, is a FAILURE → self-correct via live
  introspection (§5), then write back (§6) or emit a DRIFT NOTICE.
- Known drift surface: <the 1–3 fields/enums/tools most likely to break THIS skill>.
```

The `Vendor:` line resolves which reference dir and which thresholds apply. The "drift surface" line
is the skill-specific part: name the exact stat keys, field names, enum values, or tier assumptions
whose silent change would corrupt this skill's output — not a generic restatement of the rules.

## 9. Tier-1 vs Tier-2 verification — the distinction that matters most

**A census proves a tool EXISTS. It proves nothing about what the response contains.**

- **Tier 1 (`mcp-census`)** — the tool list says `list_marketplace_product_videos` is there. That
  licenses existence claims and nothing else.
- **Tier 2 (`live-probe`)** — you called it and dumped the keys. Only this licenses a claim about a
  field, an enum value, or a metric's basis (lifetime vs windowed, percent vs ratio).

Writing a Tier-2 claim off Tier-1 evidence is the specific error this library is guarding against,
and it is not hypothetical: a sibling repo's census correctly found the marketplace-video tools
existed, and the same pass then wrote a field list for them that was wrong in two places — no video
`title` (the row carries the featured product's name) and no caption field at all. Three of that
repo's five real findings were introduced this way, by the pass that was fixing the previous drift.

A doc stamped `method: mcp-census` may not carry field-level claims. If it needs them, probe it and
re-stamp it `live-probe`.
