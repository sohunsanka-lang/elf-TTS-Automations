# Forecast engine

`pull → project → adapt → render`, one module each:

| File | Kind | Role |
|---|---|---|
| `pull.ts` | I/O | Read-only Cruva REST: monthly `/shop/stats`, the affiliate video roster, GMV Max. Returns a closed set of error kinds (`auth`, `http`, `network`, `drift`, `empty`); fetch and sleep are injected. |
| `project.ts` | pure | The only source of forward numbers. Compounds each GMV line from the baseline at user-set monthly rates per case; refuses a missing rate; 0 is the only way to get a flat line. |
| `cohort.ts` | pure | Posting creators, retention, new creators, top-50 kept, from the roster. Evidence, not a driver. |
| `adapt-kit.ts` | pure | Client config + pull + projection → the report kit's `forecast` page data, including every sentence that states a number. |
| `../run-record.ts` | I/O | `forecast.run.json` beside every deliverable, refusing to write without the inputs snapshot. |
| `../api-guard.ts` | pure | Vendored drift guard (shared convention). |
| `../../build-forecast.ts` | entry | CLI `pull` / `render` / `run`; holds the policy (stats or roster failure = stop, GMV Max failure = degrade and record). |

The P&L identity lives in the kit page (`pages/forecast.ts` `pnl()`), so the P&L table, the
scenario cards and the sensitivity grid all run on one function.

Config reference: `../../configs/forecast.example.json`. Tests: `../../tests/`.
