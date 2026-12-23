# BizApps Community — Optional UI Regression Tests (`metadata-optional/regression-test`)

Native MemberJunction `MJ: Tests` (`Computer Use`) metadata for Release Fortress Stage B Level 4 UI regression verification.

Push manually when needed:

```bash
mj sync push --dir=metadata-optional/regression-test
```

## Database Prerequisite & World Manifest Placeholders

Before running UI regression tests against MJ Explorer, seed the canonical `ARCH-WORLD` (AGPA) database rows via:

```bash
node scripts/world/arch-world-loader.mjs --apply-db --dialect sqlserver
# or --dialect postgres
```

All regression test definitions consume the persisted PascalCase `world-manifest.community.json` emitted by `IT-COMMUNITY-0001` (`noTeardown: true`) using MemberJunction's `ResolveWorldVariables` grammar:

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
