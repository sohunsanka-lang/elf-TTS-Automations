# angle-analyzer / supabase

Schema for **one client's content database**: a Supabase project of its own, never shared between
clients. The engine reads only the two env var names in the client config's `supabase` block
(`url_env`, `key_env`). The key is a **secret** key (bypasses RLS); RLS is on with no policies, so a
publishable key reads and writes nothing.

## Apply

Run `migrations/20261108_angle_analyzer_init.sql` in the project's SQL editor (or the Supabase MCP
`apply_migration`). Then check all four tables answer over REST (replace the two names with the
client's):

```bash
bun -e 'const U=Bun.env.SUPABASE_URL_X_CONTENT_DB!, K=Bun.env.SUPABASE_KEY_X_CONTENT_DB!; for (const t of ["videos","video_analyses","spend_ledger","run_lock","runs"]) { const r = await fetch(`${U}/rest/v1/${t}?select=*&limit=0`, { headers: { apikey: K, Authorization: `Bearer ${K}` } }); console.log(t, r.status); }'
```

All four must print 200.

## `videos`: one row per tracked video

| Column | Meaning |
|---|---|
| `video_id` | TikTok video id, primary key |
| `handle`, `url`, `caption`, `posted_on`, `product_name` | identity, from Cruva `/affiliate/videos/list` |
| `views`, `gmv`, `units`, `metrics_at` | latest metrics, refreshed every run; null when Cruva returned none |
| `status` | `pending`, `done`, `restricted` (not served, or over the size cap), `failed` |
| `attempts`, `last_error` | retry bookkeeping, up to `maxAttempts` |

## `video_analyses`: one row per analysed video

| Column | Meaning |
|---|---|
| `transcript`, `on_screen_text`, `language` | what the video says and shows |
| `hook`, `selling_points`, `content_angle`, `content_type`, `tone` | the creative components (`content_type` is null when Cruva supplied the analysis) |
| `theme` | one key from the client config's `themes` |
| `brief_month`, `brief_angle`, `brief_match`, `confidence`, `evidence` | brief mode: the month judged against, the angle key or `none`, `strong`/`partial`/`none`, 0-1 (capped for caption-only), quoted evidence. All null when the month has no brief |
| `source` | `cruva`, `gemini` or `caption` |
| `model`, `prompt_version`, `cost_usd`, `raw` | who answered (the confirm model when it ran), against which prompt and brief, at what cost, and the raw answers |

## `runs`: one row per live run

Inserted after the run lock is taken, closed at the end with `exit_code` (0 done, 3 cap stop, 1
fault), `stop_reason`, the counts and `cost_usd`. Dry runs and `--metrics-only` write none. A row
with `finished_at` null is a run that was killed before it could close it. Latest run:
`select * from runs order by started_at desc limit 1;`

## `spend_ledger` and `run_lock`

`spend_ledger` holds one append-only row per billed Gemini call (rejected answers and re-judges
included); `entry_id` is unique, so a retried write is stored once. The weekly cap is seeded from it.
`run_lock` holds one row, `angle-analyzer`, leased for 30 minutes and renewed after every video. To
clear a killed run's lock early: `delete from run_lock where name = 'angle-analyzer';`

## Useful queries

```sql
-- Videos, views and GMV per theme
select a.theme, count(*) videos, sum(v.views) views, sum(v.gmv) gmv
from videos v join video_analyses a using (video_id) group by a.theme order by gmv desc nulls last;

-- Brief compliance for a month
select brief_angle, brief_match, count(*) from video_analyses where brief_month = '2026-11'
group by 1, 2 order by 1, 2;

-- Spend this ISO week (what the cap reads)
select sum(cost_usd) from spend_ledger where at >= date_trunc('week', now() at time zone 'utc');
```
