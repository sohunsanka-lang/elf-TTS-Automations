# Forecast engine

`pull → model → adapt → render`, one module each:

| File | Kind | Role |
|---|---|---|
| `pull.ts` | I/O | Read-only Cruva REST: monthly `/shop/stats`, the run-rate and last-year windows (`total_gmv`, `ad_spend`), the affiliate video roster, GMV Max. Returns a closed set of error kinds (`auth`, `http`, `network`, `drift`, `empty`); fetch and sleep are injected. |
| `model.ts` | pure | The only source of forward numbers: GMV Max fit, booked + run-rate projection, peer growth comps, last year's index with the launch-ramp gate, derived scenario rates. |
| `peers.ts` | pure | Marketplace export CSV → the committed peer capture (used by `../../capture-peers.ts`). |
| `cohort.ts` | pure | Posting creators, retention, new creators, top-50 kept, from the roster. Evidence, not a driver. |
| `adapt-kit.ts` | pure | Client config + pull + peer capture → the report kit's `forecast` page data, including every sentence that states a number. Also the window plan the pull uses. |
| `../run-record.ts` | I/O | `forecast.run.json` beside every deliverable, refusing to write without the inputs snapshot. |
| `../api-guard.ts` | pure | Vendored drift guard (shared convention). |
| `../../build-forecast.ts` | entry | CLI `pull` / `render` / `run`; holds the policy (stats, windows or roster failure = stop; GMV Max failure or no capture = degrade and record). |
| `../../capture-peers.ts` | entry | Saved marketplace exports → `clients/<client>/configs/forecast-peers.json`. |

The P&L identity lives in the kit page (`pages/forecast.ts` `pnl()`), so the P&L table, the
scenario cards and the sensitivity grid all run on one function.

Config reference: `../../configs/forecast.example.json`. Tests: `../../tests/`.
