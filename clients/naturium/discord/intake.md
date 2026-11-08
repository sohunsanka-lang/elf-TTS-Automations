# Naturium creator Discord: intake (scaffold, nothing built)

The questionnaire from `skills/brand-discord-build/references/intake.md`, pre-filled from what this
repo already holds (`clients/naturium/brand/`). Every other line is `[BRAND TEAM: fill]`. When the
server is built, the B answers go into `creator-community-bot/clients/naturium/content/intake.json`
(branch `naturium-scaffold`). Nothing in a brand book answers section B: never guess a commission,
a policy or a code.

## A. Infrastructure (blocks the build)

| # | Item | Answer | Source |
|---|---|---|---|
| A1 | Server invite link + owner account | [BRAND TEAM: fill] | |
| A2 | Community mode ON before the build | [BRAND TEAM: confirm] | |
| A3 | Discord application named for the brand, bot token | [BRAND TEAM: fill] (token goes only in the bot repo's gitignored `clients/naturium/.env`) | |
| A4 | Bot invited with permissions `268536912` | [BRAND TEAM: confirm] | |
| A5 | Bot role dragged directly under the owner/Admin role | [BRAND TEAM: confirm] | |
| A6 | Brand book | Naturium Brand Guide 2026, Figma prototype `l7wr49Sbbt53mpRFc25gYZ` (8 sections, read 2026-11-08). It is a prototype, not Slides: slide images need the frames exported or an edit link. [BRAND TEAM: send an export or edit access] | `brand/SOURCES.md` |
| A7 | Brand canon | Coral #FD8F7D, Bone #EBEAE8, Glow Getter Yellow #FDF2A3, black and white text; Canela / Averta / Calling Code. Logo PNG: [BRAND TEAM: fill] (download hotspot not reachable; logo is black or white only, coral only for PR events and merch) | `brand/BRAND.md` |
| A8 | Who holds Affiliate Manager, Brand Team, Content Reviewer | [BRAND TEAM: fill] | |
| A9 | Live-call cadence (day, time, host) | [BRAND TEAM: fill] | |
| A10 | Support route for creator questions | [BRAND TEAM: fill] | |

## B. Content facts (ask exactly; never researched)

| Key | Answer |
|---|---|
| `commission_pct` | [BRAND TEAM: fill] |
| `commission_pct_detail` | [BRAND TEAM: fill] |
| `sample_policy` | [BRAND TEAM: fill] (note: `/sample-approval` here is drafted at $5k L30 GMV and a 183-day cooldown, both [VERIFY]; the server copy must match whatever the team confirms) |
| `sample_policy_detail` | [BRAND TEAM: fill] |
| `shipping_and_stock` | [BRAND TEAM: fill] |
| `campaign_payout` | [BRAND TEAM: fill] |
| `campaign_timezone` | [BRAND TEAM: fill] (configs use America/Los_Angeles; confirm) |
| `spark_code_terms` | [BRAND TEAM: fill] |
| `discount_code` | [BRAND TEAM: fill] |
| `referral_invite` | [BRAND TEAM: fill] |

## C. Researched facts (cite each in the bot repo's `content/SOURCES.md`)

From the Naturium Brand Guide 2026 (`brand/guide-notes.md`), usable as About-chain copy:

- Mission: "We bring the science of consistent skincare to every one, every where, every day."
- Vision: "For every one to experience skin love."
- Superpowers: Skintelligence for Every One; Biocompatible Efficacy for Every Where; Luxury for Every Day.
- Founding story: Susan Yara built a community of "skintellectuals"; skincare should not feel precious or intimidating.
- Voice: Energizing. Inviting. Intentional. "Skincare" is one word.
- Product franchises: Multi-Peptide, Multi-Bright, Barrier Bounce, Glow Getter, Dew-Glow, plus serums, acid treatments, cleansers, body care and Phyto-Glow lip.
- Standards ticker: biocompatible, gluten free, synthetic fragrance free, dermatologist tested, cruelty free, paraben free, vegan.

Press stats, review counts, retail doors: not researched yet. Each one needs a cited source or stays a `{{key}}`.
