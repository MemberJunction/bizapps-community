# BizApps Community — Optional Integration Tests (`metadata-optional/integration-test`)

Native MemberJunction `MJ: Tests` metadata for Release Fortress Stage B Level 4 (`bizapps-community`).

Push manually when needed:

```bash
mj sync push --dir=metadata-optional/integration-test
```

## Included Tests

- **`IT-COMMUNITY-0001`**: Verifies the database-backed **`ARCH-WORLD`** (American Guild of Practicing Architects) dataset (`noTeardown: true`) defined in [`scripts/world/arch-world-data.mjs`](../../scripts/world/arch-world-data.mjs) and idempotently loaded into SQL Server, PostgreSQL, or SQLite via [`scripts/world/arch-world-loader.mjs`](../../scripts/world/arch-world-loader.mjs) (`--apply-db`, 27 FK-safe tables including 26 real `MJ: Users` rows, 4 spaces, 13 forums, 22 topic tags, 68 posts, and the interactive quiz `Artifact`/`ArtifactVersion`). Emits PascalCase `world-manifest.community.json` (115 canonical records, 7 personas) via [`packages/IntegrationTests/world/export-world-manifest.mjs`](../../packages/IntegrationTests/world/export-world-manifest.mjs), merging all 4 upstream manifests (`bizapps-common`, `bizapps-tasks`, `bizapps-collaboration`, `bizapps-forms`) plus optional `core-mj`.
- **`IT-COMMUNITY-0002`**: Declarative descriptor for offline functional artifact viewer and adversarial RLS/boundary verification (`bundleRegistrationStatus: "declarative-descriptor-pending-driver-bundle"`), backed by the isolated [`packages/IntegrationTests/world/community-artifact-world.mjs`](../../packages/IntegrationTests/world/community-artifact-world.mjs) fixture (kept separate from `ARCH-WORLD` because it intentionally models dangling/revoked artifact references that strict DB foreign keys forbid). Executable checks currently run via:
  - [`packages/IntegrationTests/checks/forum-artifact-post-viewer.check.mjs`](../../packages/IntegrationTests/checks/forum-artifact-post-viewer.check.mjs)
  - [`packages/IntegrationTests/checks/forum-artifact-adversarial-boundaries.check.mjs`](../../packages/IntegrationTests/checks/forum-artifact-adversarial-boundaries.check.mjs)
  - [`test-harnesses/integration.mjs`](../../test-harnesses/integration.mjs)

## Database Prerequisite & World Lifecycle

- **Seed `ARCH-WORLD` first**:
  ```bash
  node scripts/world/arch-world-loader.mjs --apply-db --dialect sqlserver
  # or --dialect postgres / --dialect sqlite
  ```
- **`noTeardown` semantics**: `IT-COMMUNITY-0001` sets `Configuration.noTeardown: true` so the emitted `world-manifest.community.json` and the persisted `ARCH-WORLD` database rows remain available to `REG-COMMUNITY-*` runs.
- **Status values**: `Status` must satisfy `CK_Test_Status` (`Pending | Active | Disabled`).
- **Append-only test IDs**: Never delete, rename, or reuse an `IT-COMMUNITY-*` test ID or `primaryKey.ID`. Retire tests by setting `"Status": "Disabled"` and providing `"Configuration": { "deprecatedReason": "..." }`. Enforced by `pnpm run check:test-ids`.
