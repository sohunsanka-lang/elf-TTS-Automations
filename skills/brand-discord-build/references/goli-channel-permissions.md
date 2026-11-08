# Goli Nutrition: which channels accept messages (audited 2026-09-21)

Reference server 1314183460306292777, read from a plain member account in Chrome
(logged-in Discord). Method: walk every sidebar link, read the composer. Three states:
**open** = a message box ("Message #channel"); **locked** = "You do not have permission to
send messages in this channel."; **follow bar** = announcement channel showing only
"Follow to get this channel's updates" (no send permission either).

`[P]` = the sidebar marks it "Private Channel": hidden from @everyone, unlocked by the
✅ Get Access button in start-here (Goli gates the whole server behind a verification role).
Only start-here, viral-videos and tiktok-shop-rules are visible before verification.

| Category | Channel | Type | Can post | Notes |
|---|---|---|---|---|
| Verification | ✅┃start-here | text | locked | bot welcome image + "Get Access" button, nothing else |
| Home | 📢・announcements [P] | announcement | follow bar | brand updates |
| Home | 👋┃welcome [P] | text | locked | the welcome + follow-up posts |
| Home | 🏆┃campaigns [P] | text | locked | live campaigns, how to enter |
| Home | ⭐┃success-stories [P] | text | locked | brand-picked creator stories |
| Home | 🏆┃viral-videos | announcement | follow bar | brand reposts of top videos |
| Home | 👥┃referral-link [P] | text | locked | one permanent invite |
| Home | 📘┃tiktok-shop-rules | text | locked | platform compliance |
| Community | 💬┃community-chat [P] | text | **open** | |
| Community | 🙋┃introductions [P] | text | **open** | |
| Community | 💬┃spanish-chat [P] | text | **open** | brand-specific, do not copy |
| Community | 📜┃rules [P] | text | locked | Community rules channel |
| Community | 💰┃wins [P] | text | **open** | |
| Community | 💡┃tips-from-creators [P] | text | **open** | |
| Community | 🍬┃zero-sugar [P] | text | locked | product-line info channel |
| Community | 📞 Live Calls | stage | stage | no composer; join as audience |
| About Goli | 📕┃our-mission [P] | text | locked | slide images + Next link |
| About Goli | 📕┃our-values [P] | text | locked | |
| About Goli | 📕┃our-principles [P] | text | locked | |
| About Goli | 📕┃goli-for-good [P] | text | locked | |
| About Goli | 📕┃about-us [P] | text | locked | 5-section text post |
| About Goli | 📕┃our-products [P] | text | locked | PDFs + images |
| Resources | 🌐┃partners-program [P] | text | locked | |
| Resources | ❓┃faq [P] | text | locked | two-block FAQ |
| Resources | ⚠┃violation-help [P] | text | locked | how-to, not a help desk |
| Resources | 🎟┃spark-code [P] | text | locked | instructions only |
| Resources | 🏷┃discount-codes [P] | text | locked | |
| Resources | 🎥┃live-flash [P] | text | locked | live-sale drops |
| Resources | call-recording-channel [P] | text | **open** | recordings; members can reply |

Score: 28 channels, 6 open (5 chat + recordings), 1 stage, 21 locked. Goli has **no** open
"ask the team" channel; questions go to community-chat.

## Rule of thumb

Lock everything the brand broadcasts: welcome/start, announcements, rules, compliance,
campaigns, codes, referral, the whole About category, FAQ and every "how to" resource.
Leave open only the places members talk to each other: introductions, general chat, wins,
tips, and any recordings/replay channel. A stage needs nothing (no text composer).

## Mapping to CAKES template flags

| Goli | CAKES channel | `read_only` |
|---|---|---|
| start-here + welcome | start-here | true |
| announcements | announcements | true |
| rules + tiktok-shop-rules | rules | true |
| campaigns | campaigns | true |
| success-stories / viral-videos | trends-and-inspo | true (brand posts) |
| referral-link | referral-link | true |
| community-chat | general-chat | false |
| introductions | introductions | false |
| wins | wins | false |
| tips-from-creators | tips-from-creators | false |
| (no equivalent) | off-topic | false |
| Live Calls | live-calls (stage) | n/a |
| About Goli (6) | ABOUT CAKES (7) | true |
| faq | faq | true |
| spark-code | spark-codes | true |
| discount-codes | discount-codes | true |
| live-flash | product-drops | true |
| violation-help | need-help | **false** by our choice: CAKES has no verification funnel and Goli routes questions to chat; we keep one open ask-the-team channel |
| (no equivalent) | content-review | false (members post links for notes) |

Result: the CAKES template built 9/22 already matches Goli on every mapped channel. The
two deliberate departures (need-help and content-review open) are the coaching-program
channels Goli does not run. Nothing to flip.
