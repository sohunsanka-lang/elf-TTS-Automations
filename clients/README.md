# clients/

One folder per client. A skill lives in `skills/` and knows nothing about any one client; a client
folder holds only what makes a run about THAT shop: its configs, its notes, its reports.



## The roster is the source of truth

[`account-map.json`](account-map.json) lists every shop this repo may touch. `scripts/check-shops.ts`
(part of `bun run check`) fails if:

- a `clients/<slug>/` folder has no row in the map, or
- any `configs/*.json` carries a `cruva_shop_id` that is not in the map under that same slug.

A Cruva key is account-scoped. The shop id in the config is the only thing deciding whose numbers a
report shows, and a wrong one fails silently. That is why ids are generated, never typed.

## Add a client

```bash
# 1. find the shop id (read-only)
curl -s -H "x-api-key: $CRUVA_API_KEY" https://api.cruva.com/v1/account/shops | jq '.data[] | {shop_name, shop_id, plan}'

# 2. add a row to account-map.json (display_name, slug, cruva_shop_name, cruva_shop_id, plan)

# 3. generate the folder
bun run scaffold-client -- --slug <new-slug>

# 4. fill the [FILL] fields in configs/ and notes/brief.md, then
bun run check
```

`--force` regenerates configs from the map and overwrites hand-filled fields (the brief's product,
the gap cohort). Use it only with a clean git tree.
