# Reading and keeping data: the rules

> Freshness: verified 2026-12-01 · method: live-probe + cited sources · scope: how an engine reads a
> vendor list endpoint and its own database. The Cruva measurements below were taken on a
> production shop on 2026-12-01; the general rules cite their source.

How an engine pulls rows from a vendor API and keeps them in a database. Every engine follows these;
`scripts/check-paging.ts` enforces the ones a script can see. The shared code is
`skills/weekly-exec-report/engine/lib/cruva/paging.ts` (the same file is copied into each engine that
reads a list; the check fails on a copy that differs) and, for Supabase, `select` in
`skills/angle-analyzer/engine/lib/db/supabase.ts`.

## 1. Never page deep

A request that says "skip N rows, give me the next 100" makes the server read and throw away all N
rows first, so page 100 costs a hundred times page 1 and a full walk costs the square of the row
count [1][2][3]. It is also wrong while data is changing: a row inserted or removed mid-walk shifts
every later row by one, so rows are skipped or repeated and the job still exits clean [1][4].

- No request skips more than 1,000 rows (`SLICE_ROWS`).
- Cruva refuses an offset past 10,000 with `400 Maximum offset is 10000` (measured 2026-09-24 on
  `/affiliate/videos/list`, 2026-11-27 on `/affiliate/samples/list`, 2026-11-30 on
  `/affiliate/crm/list`). Reaching that cap means the read was designed wrong. It is never a limit
  to plan around.

## 2. To read everything in a range, cut the range by time

Count the range, and if it holds more than a slice, split it in half by time and count each half,
until every piece is small. Read each piece in a stable order and de-duplicate by id, because
adjacent pieces share their boundary instant. A piece that returns fewer rows than its own count is
split and read again [4].

- `walkSlices` in `paging.ts` does this. Measured 2026-12-01: one month of 11,662 videos read in 16
  slices and 156 requests, 11,662 of 11,662 rows, deepest offset 900, 70 seconds.
- `/affiliate/videos/list` accepts ISO instants in `filters.date_range`, not only days (probed
  2026-12-01: a day's two 12-hour halves sum to the day's count), so a busy day is cut into hours.
- `/affiliate/samples/list` takes the same instants in `filters.date_range` (probed 2026-12-01: a
  day's two halves sum to the day, 143 + 136 = 279). Given days, its `to` is an inclusive day: two
  days counted 497, the same as the instants through the next midnight. It returns 100 rows a request
  whatever `page_size` asks for, so a reader that waits for a page shorter than 200 stops after one.
- A flat `date_from` / `date_to` on `/affiliate/videos/list` is ignored: it counted 154,228 rows
  against 11,319 for the same month under `filters.date_range` (probed 2026-12-01).
- Bound every request on both ends. A window whose end is "now" grows while it is being read [4].
- Sort by something that does not change after the row is written (post time, id). Sorting by a
  value that moves, like GMV, reorders rows mid-walk [4].

## 3. A ranked read is a top-N read

"Sorted by GMV, descending" is for the top of the list. Read from the top and stop at the first row
below what the job needs (the first $0 creator, the cap). If the job needs every row and the rows
carry a time, it is not a ranked read: read by time slice (rule 2) and sort locally.

- `readRanked` in `paging.ts` does this, 1,000 rows a request. `/timeseries/affiliates`,
  `/timeseries/videos` and `/timeseries/products` return 1,000 a request (probed 2026-12-01: 1,000 a
  page gave the same GMV-bearing rows as 100 a page on a production shop, 1,097 creators and 538
  videos, same ids and sums). A month's creators with sales is two requests, not twenty.
- Those three endpoints have no count and no GMV band filter (probed 2026-12-01: `just_count` and
  seven spellings of a max-GMV filter were all ignored). A roster the job wants deeper than 2,000
  rows therefore still skips more than a slice on its later requests. `readRanked` reports that in
  `deep` and the engine logs it; nothing on our side can cut it further. Measured 2026-12-01: the
  health score's 4,000-creator roster is 4 requests with a deepest offset of 3,000 (it was 40).
- `/intelligence/products/creators/list` takes 100 rows a request at most (`400 Maximum page_size
  is 100`, probed 2026-12-01) and returns `has_more`. One product's creators in a window were 64
  rows on the shop probed.

A short bounded read (a pending queue, a name lookup) is not a ranked walk either: call
`withinSlice` before each request so the bound is enforced. It throws before a request that would
skip more than 1,000 rows.

## 4. Look rows up by id when you know the ids

`filters.video_ids` takes 100 ids and returns those 100 rows with no paging at all (confirmed live
2026-09-28). Refreshing rows already in the database is an id lookup, never a re-walk of the range
they came from.

## 5. Each automation declares what it refreshes, and why

There is no single right refresh rule. A daily content tracker needs every tracked video's numbers
current; a weekly report needs a closed week; an audit needs one full read. What is not acceptable
is a refresh nobody chose. Each engine states its policy in its SKILL.md under "Data basis":

- which rows are read on every run, and which only once
- how far back a run re-reads (the lookback), and what observed lateness justifies it [5][6]
- what a full re-read costs in requests, so a growing one is noticed

`check-paging` flags `sweep` (a run that re-reads everything since a start date) so that choice is
visible and reviewed, not accidental.

## 6. State lives in the database, never in a local file

A cloud run starts from a fresh clone. Anything written under `clients/*/data/` is gone on the next
run, so a cache there makes every scheduled run a first run. Whatever a later run needs (what was
read, what was done, what failed) is a row in the client's database.

## 7. Writes are upserts on a natural key

Running the same load twice must leave the same table as running it once [5][7]. Write with
`on_conflict` on the row's real key (`video_id`), never a blind insert. This is what makes rules 2
and 5 safe: overlapping slices and lookbacks re-read rows on purpose, and the upsert absorbs them.

## 8. Read your own database by key, not by offset

The same deep-offset cost and drift apply to your own tables [1][2]. A table with a unique key is
read by keyset: order by the key, and ask each time for the rows after the last key seen. A read
with no `order` has no defined page boundaries at all, so an offset walk over it can return a row
twice and another never.

- `select` does this for every table in `TABLE_KEYS`. Checked 2026-12-01 against a production
  project: 18,786 videos, 18,786 analyses and 22,156 grades read with no duplicate and no gap.
- PostgREST gotcha, measured 2026-12-01: in a plain filter the value goes bare
  (`video_id=gt.123`). Quoted (`video_id=gt."123"`), the quotes are read as part of the value, the
  filter matches every row, and the walk never ends. Inside `or=(...)` the value must be quoted.
  `select` stops with an error when a page does not move past the last key.

## 9. Advance a watermark only after the write

If a job tracks "read up to here", it moves that mark after the rows are committed, never before,
and never to "now": to the newest row actually loaded [5][6]. A failed run then re-reads the same
window. A backfill of old ranges does not move the mark the daily run depends on [5].

## 10. Reconcile

Compare what was stored with what the source says exists (a `just_count` per month is one request).
A read that silently lost 3% is found by the count, not by an error. Report the gap; do not hide it.

## Sources

1. Sequin, "Keyset Cursors, Not Offsets, for Postgres Pagination": https://blog.sequinstream.com/keyset-cursors-not-offsets-for-postgres-pagination/
2. Zero-Downtime Schema, "Keyset vs OFFSET Pagination for Backfills": https://www.zero-downtime-schema.com/zero-downtime-schema-evolution-patterns/backfill-optimization/cursor-based-vs-keyset-pagination-for-large-backfills/
3. Sentry, "Paginating large datasets in production: why OFFSET fails and cursors win": https://blog.sentry.io/paginating-large-datasets-in-production-why-offset-fails-and-cursors-win/
4. John Nessime, "Backfill Historical API Data into S3 Without Gaps": https://john-nessime.com/blog/devops/backfill-historical-api-data-into-s3/
5. DataDank, "Incremental Loads, Watermarks and Backfills": https://datadank.com/etl-elt/incremental-loading-watermarks-backfills/
6. Windmill docs, "Ingestion: incremental cursors": https://www.windmill.dev/docs/core_concepts/pipelines/ingestion
7. DataHacks, "Pulling JSON From APIs Into a Database Reliably": https://datahacks.dev/library/pulling-json-apis-database-reliably
