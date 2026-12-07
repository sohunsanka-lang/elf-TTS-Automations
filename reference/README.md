# reference/

Root-level API & MCP reference. Skills and client folders point **here** instead of carrying their
own copies, so there is one source of truth. Load a doc just-in-time; don't dump a whole API surface
into one prompt.

**Provenance:** the `cruva/` docs began as a copy of an internal reference set and were re-probed
against this account on 2026-09-04, which corrected three claims — see
[`cruva/CHANGELOG.md`](cruva/CHANGELOG.md). Findings from here on belong in that changelog, with the
stamp on the doc updated to match. `bun run cruva-probe --shop <slug> --candidates` is what produces
them.

## FRESHNESS.md — the staleness convention

[`FRESHNESS.md`](FRESHNESS.md) holds the rules every vendor doc lives under: the stamp format, the
run-time Step-0 gate, the Tier-1-vs-Tier-2 distinction, the self-correction loop, and the write-back
duty. Read it before trusting or writing any `cruva/` doc.

It is vendor-neutral by design, so its tables carry a `euka` row alongside `cruva`. This repo runs on
Cruva only — ignore the Euka rows, and leave them in place: the file is shared across repos and
editing it here would only make the next re-sync a merge.

## gemini/ — the visual-analysis vendor

[`gemini/gemini-notes.md`](gemini/gemini-notes.md) — auth schemes, the model-id trap
(`gemini-2.5-*` 404s for new keys while still being listed; the skill pins `gemini-3.5-flash`), the Files API upload path, and why
`yt-dlp` silently fails on roughly 3 in 10 TikTok videos. Only `/creative-brief` uses this vendor.

## cruva/ — the canonical Cruva set

Start with [`cruva/cruva-api-endpoints.md`](cruva/cruva-api-endpoints.md): every REST route in the 2026-11-09 official spec, read/WRITE flagged, generated from [`cruva/cruva-api-spec.json`](cruva/cruva-api-spec.json).

| File | What it is |
|---|---|
| `cruva-api-reference.md` | The Cruva REST API — base URL, `x-api-key` + `x-shop-id` auth, endpoints across account/shop/timeseries/affiliates/samples/messaging/automations/intelligence, and the tier split. NOTE: tier is the vendor's own label and does NOT predict access — `/intelligence/*` is gated per API key. |
| `cruva-mcp-reference.md` | The Cruva MCP tool list (101 tools as of the 2026-08-28 census), grouped by job, each tagged READ vs ACTION. |
| `tiktok-seller-mcp.md` | TikTok's own Seller MCP reached through the Cruva connector: access tiers, every tool (READ, except `seller_get_sample_request_deeplink`, treated as an ACTION), what it lacks, gotchas. |
| `cruva-tools-reference.md` | Merged "which tool does which job" map (MCP + API · READ/ACTION · tier tag). |
| `cruva-api-notes.md` | Probe-confirmed quirks and gotchas (auth, rate limits, pagination, silently-ignored filters) to bake into real fetchers. |
| `setup-cruva-mcp.md` | How to register and connect the Cruva MCP server. |
| `cruva-api-spec.json` | Machine-readable API spec the markdown is generated from. 48 endpoints as of 2026-09-04. |
| `cruva-mcp-probes.json` | Recorded MCP probe evidence — what was actually called and what came back. |
| `cruva-capability-map.json` | REST probe evidence (`p`-series). Seeded 2026-09-04 with 33 routes probed against a live shop — status and response envelope per route. Refresh with `bun run cruva-probe --shop <slug> --candidates`. |
| `CHANGELOG.md` | Append-only log of drift found in this set (census diffs, probe corrections). |

**Stale in-doc paths.** These files came from a library that has a full `skills/` tree and
`playbooks/`, so a few of them point at `skills/<slug>/…` or `playbooks/…` paths that don't exist
here yet. Those are provenance, not instructions — read them as "the library's reference
implementation," and they resolve again as skills get transplanted in. The `../../CLAUDE.md` links
do resolve, to this repo's own posture doc.

## MCP connectors — no local reference (and none needed)

The Cruva MCP, plus HubSpot, Fireflies, Slack, and Google Drive/Calendar, are wired as **Claude.ai
remote connectors**: authenticated in-session, invoked as tools, with no local API doc to keep. Only
Cruva's raw REST API, documented above, is called with an API key.

Other vendor references can be added later as their own subfolders; the structure is `reference/<vendor>/`.
