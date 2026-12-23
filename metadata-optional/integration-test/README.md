# BizApps Community — Optional Integration Tests (`metadata-optional/integration-test`)

Native MemberJunction `MJ: Tests` metadata for Release Fortress Stage B Level 4 (`bizapps-community`).

Push manually when needed:

```bash
mj sync push --dir=metadata-optional/integration-test
```

## Included Tests

- **`IT-COMMUNITY-0001`**: Declarative descriptor (`bundleRegistrationStatus: "declarative-descriptor-pending-driver-bundle"`) for verifying the database-backed **`ARCH-WORLD`** (American Guild of Practicing Architects) dataset (`noTeardown: true`) defined in [`scripts/world/arch-world-data.mjs`](../../scripts/world/arch-world-data.mjs) and idempotently loaded into SQL Server, PostgreSQL, or offline SQLite via [`scripts/world/arch-world-loader.mjs`](../../scripts/world/arch-world-loader.mjs) (`--apply-db`, 27 FK-safe tables including 26 real `MJ: Users` rows, 4 spaces, 13 forums, 22 topic tags, 68 posts, and the interactive quiz `Artifact`/`ArtifactVersion`). Emits PascalCase `world-manifest.community.json` (`Configuration.checks[0].config.worldManifestPath`, 115 canonical records, 7 personas) via [`packages/IntegrationTests/world/export-world-manifest.mjs`](../../packages/IntegrationTests/world/export-world-manifest.mjs), merging all 4 upstream manifests (`bizapps-common`, `bizapps-tasks`, `bizapps-collaboration`, `bizapps-forms`) plus optional `core-mj`.
- **`IT-COMMUNITY-0002`**: Declarative descriptor for offline functional artifact viewer and adversarial RLS/boundary verification (`bundleRegistrationStatus: "declarative-descriptor-pending-driver-bundle"`), backed by the isolated [`packages/IntegrationTests/world/community-artifact-world.mjs`](../../packages/IntegrationTests/world/community-artifact-world.mjs) fixture (kept separate from `ARCH-WORLD` because it intentionally models dangling/revoked artifact references that strict DB foreign keys forbid). Executable checks currently run via:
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
- **Emit `world-manifest.community.json` (prerequisite for `REG-COMMUNITY-*`)**:
  ```bash
  node packages/IntegrationTests/world/export-world-manifest.mjs
  ```
- **Declarative descriptor status**: Both `IT-COMMUNITY-0001` and `IT-COMMUNITY-0002` declare `Configuration.bundleRegistrationStatus: "declarative-descriptor-pending-driver-bundle"` because their `Configuration.checks` types (`community-world`, `community-artifact-viewer`, `community-adversarial-boundaries`) are pending registered `IntegrationTestDriver` bundles and are executed via the scripts listed above.
- **`noTeardown` semantics**: `IT-COMMUNITY-0001` sets `Configuration.noTeardown: true` so the emitted `world-manifest.community.json` and the persisted `ARCH-WORLD` database rows remain available to `REG-COMMUNITY-*` runs.
- **Status values**: `Status` must satisfy `CK_Test_Status` (`Pending | Active | Disabled`).
- **Append-only test IDs**: Never delete, rename, or reuse an `IT-COMMUNITY-*` test ID or `primaryKey.ID`. Retire tests by setting `"Status": "Disabled"` and providing `"Configuration": { "deprecatedReason": "..." }`. Enforced by `pnpm run check:test-ids`.
