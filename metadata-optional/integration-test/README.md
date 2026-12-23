# BizApps Community — Optional Integration Tests (`metadata-optional/integration-test`)

Native MemberJunction `MJ: Tests` metadata for Release Fortress Stage B Level 4 (`mj-bizapps-community`).

Push manually when needed:

```bash
mj sync push --dir=metadata-optional/integration-test
```

## Included Tests

- **`IT-COMMUNITY-0001`**: Registered integration test (`bundleRegistrationStatus: "registered"`, bundle `community-world` CW1–CW4 in [`packages/IntegrationTests/index.mjs`](../../packages/IntegrationTests/index.mjs) loaded via repo-root `mj.config.cjs` `testing.checkModules`) for verifying the database-backed **`ARCH-WORLD`** (American Guild of Practicing Architects) dataset (`noTeardown: true`) defined in [`scripts/world/arch-world-data.mjs`](../../scripts/world/arch-world-data.mjs) and idempotently loaded into SQL Server, PostgreSQL, or offline SQLite via [`scripts/world/arch-world-loader.mjs`](../../scripts/world/arch-world-loader.mjs) (`--apply-db`, 27 FK-safe tables including 26 real `MJ: Users` rows, 4 spaces, 13 forums, 22 topic tags, 68 posts, and the interactive quiz `Artifact`/`ArtifactVersion`). Emits PascalCase `world-manifest.community.json` (`Configuration.checks[0].config.worldManifestPath`, 115 canonical records, 7 personas) via [`packages/IntegrationTests/world/export-world-manifest.mjs`](../../packages/IntegrationTests/world/export-world-manifest.mjs), merging all 4 upstream manifests (`mj-bizapps-common`, `mj-bizapps-tasks`, `mj-bizapps-collaboration`, `mj-bizapps-forms`) plus optional `core-mj`.
- **`IT-COMMUNITY-0002`**: Registered integration test (`bundleRegistrationStatus: "registered"`, bundles `community-artifact-viewer` AV1–AV2 and `community-adversarial-boundaries` AB1–AB3 in [`packages/IntegrationTests/index.mjs`](../../packages/IntegrationTests/index.mjs) loaded via repo-root `mj.config.cjs` `testing.checkModules`) for functional artifact viewer and adversarial RLS/boundary verification, backed by the isolated [`packages/IntegrationTests/world/community-artifact-world.mjs`](../../packages/IntegrationTests/world/community-artifact-world.mjs) fixture (kept separate from `ARCH-WORLD` because it intentionally models dangling/revoked artifact references that strict DB foreign keys forbid). Wrapped executable check modules:
  - [`packages/IntegrationTests/checks/forum-artifact-post-viewer.check.mjs`](../../packages/IntegrationTests/checks/forum-artifact-post-viewer.check.mjs)
  - [`packages/IntegrationTests/checks/forum-artifact-adversarial-boundaries.check.mjs`](../../packages/IntegrationTests/checks/forum-artifact-adversarial-boundaries.check.mjs)
  - [`test-harnesses/integration.mjs`](../../test-harnesses/integration.mjs)

## Database Prerequisite, Env Vars & World Lifecycle

- **Build prerequisite**: `scripts/world/arch-world-loader.mjs` imports compiled `dist/` bundles from `@mj-biz-apps/community-entities` and `@mj-biz-apps/community-core-entities-server`. Build both packages first:
  ```bash
  pnpm --filter @mj-biz-apps/community-entities build
  pnpm --filter @mj-biz-apps/community-core-entities-server build
  ```
- **Required connection env vars & seeding command**:
  ```bash
  # SQL Server (requires ARCH_WORLD_MSSQL_URL)
  ARCH_WORLD_MSSQL_URL="Server=...;Database=...;..." node scripts/world/arch-world-loader.mjs --apply-db --dialect sqlserver

  # PostgreSQL (requires ARCH_WORLD_PG_URL or DATABASE_URL)
  ARCH_WORLD_PG_URL="postgres://..." node scripts/world/arch-world-loader.mjs --apply-db --dialect postgres
  ```
  - `--dialect sqlite` writes `.local-storage/arch-world.sqlite` for **offline/local CI harnesses only** and **cannot** back live MJ Explorer `REG-COMMUNITY-*` runs.
- **Required `__mj.UserRole` grant prerequisite (live databases)**: `scripts/world/arch-world-loader.mjs` seeds `__mj.User` rows but does **not** insert `__mj.UserRole` rows. For RLS-scoped verification, grant the real MJ role **`Space Participant`** (`Identities[].RoleNames`) in `__mj.UserRole` to the canonical ARCH-WORLD personas (do **not** assign unfiltered `UI`/`Developer` bypass roles when testing RLS):
  ```sql
  -- SQL Server example (repeat for each canonical ARCH-WORLD UserID; e.g., samuel-okafor)
  DECLARE @spRoleId UNIQUEIDENTIFIER = (SELECT TOP 1 ID FROM __mj.Role WHERE Name = N'Space Participant');
  IF @spRoleId IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM __mj.UserRole WHERE UserID = 'A7C40400-4E12-4B8F-9A10-000000000023' AND RoleID = @spRoleId
  )
    INSERT INTO __mj.UserRole (UserID, RoleID) VALUES ('A7C40400-4E12-4B8F-9A10-000000000023', @spRoleId);
  ```
  - For live `REG-COMMUNITY-*` runs, use the per-test identities declared in [`metadata-optional/regression-test/README.md`](../regression-test/README.md):
    - **`REG-COMMUNITY-0001`** uses **`samuel-okafor`** (`samuel.okafor@agpa-guild.org`, active member of all 3 open spaces with `'Space Participant'`).
    - **`REG-COMMUNITY-0002`** uses **`rachel-goldstein`** (`rachel.goldstein@agpa-guild.org`, `ARCH_MEMBERS[21]`), who owns the seeded interactive quiz `Artifact` and `ArtifactVersion` (`IBC 2027 Mass Timber Readiness Challenge`) and is an active member of all 3 open spaces.
    - The run identity also needs a role with read access to **`MJ_BizApps_Community: Forum Topic Tags`** (e.g., granting **`UI`** alongside **`Space Participant`**) so Hub load queries do not fail with permission or console errors.
    - When reaching Explorer via `docker/regression/scripts/dev-auth-proxy.cjs`, set `MJ_DEV_AUTH_ENABLED=1` and **`DEV_AUTH_EMAIL_SUFFIX=@agpa-guild.org`** (the proxy defaults to `@regression.test`).
- **Emit `world-manifest.community.json` (prerequisite for `REG-COMMUNITY-*`)**:
  - The bare command below emits a **community-only** manifest (1 layer: `mj-bizapps-community`, resolving `Layer.GitSha` via `git rev-parse HEAD` when `GIT_SHA` / `--git-sha` is unset):
    ```bash
    node packages/IntegrationTests/world/export-world-manifest.mjs
    ```
  - For the full 4-way merged DAG manifest, pass `--require-upstreams` and `--git-sha <sha>` together with either CLI flags or `*_WORLD_MANIFEST_PATH` env vars:
    - Env vars: `CORE_MJ_WORLD_MANIFEST_PATH` (optional), `COMMON_WORLD_MANIFEST_PATH`, `TASKS_WORLD_MANIFEST_PATH`, `COLLABORATION_WORLD_MANIFEST_PATH`, `FORMS_WORLD_MANIFEST_PATH`, `WORLD_MANIFEST_OUTPUT`, `GIT_SHA`
    - CLI flags: `--core-manifest <path>`, `--common-manifest <path>`, `--tasks-manifest <path>`, `--collaboration-manifest <path>`, `--forms-manifest <path>`, `--upstream <path>`, `--require-upstreams`, `--git-sha <sha>`, `--generated-at <iso>`, `--out <path>`
    ```bash
    COMMON_WORLD_MANIFEST_PATH=../bizapps-common/world-manifest.common.json \
    TASKS_WORLD_MANIFEST_PATH=../bizapps-tasks/world-manifest.tasks.json \
    COLLABORATION_WORLD_MANIFEST_PATH=../bizapps-collaboration/world-manifest.collaboration.json \
    FORMS_WORLD_MANIFEST_PATH=../bizapps-forms/world-manifest.forms.json \
    node packages/IntegrationTests/world/export-world-manifest.mjs --require-upstreams --git-sha "$(git rev-parse HEAD)"
    ```
    (`--require-upstreams` exits non-zero unless all 4 required layers—`mj-bizapps-common`, `mj-bizapps-tasks`, `mj-bizapps-collaboration`, and `mj-bizapps-forms`—are present in the merged `Layers` array; `GitSha` is strictly validated against `/^[0-9a-fA-F]{40}$/`.)
- **Registered driver bundle status**: Both `IT-COMMUNITY-0001` and `IT-COMMUNITY-0002` declare `Configuration.bundleRegistrationStatus: "registered"`. Their `Configuration.checks` types (`community-world` CW1–CW4, `community-artifact-viewer` AV1–AV2, and `community-adversarial-boundaries` AB1–AB3) are registered on `IntegrationCheckRegistry` via [`packages/IntegrationTests/index.mjs`](../../packages/IntegrationTests/index.mjs) and loaded by `mj test run` / `mj test suite` through repo-root `mj.config.cjs` (`testing.checkModules`).
- **`noTeardown` semantics**: `IT-COMMUNITY-0001` sets `Configuration.noTeardown: true` so the emitted `world-manifest.community.json` and the persisted `ARCH-WORLD` database rows remain available to `REG-COMMUNITY-*` runs.
- **Status values**: `Status` must satisfy `CK_Test_Status` (`Pending | Active | Disabled`).
- **Append-only test IDs**: Never delete, rename, or reuse an `IT-COMMUNITY-*` test ID or `primaryKey.ID`. Retire tests by setting `"Status": "Disabled"` and providing `"Configuration": { "deprecatedReason": "..." }`. Enforced by `pnpm run check:test-ids`.
