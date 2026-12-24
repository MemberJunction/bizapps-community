---
"@mj-biz-apps/community-core-entities-server": patch
"@mj-biz-apps/community-server": patch
"@mj-biz-apps/community-ng-widgets": patch
"@mj-biz-apps/community-ng": patch
---

Align BizApps Community with MemberJunction v6.3+ UI standards (`mjButton`, `mjUILayer` L0–L3 boundary guards, reusable pure display helpers promoted to `@mj-biz-apps/community-ng-widgets`) and Field-Level Security (FLS) projection hardening:

- Migrate all 139 Angular template `<button>` elements across `packages/Angular/src/` to `MJButtonDirective` (`mjButton`) with semantic variants (`primary`, `secondary`, `outline`, `flat`, `danger`, `icon`), preserving existing accessibility attributes, handlers, and `--mj-*` design tokens.
- Add `scripts/check-raw-buttons.mjs` and `scripts/check-ui-layering.mjs` (plus tests) wired into `pnpm run test` to prevent raw `<button>`, router/Explorer/server boundary, and `mjUILayer` regressions.
- Promote pure, Explorer-free display, badge tone, Q&A stats, ideation wallet, living doc meta, and SLA capacity helpers to `@mj-biz-apps/community-ng-widgets` (`community-display-widgets.ts`) with backward-compatible re-exports from `packages/Angular/src/lib/community-hub-workbench.ts`.
- Add narrow explicit `Fields` projections to taxonomy fallback queries in `packages/CoreEntitiesServer/src/entities/server-entity-helpers.ts`, harden `ToggleCommunityPostReaction` (`AssertValidUUID` on `contextUser.ID`, `ResultType: 'simple'`), add fail-closed FLS projection helpers (`packages/Server/src/fls-projection.ts`), and add restricted-user FLS unit tests (`packages/Server/src/fls-security.test.ts`).
