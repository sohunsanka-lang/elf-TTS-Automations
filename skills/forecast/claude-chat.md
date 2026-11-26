# Forecast in Claude chat (Cruva MCP)

This file lets a Claude chat session with the Cruva connector build the same affiliate P&L
forecast that `/forecast` builds in a repo. Nothing has to be installed: no repo checkout, no Bun,
no API key. Add this file to a Claude Project's knowledge, or paste it into the chat, then ask:

> Build the forecast for <brand>. Product cost is <x>% of price, shipping $<y> a unit, returns <z>%.

Cost inputs that are not given stay labelled placeholders. Everything else comes from the Cruva
tools below. The method is the engine's (`engine/lib/forecast/model.ts` and `adapt-kit.ts`),
restated here so the chat can compute it by hand. When the two disagree, the engine is right and
this file needs fixing.

The chat output is a working forecast for the account team, in markdown. The client-facing HTML
page still comes from the repo run (`/forecast <client>`), because report HTML is only ever drawn
by the report kit, never by hand.

## Rules for the chat

- Read-only. Use only the five tools named below. Never call a tool that sends, approves, boosts,
  creates, updates or deletes anything.
- Never work out today's date yourself. Call `get_current_date` first and build every window from it.
- Never fill a missing number with 0 and never estimate one. If a tool errors, or a figure the
  steps need is not in its reply, stop and say which call and which figure. A figure the tool
  prints as `0.00` is a real zero.
- If the chat has a code tool, put the pulled figures into it and compute there. Either way, show
  the inputs table (Output, item 10) so every number can be checked.
- Write prose without vendor or tool names. Say "the shop's data", not the tool.

## Inputs to ask for (only if missing)

| Input | Default when not given |
|---|---|
| Brand or shop name | required |
| Product cost, % of selling price | 25%, **placeholder** |
| Shipping, $ per unit | $5, **placeholder** |
| Returns, % of GMV | 5%, **placeholder** |
| Platform referral fee | 6% (TikTok Shop standard rate) |
| Horizon, months counting the current one | 3 |
| Rate override for any case (monthly %) | none: the model's rates |
| Seasonal index for any forecast month | none: last year's comp when usable, else 1 |
| Planned total GMV Max spend for any forecast month | none: hold the last 14 days' pace |

## Tools and their quirks (probed 2026-11-26)

| Tool | Used for | Notes |
|---|---|---|
| `get_current_date` | today's date | Its reply also gives the 180-day marketplace limit. |
| `list_shops` | the shop id | Use the line whose name matches. `active: no` means no data can be read: stop. |
| `get_shop_stats` | monthly and window totals | Pass `shop_id`, `date_from`, `date_to` (both inclusive days) and `stats`. The reply is one total for the whole range, one line per stat; `grain` does not split it by month, so make one call per month. Ignore the "(up/down x%)" after each figure: that compares with the previous period of equal length. |
| `list_gmv_max_campaigns` | GMV Max spend, attributed revenue, orders | `page_size` up to 100. The `Shop totals:` line is the shop-level `ad_spend` and `ad_revenue`; campaign rows need not add up to it, so use the totals line for spend and revenue. `total campaigns: N` in the header says whether to read another `page`. |
| `search_marketplace_brands` | peer comps | `page_size` at most 100 (a larger one is a 400 error). `extra_filters: {min_gmv, max_gmv}` keeps brands inside a GMV range. `gmv`, `Creators` and `Videos` are for the search window only. `date_from` cannot be more than 180 days back. A page with fewer than `page_size` rows is the last one. |

Stat keys and the label each one prints as:

| `stats` key | Printed as |
|---|---|
| `total_gmv` | Total GMV |
| `affiliate_gmv` | Affiliate GMV |
| `total_units_sold` | Total Units Sold |
| `commission` | Commission Paid |
| `videos_posted` | Videos Posted |
| `samples_shipped` | Samples Shipped |
| `ad_spend` | Total Ad Spend |
| `distinct_creators` | Creators With Posts |
| `first_time_posters` | First Time Posters |

## Steps

### 1. Dates

Call `get_current_date`. Let **T** = today and **E** = T − 1 day (yesterday, the last complete day).

- The **current month** is T's month. It has **D** days, of which **b** = day(T) − 1 are booked.
  On the 1st, b = 0 and the whole month is forecast.
- The **forecast months** are the current month and the next horizon − 1 months.
- A **settled month** is a full calendar month that ended on or before E and has GMV.

### 2. Shop

Call `list_shops` and take the shop's id. Stop if it is not active.

### 3. Monthly history

For each of the 24 calendar months ending with E's month, call `get_shop_stats` with
`date_from` = the 1st and `date_to` = the last day (E for E's own month, which is the booked part
of the current month when b > 0). Months 1 to 13 back use all nine stat keys above. Older months
need only `total_gmv` (they are read only to place last year's months after launch).

Record per month: key (YYYY-MM), days covered, days in the month, and each stat.

### 4. Run-rate and last-year windows

Call `get_shop_stats` with `stats: ["total_gmv", "ad_spend"]` for:

| Window | Dates |
|---|---|
| trailing | E − 13 days to E (14 days) |
| last year's trailing | the same dates one year earlier (Feb 29 becomes Feb 28) |
| last year's current month | day b + 1 to day D of the current month, one year earlier |
| last year's month i (i ≥ 1) | the whole of forecast month i, one year earlier |

If the trailing window has no GMV, stop: a forecast cannot start from zero. If a last-year window
errors or has no GMV, that month's seasonal index is 1; say so in the confidence note.

### 5. GMV Max

For each of the last six settled months and the booked part of the current month, call
`list_gmv_max_campaigns` with that month's dates and `page_size: 100`. Read `ad_spend` and
`ad_revenue` from the `Shop totals:` line. Orders = the sum of `orders` over every campaign row
(read further pages when total campaigns exceeds 100). Note the campaign with the most spend in
the last month and its `roas_target`.

If this tool is not available on the shop, leave the paid layer out and say so. The fit in step 7
uses the monthly `ad_spend` stat from step 3 either way.

### 6. Peer comps (optional: run it when the connector offers `search_marketplace_brands`)

1. Find the brand: `search_marketplace_brands {search: "<brand name>", date_from, date_to}` for the
   last settled month. Take the row that is this shop's brand. Record its `brand_id` and `Category`.
2. Windows. **d** = day(E).
   - **M1** = the last settled month, **M0** = the month before it.
   - **Q** = the current month, day 1 to d; **P** = the month before it, day 1 to min(d, its days).
   - Skip P and Q when b = 0 (then E is a month end and there is no partial month).
3. Self rows: the brand search in item 1 for each of M0, M1, P and Q. These are the brand's
   marketplace GMV, a different basis from the shop's own figures, so only changes are compared.
4. For each pair (M0 → M1, then P → Q), with **s** = the brand's GMV in the earlier window:
   1. **Panel**: in the earlier window, call `{category, sort: "gmv", date_from, date_to,
      page_size: 100, extra_filters: {min_gmv: s / 2, max_gmv: s × 2}}`, reading `page` 1, 2, …
      until a short page. Keep brands with at least 100 videos, excluding this brand. The panel is
      fixed on the earlier window on purpose: choosing peers on the later window favours brands
      that grew into range and inflates the median.
   2. **Later window**: the same call for the later window with `min_gmv: s / 8, max_gmv: s × 8`.
      Look up each panel brand by `brand_id`. A panel brand not listed is counted at `s / 8` (an
      upper bound on its change, since it fell below the range or left the category). Never drop
      it: dropping keeps only the brands that held up. (The repo run uses the lowest GMV in the
      later export instead; the two agree unless panel brands fall out.)
   3. Each panel brand's change = later ÷ earlier − 1. Report the panel size, how many were
      counted at the floor, p25, median, p75 (method below), this brand's change, and its
      percentile (the share of panel changes below this brand's).
5. **Latest comp** = the P → Q pair when it exists and has a panel, else M0 → M1.
6. **Matrix**: this brand plus the 4 brands in the M1 listings nearest its M1 GMV (by
   |log(gmv ÷ brand's gmv)|) with at least 100 videos: GMV, creators, videos, GMV per video and per
   creator.

**Quantile** (p25, median, p75 and the own-history p25 in step 7): sort the values ascending; with
n values, position = (n − 1) × q; interpolate linearly between the two values either side.

### 7. Compute

Use the settled months from step 3 (oldest first).

**Measured rates** from the last three settled months (sum each stat over the three months):

- affiliate share = affiliate GMV ÷ total GMV
- commission rate = commission ÷ affiliate GMV
- revenue per unit = total GMV ÷ units sold
- samples per month = samples shipped ÷ 3, rounded

**Run rate** = trailing GMV ÷ 14 per day. **Spend pace** = trailing ad spend ÷ 14 per day.

**GMV Max response.** Over the last six settled months, x = ad spend ÷ days and y = total GMV ÷ days
per month. Fit y = organic + k·x by ordinary least squares:

- x̄, ȳ are the means; Sxx = Σ(x − x̄)², Sxy = Σ(x − x̄)(y − ȳ), Syy = Σ(y − ȳ)².
- k = Sxy ÷ Sxx, R² = Sxy² ÷ (Sxx·Syy), organic = ȳ − k·x̄, max spend/day = the largest x.
- **Not used** (k = none, and say why) when there are fewer than 4 months, Sxx = 0, k ≤ 0 or
  R² < 0.3.
- Cap k at the median attributed ROAS (GMV Max revenue ÷ spend, months with spend) when k is above it.
- Response to a daily spend s: Resp(s) = k·min(s, max) + (k ÷ 2)·max(0, s − max). Above the highest
  month measured each dollar earns half.
- Spend effect over n days when spend moves from the pace p to a plan q per day:
  n × (Resp(q) − Resp(p)). With no plan, q = p and the effect is 0. With k = none it is 0.

**Seasonal index** for forecast month i, in this order:

1. the index the account team gave for that month;
2. last year's index = (last year's window i GMV ÷ its days) ÷ (last year's trailing GMV ÷ 14), used
   only when last year's month was at least 6 months after launch: counting back from the month
   before last year's month, at least 6 consecutive months each had GMV ≥ 10% of the last settled
   month's GMV. A launch-ramp month measures growth, not season: show its index but do not use it;
3. else 1.

**Scenario rates** (monthly):

- own changes = month-over-month change of total GMV across the last six settled months (5 values).
- worst = min(p25 of own changes, 0), not below −25%.
- base = 0 (hold the run rate).
- best = max(latest comp median, 0), not above +25%; 0 when there is no comp.
- A rate the account team gave replaces that case's rate as given; label it as set by the team and
  show the model's rate beside it.
- Stop and ask if, after overrides, worst ≤ base ≤ best does not hold.

**Current month** (identical in every case):

- remaining days r = D − b; remaining spend = (plan − booked spend, floored at 0) if a plan is given,
  else spend pace × r.
- projection = booked GMV + r × run rate × seasonal index + spend effect over r days.
- It is never below booked GMV.

**Forward month j** (j = 1 for the month after the current one, with days n):

- spend = the plan if given, else spend pace × n.
- base = n × run rate × seasonal index + spend effect over n days.
- case path = max(0, base × (1 + case rate)^j).

**Affiliate split**: current month affiliate = booked affiliate GMV + (projection − booked GMV) ×
affiliate share; its commission = booked commission + (affiliate − booked affiliate) × commission
rate. Forward months: affiliate = GMV × affiliate share, commission = affiliate × commission rate.
The last two settled months use their measured figures.

**P&L per month** (the report kit's identity):

| Line | Formula |
|---|---|
| units | GMV ÷ revenue per unit |
| returns | returns % × GMV |
| net GMV | GMV − returns |
| referral fee | referral % × net GMV |
| product cost | product cost % × revenue per unit × units |
| shipping | shipping per unit × units |
| sampling | samples per month × product cost % × revenue per unit |
| commission | from the affiliate split (commission runs only on the affiliate slice) |
| contribution | net GMV − referral − product cost − shipping − sampling − commission |
| after GMV Max | contribution − that month's GMV Max spend |

GMV Max spend sits below contribution because its attributed revenue overlaps shop GMV; never add
attributed revenue to GMV.

**Scenario bottom line**: for each case, sum over the forecast months of the P&L contribution after
GMV Max, using the case's GMV, the base month's affiliate share and commission per GMV dollar, and
that month's planned spend.

**Next $1,000 of GMV Max** (when k is used): at the current month's planned daily spend q over the
remaining days r, extra GMV = r × (Resp(q + 1000/r) − Resp(q)). Report the extra GMV, the extra
contribution (current-month P&L with GMV scaled up by that amount) and that minus $1,000.

**Sensitivity grid**: rows = monthly rates −20%, −10%, 0, +10%, +20%, +30% plus each case's rate;
columns = product cost 15%, 25%, 35%, plus the product cost used if it is not one of them. Each cell = the sum over forecast months
of contribution after GMV Max, with month j's GMV, affiliate and commission = the base path ×
((1 + row rate) ÷ (1 + base rate))^j (j = 0 for the current month, so booked days do not move). The
cell at the base rate and the product cost used must equal the base card.

**Cohort** for the last seven months: posting creators (Creators With Posts), new creators (First
Time Posters), and affiliate GMV per posting creator. Retention and top-50 kept need the full video
roster, which the repo run reads; show them as "-" here.

### Worked check (fictional numbers)

November, 30 days, T = Nov 26, so b = 25 booked days with $100,000 GMV. Trailing 14 days =
$70,000, so the run rate is $5,000/day. Seasonal index 1, no spend plan.

- Current month = 100,000 + 5 × 5,000 = **$125,000** in every case.
- December (31 days), base = 31 × 5,000 = **$155,000**. Worst at −8%: 155,000 × 0.92 = **$142,600**.
- January (31 days), worst = 155,000 × 0.92² = **$131,192**.

## Output

Reply in this order, with every dollar rounded to the nearest dollar:

1. **Headline**: current-month base, last forecast month's worst-to-best range, latest peer comp
   (this brand's change vs the peer median), and any placeholders.
2. **Section 1, creators**: the cohort table.
3. **Section 2, comps**: the growth comp table per pair (self, p25, median, p75, percentile, panel
   size, at floor), the last-year index per forecast month (index, used or not, why), and the matrix.
4. **Section 3, trend and assumptions**: the last 11 settled months (total GMV, affiliate GMV,
   videos, GMV Max spend, change on the month before), then the assumptions table: run rate and its
   window, commission rate, affiliate share, revenue per unit, samples per month, GMV Max response
   (k, R², months, capped or not, or why not used), seasonality and its source, each case's rate
   and its basis, and each cost input with "placeholder" where it is one.
5. **Section 4, monthly P&L (base)**: the last two settled months (actual), then the forecast
   months, current month marked with "x of D days booked". All the P&L lines, then GMV Max spend and
   contribution after it.
6. **Sections 5 and 6**: the current month's GMV split into each P&L line as a share of GMV.
7. **Section 7, scenarios**: GMV by month per case with its rate, and each case's bottom line.
8. **Section 8, paid layer**: GMV Max spend, attributed revenue, ROAS, orders and cost per order by
   month, the top campaign, the response and the next $1,000.
9. **Section 9, sensitivity**: the grid, with the three case cells marked A, B, C.
10. **Inputs table**: every call made (tool, dates, figures read), so the numbers can be checked
    or re-entered in the repo.
11. **Confidence**: what is measured, what is assumed, what was degraded (no peers, last year
    unusable, a call that failed), and that scenarios are ranges, not promises.

## Checks before sharing

- The current month is at least booked GMV and is the same in all three cases.
- worst ≤ base ≤ best, and every derived rate is within ±25%.
- The sensitivity cell B equals the base card.
- Placeholders are named in the headline.
- Every figure in the inputs table came from a tool reply in this chat.
