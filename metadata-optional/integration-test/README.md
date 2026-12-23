# BizApps Community — Optional Integration Tests (`metadata-optional/integration-test`)

Native MemberJunction `MJ: Tests` metadata for Release Fortress Stage B Level 4 (`bizapps-community`).

Push manually when needed:

```bash
mj sync push --dir=metadata-optional/integration-test
```

## Included Tests

- **`IT-COMMUNITY-0001`**: Declares the canonical `community-world` verification (`noTeardown: true`) backed by [`packages/IntegrationTests/world/community-artifact-world.mjs`](../../packages/IntegrationTests/world/community-artifact-world.mjs) (65 records across 11 entity groups) and emits PascalCase `world-manifest.community.json` via [`packages/IntegrationTests/world/export-world-manifest.mjs`](../../packages/IntegrationTests/world/export-world-manifest.mjs), merging all 4 upstream manifests (`bizapps-common`, `bizapps-tasks`, `bizapps-collaboration`, `bizapps-forms`) plus optional `core-mj`.
- **`IT-COMMUNITY-0002`**: Declarative descriptor for functional artifact viewer and adversarial RLS/boundary verification (`bundleRegistrationStatus: "declarative-descriptor-pending-driver-bundle"`). Executable checks currently run via:
  - [`packages/IntegrationTests/checks/forum-artifact-post-viewer.check.mjs`](../../packages/IntegrationTests/checks/forum-artifact-post-viewer.check.mjs)
  - [`packages/IntegrationTests/checks/forum-artifact-adversarial-boundaries.check.mjs`](../../packages/IntegrationTests/checks/forum-artifact-adversarial-boundaries.check.mjs)
  - [`test-harnesses/integration.mjs`](../../test-harnesses/integration.mjs)

## World Lifecycle, `CK_Test_Status` & Append-Only IDs

- **`noTeardown` semantics**: `IT-COMMUNITY-0001` sets `Configuration.noTeardown: true` so the emitted `world-manifest.community.json` and seeded records remain available to `IT-COMMUNITY-0002` and `REG-COMMUNITY-*` runs.
- **Status values**: `Status` must satisfy `CK_Test_Status` (`Pending | Active | Disabled`).
- **Append-only test IDs**: Never delete, rename, or reuse an `IT-COMMUNITY-*` test ID or `primaryKey.ID`. Retire tests by setting `"Status": "Disabled"` and providing `"Configuration": { "deprecatedReason": "..." }`. Enforced by `pnpm run check:test-ids`.
