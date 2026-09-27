# Setting up the Cruva MCP

> Freshness: verified 2026-08-19 · method: docs-only · scope: install/registration steps only — the connector's live tool list is NOT verified here; see `cruva-mcp-reference.md`

This is a one-time, ~5-minute setup. Do it once on each computer you use.

This repo works with either **Claude Code** (Anthropic's CLI) or **Droid**
(Factory's CLI). They're different programs with different config files —
adding the MCP to one does NOT register it in the other. Pick the tool you
actually use and follow that column.

**Don't know which one?** Open Terminal and type:
- `claude --version` → if this works, you have Claude Code.
- `droid --version` → if this works, you have Droid.
- You might have both. Set up whichever one you actually use day-to-day.
  (If unsure, ask in your coaching channel.)

Prereqs (same for both tools):
- Doppler is installed and you're logged in (`doppler login` done).
- Your Doppler project holds `CRUVA_MCP_URL` and `CRUVA_MCP_TOKEN`
  (and `CRUVA_API_KEY` for the API fallback).
- Your AI tool (Claude Code or Droid) is installed.

---

## Step 1 — Get your Cruva MCP values out of Doppler

Same for both tools. In Terminal, from any folder:

```
doppler secrets get CRUVA_MCP_URL CRUVA_MCP_TOKEN --plain
```

You should see two lines — the URL and the token. Keep that window open;
you'll paste these into the next step. **Don't paste them into Slack, chat,
or any file.**

If either line is blank, the value isn't set in Doppler yet — fix that in
the Doppler dashboard first, then come back.

---

## Step 2 — Register the Cruva MCP

Use the section that matches your tool. The commands are different —
running the wrong one silently fails.

### A. If you use **Claude Code**

HTTP form (most common):

```
claude mcp add cruva --transport http \
  --url "PASTE_CRUVA_MCP_URL_HERE" \
  --header "Authorization: Bearer PASTE_CRUVA_MCP_TOKEN_HERE"
```

If Cruva's docs say the header should be `x-api-key` instead of
`Authorization: Bearer`, use that:

```
claude mcp add cruva --transport http \
  --url "PASTE_CRUVA_MCP_URL_HERE" \
  --header "x-api-key: PASTE_CRUVA_MCP_TOKEN_HERE"
```

Claude Code stores this in `~/.claude.json`.

### B. If you use **Droid**

HTTP form (most common):

```
droid mcp add cruva "PASTE_CRUVA_MCP_URL_HERE" \
  --type http \
  --header "Authorization: Bearer PASTE_CRUVA_MCP_TOKEN_HERE"
```

If Cruva's docs say the header should be `x-api-key` instead:

```
droid mcp add cruva "PASTE_CRUVA_MCP_URL_HERE" \
  --type http \
  --header "x-api-key: PASTE_CRUVA_MCP_TOKEN_HERE"
```

Droid stores this in `~/.factory/mcp.json`.

### Notes that apply to both

- Replace the `PASTE_...` placeholders with the values from Step 1. The
  quotes matter.
- If Cruva ships a local "stdio" MCP instead of an HTTP one, use the stdio
  form your tool's docs specify. Only use stdio if Cruva's setup notes say
  so — guessing the wrong transport silently fails.

---

## Step 3 — Confirm it's registered

### Claude Code

```
claude mcp list
```

Look for a `cruva` line ending in something like `✓ connected`. If it says
`failed` or `not connected`, the URL or token is wrong — go back to Step 1.

### Droid

Droid doesn't have a `list` subcommand. Check the config file directly:

```
cat ~/.factory/mcp.json
```

You should see a `"cruva": { ... }` block inside `"mcpServers"`. If it's
missing, Step 2 didn't take — re-run it carefully and watch the output for
errors.

---

## Step 4 — Open your AI tool in this repo and test

### Claude Code

```
cd /path/to/Employee-Sandbox
claude
```

### Droid

```
cd /path/to/Employee-Sandbox
droid
```

Then, in either tool, ask:

> List the Cruva tools you can see.

You should get a list that includes things like `get_shop_stats`,
`search_crm_affiliates`, `get_sample_funnel`, etc. (see
`cruva-mcp-reference.md` for the full expected list). If you see
those names, **the MCP is wired up correctly.**

If the tool says it can't see any Cruva tools, the MCP isn't registered
properly. Re-run Step 3, then ask in your coaching channel.

---

## Step 5 — That's it. The "connection live" switch flips itself.

You don't have to edit any file. Your AI tool checks its own MCP tool list
at the start of every Cruva job:

- If Cruva tools are visible (which they will be after Step 4 works) →
  live mode is on, and the ACTION gate in Rule 1 protects every change.
- If they're not visible → the tool stays in documentation-only mode and
  tells you why.

So as soon as Step 3 confirms the MCP is registered, you're done. The next
time you open Claude Code or Droid in this repo, it will detect the MCP and
start working live.

---

## Troubleshooting

**"claude: command not found"**
You're not on Claude Code. Switch to the Droid column above, or install
Claude Code from [claude.com/code](https://claude.com/code).

**"droid: command not found"**
You're not on Droid. Switch to the Claude Code column above, or install
Droid from Factory's website.

**"doppler: command not found"**
Doppler CLI isn't installed. Install with `brew install dopplerhq/cli/doppler`.

**Claude Code: `claude mcp list` shows `cruva` but says "failed" / "auth error"**
The token is wrong or expired. Re-check the value in Doppler, then:
- `claude mcp remove cruva` and redo Step 2A, or
- Open `~/.claude.json` and fix the header value directly.

**Droid: `cat ~/.factory/mcp.json` doesn't show a `cruva` entry**
Step 2B failed silently. Re-run it from Terminal and check for any error
output. If it succeeds but the entry still isn't there, try
`droid mcp remove cruva` (which will say "not found") and then redo Step 2B.

**Your tool can see the MCP but still says it's in "documentation-only mode"**
Restart the tool's session (close and reopen). Rule 5 self-detects at
session start — a session that started before the MCP was registered won't
see it until it's reopened.

**You added the MCP to the wrong tool**
Common one. If you use Droid every day but ran `claude mcp add ...`, Droid
still can't see it. Add it again with the matching tool's command.

**You're not sure which transport (http vs stdio) Cruva uses**
Ask in your coaching channel and share whatever setup notes Cruva gave you.
Don't guess — the wrong transport will silently fail.

**Heads up — claude.ai (the website) is NOT Claude Code (the CLI)**
Adding the Cruva integration on claude.ai's website does NOT register it
for Claude Code or Droid. Both CLIs only see MCPs added via their own
`mcp add` command in Terminal.
