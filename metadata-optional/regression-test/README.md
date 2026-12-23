# BizApps Community — Optional UI Regression Tests (`metadata-optional/regression-test`)

Native MemberJunction `MJ: Tests` (`Computer Use`) metadata for Release Fortress Stage B Level 4 UI regression verification.

Push manually when needed:

```bash
mj sync push --dir=metadata-optional/regression-test
```

## Database Prerequisite, Env Vars & World Manifest Generation

1. **Build required packages** before invoking `scripts/world/arch-world-loader.mjs` (which imports `Entities` and `CoreEntitiesServer` `dist/` bundles):

   ```bash
   pnpm --filter @mj-biz-apps/community-entities build
   pnpm --filter @mj-biz-apps/community-core-entities-server build
   ```

2. **Seed canonical `ARCH-WORLD` (AGPA) database rows** using the required dialect connection env var:

   ```bash
   # SQL Server (requires ARCH_WORLD_MSSQL_URL)
   ARCH_WORLD_MSSQL_URL="Server=...;Database=...;..." node scripts/world/arch-world-loader.mjs --apply-db --dialect sqlserver

   # PostgreSQL (requires ARCH_WORLD_PG_URL or DATABASE_URL)
   ARCH_WORLD_PG_URL="postgres://..." node scripts/world/arch-world-loader.mjs --apply-db --dialect postgres
   ```

   > **Note:** `--dialect sqlite` writes `.local-storage/arch-world.sqlite` for offline/local CI harnesses only and **cannot** back live MJ Explorer `REG-COMMUNITY-*` runs.

3. **Emit `world-manifest.community.json`** (until the declarative `community-world` descriptor in `IT-COMMUNITY-0001` is bound to a registered `IntegrationTestDriver` bundle):

   ```bash
   node packages/IntegrationTests/world/export-world-manifest.mjs
   ```

All regression test definitions consume the persisted PascalCase `world-manifest.community.json` (`Configuration.checks[0].config.worldManifestPath` in `IT-COMMUNITY-0001`, `noTeardown: true`) using MemberJunction's `ResolveWorldVariables` grammar:

- Record ID (URLs / lookups): `{{world.records.bizapps-community.<bucket>.<slug>}}`
- Record Name (ALL human-visible assertions and `judgeValidationCriteria`): `{{world.records.bizapps-community.<bucket>.<slug>.KeyFields.Name}}`

## Playwright Bridge Target

Deterministic headless Chromium browser verification specs run via MemberJunction's `PlaywrightTestDriver` targeting:

- **Config**: [`playwright.config.mjs`](../../playwright.config.mjs)
- **Specs**: `e2e/**/*.spec.mjs`
- **Multi-viewport artifact viewer harness**: [`test-harnesses/integration.mjs`](../../test-harnesses/integration.mjs)
- **Local command**: `pnpm run test:e2e` (or `pnpm run test:browser` for integration + e2e + OpenApp readiness)

## `CK_Test_Status` & Append-Only IDs

- `Status` must satisfy `CK_Test_Status` (`Pending | Active | Disabled`).
- Never delete, rename, or reuse a `REG-COMMUNITY-*` test ID or `primaryKey.ID`. Retire tests by setting `"Status": "Disabled"` and `"Configuration": { "deprecatedReason": "..." }`. Enforced by `pnpm run check:test-ids`.
