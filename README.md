# hydrogen-app-metafield-editor
## Migrating existing photos into content/ (P4)

`npx tsx scripts/migrate/photos.ts` converts `product-data/photography/photos/*.json` and every plant image into `content/photos/<year>/<handle>.md`, writes `scripts/migrate/out/photo-map.json` (plant handle, carousel/journal role, photo handle) and seeds `.sync/state.json` with each photo's existing Shopify file ID (`photo:<handle>` → `file`). It makes one read-only files query. `--no-state` skips Shopify and the state file. Re-running produces identical output.
