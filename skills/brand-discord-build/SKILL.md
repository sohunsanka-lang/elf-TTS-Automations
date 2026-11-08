---
name: brand-discord-build
description: Build and fill a TikTok Shop brand's creator-community Discord server end to end, the way the best brand servers (Goli Nutrition) do it: template → roles/categories/channels via scripts/setup-guild.ts, a branded bot seat, a read-only About chain of brand-book slide images with Next links, a welcome + stay-connected post with channel links, FAQ and resource intros via scripts/seed-content.ts. Use this whenever someone asks to set up, build, scaffold, fill, seed, or "make it look like Goli" for a client's Discord, a creator community server, an About section, welcome message, or channel structure, even if they only paste an invite link and a brand book.
---

# Brand Discord build (/brand-discord-build)

**Runs from the bot repo, not from here.** The scripts this skill drives
(`scripts/setup-guild.ts`, `scripts/seed-content.ts`, `src/guildScaffold.ts`) and the
worked example (`clients/cakesbody/`) live in `~/projects/creator-community-bot`; every
relative path below is relative to that repo. This copy is the library's transplant
reference (canonical copy: `creator-community-bot/.claude/skills/brand-discord-build/`;
keep the two in step). Unlike the other Discord skills in this group it is not a producer
of drop files: it builds and fills the server itself, once, through the brand's own bot.

Turns a fresh Discord server plus a brand book into a filled creator community in one
sitting. Everything external is gated on the user's explicit go, because this is a
client's server (memory: client server changes need approval).

Proven 2026-09-21/22 on CAKES Body (`clients/cakesbody/`, guild 1551734980286087268),
copying the Goli Nutrition server's pattern. Read `references/goli-pattern.md` before
writing any copy: it is the target shape.

## What it produces

- A built guild: roles, categories, channels, read-only overwrites, from
  `templates/<brand>-server-template.json`.
- `clients/<brand>/`: `.env` (bot token), `README.md`, `content/manifest.json`,
  `content/<channel>.md` review copies, `content/SOURCES.md`, `content/slides/*.png`.
- Posted content: About chain (locked channels of slide images + short intros, chained
  with `Next 👉 <#channel>`), welcome + follow-up in start-here, FAQ in two blocks,
  rules, resource intros. Every unsourced fact is a `[BRAND TEAM: fill]` placeholder.
- A log under `logs/` for the scaffold and for each seed run.

## Step 0: send the intake before anything else

`references/intake.md` is the questionnaire: ten infrastructure items and the content
facts (`commission_pct`, `sample_policy`, `discount_code`, …) that every brand server
needs and that are never in a brand book. Answers go into
`clients/<brand>/content/intake.json`; the manifest references them as
`{{key: what to fill}}`. With every key answered the whole server ships in one pass
(`seed-content.ts --require-answers --apply`); without, the placeholders post visibly and
each channel is re-seeded later. CAKES went out with ten unanswered. Ask first.

## Inputs to collect first

1. Invite link → resolve to guild id with `GET /invites/<code>` (no auth). Note
   `features`: an empty list means Community mode is OFF.
2. Brand book (Figma Slides link is typical). Check edit access: the Figma MCP
   `get_screenshot` refuses on view-only files. Fallback recipe in
   `references/figma-slides-capture.md`.
3. Brand canon if a Cruva/Euka repo already has it (`clients/<brand>/brand/BRAND.md`):
   hex codes, fonts, logo PNGs. Never retype a hex from a slide when a canon exists.
4. The reference server the user wants to copy. Default Goli; read it in Chrome
   (logged-in Discord) with `get_page_text` per channel, screenshot the sidebar.
   Which Goli channels accept messages and which are locked is already recorded in
   `references/goli-channel-permissions.md`, with the mapping to template flags.

## Three user decisions to ask up front (one AskUserQuestion)

- **Poster identity.** A dedicated Discord app named for the brand (recommended: it is
  the seat a future coaching bot uses) vs webhooks via the sandbox bot vs manual paste.
- **About scope.** Full Goli-style category (6 to 7 locked channels, Next chain) vs one
  channel.
- **Resources.** About + welcome only, or also seed FAQ / spark-codes / discount-codes /
  need-help / referral-link / rules.

## Steps

### 1. Template

Copy `templates/lumielle-server-template.json` (the no-bot recipe) or the previous
brand's. Rules that bit us:

- `nameStyle: "emoji-dot"`; category names carry their own emoji. Changing either after a
  build creates duplicates, so pick once; `--rename` fixes an existing server.
- A server with no coaching bot has no `Member` role and every public channel carries
  `visible_before_verification: true` (the Member trap, `templates/README.md`).
- `read_only: true` on every brand-broadcast channel (start-here, announcements, rules,
  faq, spark-codes, discount-codes, referral-link, product-drops, campaigns, the whole
  About category). Chat channels, content-review and need-help stay open.
- Role colors from the brand canon (`#RRGGBB` works).
- **Affiliate Manager role**, first in `roles[]`, `staff: true`, `permissions:
  ["ManageChannels"]`, brand color. It is the seat the brand hands to a community manager:
  edits channels, posts in every read-only channel, sees STAFF, without being owner. Mark
  Brand Team and Content Reviewer `staff: true` too (the staff set is template-driven;
  legacy templates without the flag fall back to those two names). Widen its permissions
  (Manage Messages, Manage Events, Moderate Members) only after the bot has been
  re-authorized with the same bits: Discord refuses to grant what the bot lacks.
- **Emoji are brand, not puns.** Check the brand's actual product before picking a
  category emoji; CAKES body sells nipple covers and got 🎂 in the first draft.
  Pinks/hearts/ribbons from the kit are always safe.
- Announcement and stage channels need Community mode ON before the build or they
  fall back to text/voice and never convert.

### 2. Bot seat (Gate A, user-side)

The user creates the app in the dev portal and pastes the token; it goes into
`clients/<brand>/.env` (`DISCORD_TOKEN`, `DISCORD_APPLICATION_ID` = base64 of the token's
first segment). Invite URL with the minimum:
`https://discord.com/oauth2/authorize?client_id=<id>&scope=bot&permissions=268536912`
(Manage Roles + Manage Channels + Send + Attach + Embed + Read History). Then:

- Avatar: `PATCH /users/@me {avatar: data:image/png;base64,...}` with curl and a
  `-A "DiscordBot (...)"` user agent (a default library user agent gets Cloudflare 1010).
- Global username rename is refused by the API (`APPLICATION_VERIFIED_SUPPORT_REQUIRED`);
  set the **server nickname** instead: `PATCH /guilds/<g>/members/@me {nick}`.
- Manage Server is deliberately not granted, so Community settings (rules channel,
  updates channel) stay user-side. Say so in the final report.
- **Drag the bot role to directly under the owner/Admin role** in Server Settings → Roles
  before the build. New roles are created at the bottom and the scaffold orders the
  template roles directly beneath the bot's own (so Affiliate Manager lands right under
  Admin); it warns and leaves the order alone otherwise. Chrome automation cannot do the
  drag; the owner does it once.
- If a STAFF channel was built by another bot (the sandbox seat), the new bot has no View
  allow there and every overwrite edit returns 50001 Missing Access. The scaffold warns and
  continues; the owner adds the bot's role to the channel's permissions, then re-run.

### 3. Build (Gate C: dry-run, show, go)

```sh
bun run scripts/setup-guild.ts --guild <id> --template templates/<brand>-server-template.json --token-from <brand>          # dry run
bun run scripts/setup-guild.ts ... --rename --apply   # only if a category/emoji changed on an existing server
bun run scripts/setup-guild.ts ... --apply
```

Re-runs are safe: existing channels are skipped, topics filled, gating and read-only
re-applied, role permissions and order reconciled, a channel whose `read_only` was dropped
gets unlocked, new staff roles get their View allow on STAFF channels. After the build, read `GET /guilds/<g>/channels` back and check category
`position` (a new category lands last; PATCH `/guilds/<g>/channels` with
`[{id, position}]` to order it) and delete any channel the template dropped (empty only,
confirm with the user). Discord's Community toggle creates an uncategorised `rules` and
`moderator-only`; those are the user's to delete after re-pointing settings.

### 4. Slides

Export or capture the brand-book pages you will post (see
`references/figma-slides-capture.md`), crop the frame, name them `NN-slug.png` in
`clients/<brand>/content/slides/`. Which slides go where is in `goli-pattern.md`.

### 5. Research for the about-us facts

Goli's about-us carries stats (retail doors, reviews, badges, commission, shipping). For
the new brand, get them from: press via `mcp__exa__web_search_exa` (CNBC, Inc.,
PRNewswire, the brand's own site FAQ), the brand's Cruva/Euka pulls, Notion/Fireflies if
the client shared anything. Write every non-brand-book claim into `content/SOURCES.md`
with its URL. Anything you cannot source becomes `[BRAND TEAM: fill]`, never a guess
(memory: no fabricated content). Commission %, sample flow and payout process are
almost never public; expect placeholders there.

### 6. Copy + manifest

Write `clients/<brand>/content/manifest.json` (shape documented at the top of
`scripts/seed-content.ts`): channels keyed by bare name, ordered messages of
`{text?, files?}`, `next` / `back` for the chain. Rules:

- One image per message. Discord crops multi-attachment messages into a square gallery
  and product cards lose their edges.
- Under 2,000 chars per message; the script refuses otherwise.
- `<#bare-name>` links in text; the script resolves them (stage channels included).
- `{{key: what to fill}}` for every client fact (see `references/intake.md`); answered
  from `content/intake.json`, else rendered `[<TEAM>: fill …]` and listed at the end of the
  run. `--require-answers` refuses to post with any key open.
- Brand-book text quoted verbatim keeps its punctuation; your own copy: tight, no
  em-dashes, brand grammar (for CAKES: Oxford comma, CAKES™ in caps).
- Nothing brand-specific from the reference server carries over (Goli's Saturday
  winners, Spanish chat).
- Also write each channel to `content/<channel>.md` so the user can review before posting.

### 7. Seed (Gate C again)

```sh
bun run scripts/seed-content.ts --guild <id> --manifest clients/<brand>/content/manifest.json --token-from <brand>           # dry run, show the list
bun run scripts/seed-content.ts ... --apply
bun run scripts/seed-content.ts ... --only <channel> --apply   # re-do one channel after deleting its bot messages
```

`--force` posts duplicates; the edit path is delete-then-`--only`. Delete via
`GET /channels/<c>/messages?limit=50`, filter `author.id == bot`, `DELETE` each.

### 8. Verify from Discord's side, not from the manifest

- Per channel: message count, attachment count, every `<#id>` resolves, `@everyone`
  deny bit 1<<11 (Send Messages) on read-only channels.
- Chrome screenshot of the About entry channel and the heaviest image channel.
- `bun run typecheck && bun test` if the engine changed.

### 9. Report

Lead with what only the user can do: Community settings, role assignment, dev-portal
rename. Then list every live placeholder by channel (the client can see them). Say
plainly if any pass went dry-run → apply in one turn. Commit template, client dir,
content, sources; never `.env` or a pasted API key.

## Files this skill relies on

- `scripts/setup-guild.ts`, `src/guildScaffold.ts` (`channelOverwrites()`, `staffRoleNames()`,
  `resolvePermissions()`, `read_only`, role order)
- `references/goli-channel-permissions.md` (what Goli locks), `references/intake.md`
  (what to ask the client first)
- `scripts/seed-content.ts`
- `templates/README.md` (Member trap, renaming, Community mode)
- `clients/cakesbody/` as the worked example
