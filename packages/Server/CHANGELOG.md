# @mj-biz-apps/community-server

## 7.1.0

### Minor Changes

- e720c2e: Purge stale `fnCommunityForumAccess` references from metadata descriptions, documentation, readiness checks, and parity verification scripts so they reflect Slice 6A native Row-Level Security (`MJ: Entity Access Policies` and `RecordAccessGrant`). Replace `scripts/verify-fn-community-forum-access.sql` with `scripts/verify-slice6a-record-access.sql`, update `scripts/verify-migration-parity.mjs`, and strengthen the retired-TVF regression guard.

### Patch Changes

- 43a1578: Upgrade BizApps Community AI actions to invoke real MemberJunction `AIEngine` embeddings (with graceful deterministic offline fallback and `embeddingSource` metadata), add the declarative `Community: Epistemic Answer Grading` managed `AIPrompt` executed via `AIPromptRunner`, and expose an HMAC-SHA256 authenticated `ApiRoute()` webhook endpoint for `ProcessInboundDigestReplyAction` with replay/idempotency protection.
- d127ec7: Align BizApps Community with MemberJunction v6.3+ UI standards (`mjButton`, `mjUILayer` L0–L3 boundary guards, reusable widget promotion to `@mj-biz-apps/community-ng-widgets`) and Field-Level Security (FLS) enforcement audit:

  - Migrate all Angular template `<button>` elements across `packages/Angular/src/` and `packages/AngularWidgets/src/` to `MJButtonDirective` (`mjButton`) with semantic variants (`primary`, `secondary`, `outline`, `flat`, `danger`, `icon`), add `CommunityButtonPressedDirective` (`[mjcPressed]`) so toggle/filter/track buttons preserve `aria-pressed` on first render and never desync on click, and override `.mj-btn` layout and hover/active specificity defaults using `--mj-*` design tokens.
  - Add `scripts/check-raw-buttons.mjs` and `scripts/check-ui-layering.mjs` (plus tests) wired into `pnpm run test` to prevent raw `<button>`, router/Explorer/server boundary, and `mjUILayer` regressions.
  - Configure `@mj-biz-apps/community-ng-widgets` with Angular partial-Ivy `ngc` compilation, promote the Explorer-free `QuadraticVotingSliderComponent`, `CommunityAttachmentGalleryComponent`, `CommunityMediaLibraryComponent`, and `CommunityButtonPressedDirective` (plus their pure markdown/gallery/media-library/display helpers) into `@mj-biz-apps/community-ng-widgets` with backward-compatible re-exports from `@mj-biz-apps/community-ng`, and update `pnpm-lock.yaml`.
  - Add narrow explicit `Fields` projections to taxonomy fallback queries in `packages/CoreEntitiesServer/src/entities/server-entity-helpers.ts`, harden `ToggleCommunityPostReaction` (`AssertValidUUID` on `contextUser.ID`, `ResultType: 'simple'`, and checking `existingReactions.Success`, `reaction.Delete()`, and `reaction.Save()` boolean results so denied writes return `Success: false` with `LatestResult?.CompleteMessage`), document the full caller-facing FLS audit in `docs/FLS_AUDIT.md`, and add restricted-user FLS tests + strict AST contextUser checks covering `CommunityGraduationResolver`, `CommunityAttachmentServerService`, `CommunityPublicEdgeService`, and `ProviderBase.ApplyFieldSecurityProjection`.

- 4801791: Decompose the four largest monolith modules (`community-hub-resource.component.ts`, `community-hub-commons.ts`, `community-attachment-picker.ts`, and `packages/Server/src/attachments.ts`) into cohesive, strictly typed, single-responsibility modules under 600 LOC each while preserving all public exports, selectors, and runtime behavior.
- Updated dependencies [95758e1]
- Updated dependencies [43a1578]
- Updated dependencies [d127ec7]
- Updated dependencies [eb07c6f]
- Updated dependencies [d1a37ae]
  - @mj-biz-apps/community-entities@7.1.0
  - @mj-biz-apps/community-core@7.1.0
  - @mj-biz-apps/community-actions@7.1.0
  - @mj-biz-apps/community-core-entities-server@7.1.0
  - @mj-biz-apps/community-engine-base@7.1.0

## 7.0.0

### Major Changes

- 8930acf: Release v7.0.0, the first release, for MemberJunction 6.3 (line `6.3`, MJ `>=6.3.0-edge.4 <6.4.0`). Requires the v7 BizApps: `mj-bizapps-common`, `mj-bizapps-tasks`, `mj-bizapps-forms` and `mj-bizapps-collaboration` at `>=7.0.0 <8.0.0`. Ships the app's `metadata/` as a `v7.0.x` Metadata_Sync migration, so a fresh install gets its application, actions, RLS filters and permissions.

### Minor Changes

- 66ed7a2: Implement Record Access Slice 6A for BizApps Community: configure `MaintainClosure` (`Containment`) on `Forum.ParentForumID`; project active `ForumMember` rows into `__mj.PrincipalGroupMember` (mapping `CanModerateQueue` to Tier 0); declare `MJ: Entity Access Policies` on Forums, Forum Posts, and Forum Post child entities; rewrite all Community RLS filters from `View` (`fnCommunityForumAccess`) to `Native / Native` (`__mj.RecordAccessGrant` + `__mj.RecordHierarchyClosure` + `__mj.vwUserEffectivePrincipals`); ship dual-DB SQL Server + PostgreSQL migration with atomic backfill-before-flip (`RecordAccessModel = 'RecordGrant'`) and clean retirement (`DROP FUNCTION fnCommunityForumAccess`) strictly after updating RLS filters.

### Patch Changes

- f7320db: Upgrade `CommunityEngineBase` for multi-provider/impersonation safety, permission-gated metadata loading, RLS-safe `CacheLocal` configuration, and bounded per-space container caching; collapse parallel and sequential `RunView` bursts into single batched `rv.RunViews([...])` calls across Angular, CoreEntitiesServer, Actions, and Server; and document the canonical 5-rule BizApps performance standard in `CLAUDE.md` and `AGENTS.md`.
- Updated dependencies [a0c5e08]
- Updated dependencies [01f1a0d]
- Updated dependencies [f7320db]
- Updated dependencies [66953e8]
- Updated dependencies [5f37498]
- Updated dependencies [66ed7a2]
- Updated dependencies [8930acf]
  - @mj-biz-apps/community-actions@7.0.0
  - @mj-biz-apps/community-engine-base@7.0.0
  - @mj-biz-apps/community-core-entities-server@7.0.0
  - @mj-biz-apps/community-entities@7.0.0
  - @mj-biz-apps/community-core@7.0.0
