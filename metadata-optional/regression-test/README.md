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

3. **Grant required `__mj.UserRole` & verify run identities**:
   - `scripts/world/arch-world-loader.mjs` seeds `__mj.User` rows but does **not** insert `__mj.UserRole` rows. Grant the real MJ role **`Space Participant`** (`Identities[].RoleNames`) in `__mj.UserRole` to the canonical ARCH-WORLD personas in live databases before executing RLS-checked flows (do **not** grant unfiltered `UI`/`Developer` bypass roles when testing RLS isolation).
   - **Entity read permission for Hub load (`Forum Topic Tags`)**: The `REG-COMMUNITY-*` run identity also requires a role with **read access to `MJ_BizApps_Community: Forum Topic Tags`** (e.g., granting **`UI`** alongside **`Space Participant`**) so Hub load queries do not fail with denied-permission errors or console errors.
   - **Required `REG-COMMUNITY-*` run identities**:
     - **`REG-COMMUNITY-0001.json`**: **`samuel-okafor`** (`samuel.okafor@agpa-guild.org`), an active member of all 3 open ARCH-WORLD spaces (`national-practice-commons`, `mass-timber-sustainable-guild`, `licensure-emerging-professionals`).
     - **`REG-COMMUNITY-0002.json`**: **`rachel-goldstein`** (`rachel.goldstein@agpa-guild.org`, `ARCH_MEMBERS[21]`), who owns the seeded interactive quiz `Artifact` and `ArtifactVersion` (`IBC 2027 Mass Timber Readiness Challenge`) **and** is an active member of all 3 open ARCH-WORLD spaces.
     - Both tests declare `InputDefinition.auth.bindings` using MJ's dev-auth-proxy `APIKey` header format (`HeaderName: "X-MJ-Dev-User"`, `domains: ["localhost"]`).
   - **Dev-auth proxy requirement (`DEV_AUTH_EMAIL_SUFFIX`)**: `docker/regression/scripts/dev-auth-proxy.cjs` defaults `DEV_AUTH_EMAIL_SUFFIX` to `@regression.test`. Running against `@agpa-guild.org` personas requires:
     - `MJ_DEV_AUTH_ENABLED=1`
     - `DEV_AUTH_EMAIL_SUFFIX=@agpa-guild.org`
     - The `X-MJ-Dev-User` header binding applies **only** when Explorer is reached through `docker/regression/scripts/dev-auth-proxy.cjs`.

4. **Emit `world-manifest.community.json`** (validated by the registered `community-world` CW1–CW4 bundle in [`packages/IntegrationTests/index.mjs`](../../packages/IntegrationTests/index.mjs), loaded via repo-root `mj.config.cjs` `testing.checkModules`):
   - The bare command below emits a **community-only** manifest (1 layer: `mj-bizapps-community`, resolving `Layer.GitSha` via `git rev-parse HEAD` when `GIT_SHA` / `--git-sha` is unset):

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

     `--require-upstreams` throws and exits non-zero unless all 4 required upstream layers (`mj-bizapps-common`, `mj-bizapps-tasks`, `mj-bizapps-collaboration`, `mj-bizapps-forms`) are present in the merged `Layers` array, and `GitSha` is strictly validated against `/^[0-9a-fA-F]{40}$/`.

All regression test definitions consume the persisted PascalCase `world-manifest.community.json` (`Configuration.checks[0].config.worldManifestPath` in `IT-COMMUNITY-0001`, `noTeardown: true`) using MemberJunction's `ResolveWorldVariables` grammar:

- Record ID (URLs / lookups): `{{world.records.mj-bizapps-community.<bucket>.<slug>}}`
- Record Name (ALL human-visible assertions and `judgeValidationCriteria`): `{{world.records.mj-bizapps-community.<bucket>.<slug>.KeyFields.Name}}`

## Playwright Bridge Target

Deterministic headless Chromium browser verification specs run via MemberJunction's `PlaywrightTestDriver` targeting:

- **Config**: [`playwright.config.mjs`](../../playwright.config.mjs)
- **Specs**: `e2e/**/*.spec.mjs`
- **Multi-viewport artifact viewer harness**: [`test-harnesses/integration.mjs`](../../test-harnesses/integration.mjs)
- **Local command**: `pnpm run test:e2e` (or `pnpm run test:browser` for integration + e2e + OpenApp readiness)

## `CK_Test_Status` & Append-Only IDs

- `Status` must satisfy `CK_Test_Status` (`Pending | Active | Disabled`).
- Never delete, rename, or reuse a `REG-COMMUNITY-*` test ID or `primaryKey.ID`. Retire tests by setting `"Status": "Disabled"` and `"Configuration": { "deprecatedReason": "..." }`. Enforced by `pnpm run check:test-ids`.
