---
"@mj-biz-apps/community-core-entities-server": patch
"@mj-biz-apps/community-server": patch
"@mj-biz-apps/community-ng-widgets": patch
"@mj-biz-apps/community-ng": patch
---

Align BizApps Community with MemberJunction v6.3+ UI standards (`mjButton`, `mjUILayer` L0–L3 boundary guards, reusable widget promotion to `@mj-biz-apps/community-ng-widgets`) and Field-Level Security (FLS) enforcement audit:

- Migrate all 139 Angular template `<button>` elements across `packages/Angular/src/` to `MJButtonDirective` (`mjButton`) with semantic variants (`primary`, `secondary`, `outline`, `flat`, `danger`, `icon`), add `CommunityButtonPressedDirective` (`[mjcPressed]`) so all 15 toggle/filter/track buttons preserve `aria-pressed` on first render and never desync on click, and override `.mj-btn` layout/specificity defaults on custom card, row, tile, pill, and icon button classes using `--mj-*` design tokens.
- Add `scripts/check-raw-buttons.mjs` and `scripts/check-ui-layering.mjs` (plus tests) wired into `pnpm run test` to prevent raw `<button>`, router/Explorer/server boundary, and `mjUILayer` regressions.
- Configure `@mj-biz-apps/community-ng-widgets` with Angular partial-Ivy `ngc` compilation, promote the Explorer-free `QuadraticVotingSliderComponent` (`<mjc-quadratic-voting-slider>`) plus pure display/badge/metric helpers into `@mj-biz-apps/community-ng-widgets` with backward-compatible re-exports from `@mj-biz-apps/community-ng`, and keep `@memberjunction/ng-ui-components` / `@angular/platform-browser`-dependent surfaces in `@mj-biz-apps/community-ng`.
- Add narrow explicit `Fields` projections to taxonomy fallback queries in `packages/CoreEntitiesServer/src/entities/server-entity-helpers.ts`, harden `ToggleCommunityPostReaction` (`AssertValidUUID` on `contextUser.ID`, `ResultType: 'simple'`), document the full caller-facing FLS audit in `docs/FLS_AUDIT.md` (relying on MJ Core's native `ProviderBase.ApplyFieldSecurityProjection` / `EntityInfo.GetDeniedReadFields` via `FieldLevelSecurityApplies` rather than a redundant helper), and add restricted-user FLS tests exercising real `CommunityGraduationResolver`, `CommunityAttachmentServerService`, `CommunityPublicEdgeService`, and `ProviderBase.ApplyFieldSecurityProjection` paths.
