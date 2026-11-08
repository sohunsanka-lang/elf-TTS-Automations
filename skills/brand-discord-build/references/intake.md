# Brand Discord intake: what to collect before the build

Send this to the client (or fill it from their Cruva/Euka/Notion/Fireflies material) before
touching the server. Every answer lands in `clients/<brand>/content/intake.json`; every
unanswered key posts as a visible `[<TEAM>: fill …]` placeholder and the channel has to be
re-seeded later (delete the bot's messages, `--only <channel> --apply`). Answered up front,
the server ships in one pass with `--require-answers`.

CAKES Body went out 2026-09-22 with all ten content answers missing. Do not repeat that.

## A. Infrastructure (blocks the build)

| # | Item | Why | Where it goes |
|---|---|---|---|
| A1 | Server invite link, and the owner account | resolves the guild id; the owner must do the Community settings | plan / report |
| A2 | Community mode ON before the build | announcement + stage channels only exist in Community servers | user-side toggle |
| A3 | A Discord application named for the brand, bot token | the poster identity and the future coaching-bot seat | `clients/<brand>/.env` (gitignored) |
| A4 | Bot invited with permissions `268536912` (Manage Roles, Manage Channels, Send, Attach, Embed, Read History) | the scaffold's minimum | invite URL |
| A5 | Bot role dragged to directly under the owner/Admin role in Server Settings → Roles | the scaffold orders the template roles beneath the bot's own and can only edit roles below it | user-side drag |
| A6 | Brand book (Figma Slides link; edit access if possible) | About chain slide images | `content/slides/` |
| A7 | Brand canon: hex codes, logo PNG for the bot avatar | role colors, avatar | brand repo `BRAND.md` |
| A8 | Who holds Affiliate Manager, Brand Team, Content Reviewer | the report tells the owner whom to assign | report |
| A9 | Live-call cadence (day/time/host) | welcome "Stay Connected" line, stage channel topic | manifest |
| A10 | Support route (email or Discord handle for creator questions) | need-help intro | manifest |

## B. Content facts (the `{{keys}}` in the manifest)

Ask these exactly; paste the answers as strings into `intake.json → answers`.

| Key | Question for the client | Fills |
|---|---|---|
| `commission_pct` | What is the standard creator commission on the TikTok Shop open plan? (one number, e.g. "15%") | about-us §4 |
| `commission_pct_detail` | Does commission differ by product or tier? If so, list it. | faq → program block |
| `sample_policy` | Who qualifies for free samples and how do they request them? (one sentence) | about-us §4 |
| `sample_policy_detail` | Same, in full: qualification, where to request (TikTok Shop / DM / form), approval time. | faq → program block |
| `shipping_and_stock` | Sample shipping time and any stock caveats creators should know. | about-us §4 |
| `campaign_payout` | How are campaign bonuses paid and whom do creators contact about a missing payout? | faq → program block |
| `campaign_timezone` | Which time zone do campaign deadlines use? | faq → program block |
| `spark_code_terms` | Minimum views or GMV before you request a Spark Code, and the turnaround. | spark-codes |
| `discount_code` | Current creator discount code, the offer, the expiry. | discount-codes |
| `referral_invite` | The permanent server invite creators may share. | referral-link |

A new brand's manifest may add keys; keep the `{{key: what to fill}}` form so the label
shows in the placeholder and in the unanswered list.

## C. Facts you research, not ask

Founders and founding story, mission/values/voice (brand book), press stats (funding, retail
doors, review counts, awards) via Exa/press, product list (brand book or site). Cite every
one in `content/SOURCES.md`. Anything you cannot source is a `{{key}}`, never a guess.

## The rule

No answer → placeholder, visibly. Never invent a commission, a policy or a code.
