---
"@mj-biz-apps/community-core-entities-server": patch
"@mj-biz-apps/community-server": patch
"@mj-biz-apps/community-ng-widgets": patch
"@mj-biz-apps/community-ng": patch
---

Align BizApps Community with MemberJunction v6.3+ UI standards (`mjButton`, `mjUILayer` L0–L3 boundary guards, reusable widget promotion to `@mj-biz-apps/community-ng-widgets`) and Field-Level Security (FLS) enforcement audit:

- Migrate all Angular template `<button>` elements across `packages/Angular/src/` and `packages/AngularWidgets/src/` to `MJButtonDirective` (`mjButton`) with semantic variants (`primary`, `secondary`, `outline`, `flat`, `danger`, `icon`), add `CommunityButtonPressedDirective` (`[mjcPressed]`) so toggle/filter/track buttons preserve `aria-pressed` on first render and never desync on click, and override `.mj-btn` layout and hover/active specificity defaults using `--mj-*` design tokens.
- Add `scripts/check-raw-buttons.mjs` and `scripts/check-ui-layering.mjs` (plus tests) wired into `pnpm run test` to prevent raw `<button>`, router/Explorer/server boundary, and `mjUILayer` regressions.
- Configure `@mj-biz-apps/community-ng-widgets` with Angular partial-Ivy `ngc` compilation, promote the Explorer-free `QuadraticVotingSliderComponent`, `CommunityAttachmentGalleryComponent`, `CommunityMediaLibraryComponent`, and `CommunityButtonPressedDirective` (plus their pure markdown/gallery/media-library/display helpers) into `@mj-biz-apps/community-ng-widgets` with backward-compatible re-exports from `@mj-biz-apps/community-ng`, and update `pnpm-lock.yaml`.
- Add narrow explicit `Fields` projections to taxonomy fallback queries in `packages/CoreEntitiesServer/src/entities/server-entity-helpers.ts`, harden `ToggleCommunityPostReaction` (`AssertValidUUID` on `contextUser.ID`, `ResultType: 'simple'`, and checking `existingReactions.Success`, `reaction.Delete()`, and `reaction.Save()` boolean results so denied writes return `Success: false` with `LatestResult?.CompleteMessage`), document the full caller-facing FLS audit in `docs/FLS_AUDIT.md`, and add restricted-user FLS tests + strict AST contextUser checks covering `CommunityGraduationResolver`, `CommunityAttachmentServerService`, `CommunityPublicEdgeService`, and `ProviderBase.ApplyFieldSecurityProjection`.
