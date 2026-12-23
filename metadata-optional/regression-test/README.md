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

3. **Grant required `__mj.UserRole` & verify run identity**:
   - `scripts/world/arch-world-loader.mjs` seeds `__mj.User` rows but does **not** insert `__mj.UserRole` rows. Grant the real MJ role **`Space Participant`** (`Identities[].RoleNames`) in `__mj.UserRole` to the canonical ARCH-WORLD personas in live databases before executing RLS-checked flows (do **not** grant unfiltered `UI`/`Developer` bypass roles when testing RLS).
   - **Required `REG-COMMUNITY-*` run identity**: **`samuel-okafor`** (`samuel.okafor@agpa-guild.org`), who is an active member of all 3 open ARCH-WORLD spaces (`national-practice-commons`, `mass-timber-sustainable-guild`, `licensure-emerging-professionals`), holding the **`Space Participant`** MJ role — **or** a user holding a non-RLS MJ role. Both `REG-COMMUNITY-0001.json` and `REG-COMMUNITY-0002.json` declare `InputDefinition.auth.bindings` using MJ's dev-auth-proxy `APIKey` header format (`HeaderName: "X-MJ-Dev-User"`, `Key: "samuel.okafor@agpa-guild.org"`, `domains: ["localhost"]`).

4. **Emit `world-manifest.community.json`** (until the declarative `community-world` descriptor in `IT-COMMUNITY-0001` is bound to a registered `IntegrationTestDriver` bundle):
   - The bare command below emits a **community-only** manifest (1 layer: `bizapps-community`):

     ```bash
     node packages/IntegrationTests/world/export-world-manifest.mjs
     ```

   - For the full 4-way merged DAG manifest, pass `--require-upstreams` and `--git-sha <sha>` together with `*_WORLD_MANIFEST_PATH` env vars (`CORE_MJ_WORLD_MANIFEST_PATH` optional, `COMMON_WORLD_MANIFEST_PATH`, `TASKS_WORLD_MANIFEST_PATH`, `COLLABORATION_WORLD_MANIFEST_PATH`, `FORMS_WORLD_MANIFEST_PATH`, `WORLD_MANIFEST_OUTPUT`, `GIT_SHA`) or CLI flags (`--core-manifest`, `--common-manifest`, `--tasks-manifest`, `--collaboration-manifest`, `--forms-manifest`, `--upstream`, `--require-upstreams`, `--git-sha`, `--generated-at`, `--out`):

     ```bash
     COMMON_WORLD_MANIFEST_PATH=../bizapps-common/world-manifest.common.json \
     TASKS_WORLD_MANIFEST_PATH=../bizapps-tasks/world-manifest.tasks.json \
     COLLABORATION_WORLD_MANIFEST_PATH=../bizapps-collaboration/world-manifest.collaboration.json \
     FORMS_WORLD_MANIFEST_PATH=../bizapps-forms/world-manifest.forms.json \
     node packages/IntegrationTests/world/export-world-manifest.mjs --require-upstreams --git-sha "$(git rev-parse HEAD)"
     ```

     `--require-upstreams` throws and exits non-zero unless all 4 required upstream layers (`bizapps-common`, `bizapps-tasks`, `bizapps-collaboration`, `bizapps-forms`) are present in the merged `Layers` array.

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
