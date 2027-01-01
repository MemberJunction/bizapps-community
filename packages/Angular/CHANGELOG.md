# @mj-biz-apps/community-ng

## 7.1.0

### Minor Changes

- eb07c6f: Promote the Community Chief of Staff skill into a full declarative **Community Moderator & Digest AI Agent** with least-privilege action bindings, a new `Community.ModerationEscalation` action, moderation triage and weekly digest prompts, and hardened Collaboration Space integration (permission-gated tab/card visibility, validated `SpaceID`/`ForumID` context propagation, empty/unauthorized states, and stale-metric resets on context switches).
- 1139f4d: Expose 8 compiled BizApps Community widgets for Home and dashboards (`AskFirstDeflectionWidget`, `KnowledgeStreamWidget`, `QaCanonWidget`, `IdeationWalletWidget`, `LivingDocsWidget`, `CommunityDigestWidget`, `CommunityPulseWidget`, and `ModerationQueueWidget`), add their `MJ: Components` metadata to `metadata/applications/.applications.json`, and export the `LoadCommunityDashboardWidgetParts()` retention helper from `@mj-biz-apps/community-ng` (invoked by `LoadBizAppsCommunityClient()`).
- d1a37ae: Implement Wave 4B Unified Inbox Notifications for BizApps Community:
  - Ship 4 `MJ: User Notification Types` metadata records (`Community: Moderation Escalation`, `Community: Post Reply & Answer`, `Community: Mention`, `Community: Personalized Digest`) and register `notification-types` in `metadata/.mj-sync.json` `directoryOrder`.
  - Bridge `SendPersonalizedCommunityDigestAction` through `NotificationEngine` for Unified Inbox delivery while preserving HMAC-SHA256 `Reply-To` headers for `ProcessInboundDigestReplyAction` and honoring user preferences.
  - Add `ForumPostFlagServerEntity`, `CommunityNotificationService`, and reply/answer/mention/moderation triggers with mention deduplication and `ActionCompletedAt` auto-completion stamping.
  - Ship L0 `CommunityModerationCardDriver` and Angular `CommunityModerationCardComponent` with inline **Dismiss Flag**, **Hide Post**, and **Escalate** actions.

### Patch Changes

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
  - @mj-biz-apps/community-ng-widgets@7.1.0
  - @mj-biz-apps/community-engine-base@7.1.0

## 7.0.0

### Major Changes

- 8930acf: Release v7.0.0, the first release, for MemberJunction 6.3 (line `6.3`, MJ `>=6.3.0-edge.4 <6.4.0`). Requires the v7 BizApps: `mj-bizapps-common`, `mj-bizapps-tasks`, `mj-bizapps-forms` and `mj-bizapps-collaboration` at `>=7.0.0 <8.0.0`. Ships the app's `metadata/` as a `v7.0.x` Metadata_Sync migration, so a fresh install gets its application, actions, RLS filters and permissions.

### Minor Changes

- 9fde324: Set `Community` application to `DefaultForNewUser: false` and `DefaultSequence: 450`, and declaratively disable the generated `__mj_BizAppsCommunity` schema application via `metadata/applications/.schema-app-disabled.json`.
- 5e4a211: Add `@memberjunction/ng-artifacts` (`^6.3.0-edge.1` peer dependency) and ship the theme-native `CommunityArtifactViewerComponent` (`<mjc-community-artifact-viewer>`) wrapping `<mj-artifact-viewer-panel>` for in-place and slide-over viewing of `ForumArtifactPost` (`ArtifactID` / `PinnedArtifactVersionID`) and `ForumInteractivePost` (`ComponentArtifactID` / `PinnedArtifactVersionID`) with batched `RunView` metadata loading, `Escape`-to-close focus management, `UserInfoEngine.Instance` preference persistence, and graceful missing-artifact fallback; document the `MJ Docs (MJ: Artifacts) vs. MJ: Comments vs. Quick Notes` rubric across `CLAUDE.md`, `AGENTS.md`, package READMEs, and `.mj/specs/ng-artifacts-forum-viewer/spec.md`.

### Patch Changes

- f7320db: Upgrade `CommunityEngineBase` for multi-provider/impersonation safety, permission-gated metadata loading, RLS-safe `CacheLocal` configuration, and bounded per-space container caching; collapse parallel and sequential `RunView` bursts into single batched `rv.RunViews([...])` calls across Angular, CoreEntitiesServer, Actions, and Server; and document the canonical 5-rule BizApps performance standard in `CLAUDE.md` and `AGENTS.md`.
- bab013a: Load the artifact picker on demand, show discussion placeholders during loading, and allow ordinary Q&A comments. Reuse compatible space filings and offer links to documents without changing access.
- 523118e: Improve responsive mobile layouts at 390px viewports across Community Angular components (`CommunityOverviewHighlightsCardComponent`, `CommunityHubResource`, `KnowledgeStreamComponent`, `QaCanonWorkbenchComponent`, `LivingCoAuthoringComponent`, `CommunityMediaLibraryComponent`, `CommunityAttachmentGalleryComponent`, `CommunityAttachmentPickerComponent`, `CommunityArtifactViewerComponent`, and `QuadraticVotingSliderComponent`), resolving inline code and select overflow, stacking dense multi-column metric and card grids, wrapping narrow headers and deflection rows, and unstickying mobile rails while preserving desktop layouts.
- 5c8c5fc: Adopt `@memberjunction/ui-primitives-core/angular` (`MJSurfaceComponent`, `MJCardComponent` with slot directives, `MJStatTileComponent`, `MJBadgeComponent`, `MJRowComponent`, `MJMetricComponent`, and `MJIconComponent`) across `KnowledgeStreamComponent`, `QaCanonWorkbenchComponent`, and `LivingCoAuthoringComponent` with frameless page/KPI wrappers, align `@memberjunction/ui-primitives-core` and `@memberjunction/ng-dashboard-viewer` at `^6.3.0-edge.1`, standardize FA6 Free Solid icons and `--mj-*` tokens, and add Vitest jsdom component specs.
- Updated dependencies [f7320db]
- Updated dependencies [66953e8]
- Updated dependencies [5f37498]
- Updated dependencies [66ed7a2]
- Updated dependencies [8930acf]
  - @mj-biz-apps/community-engine-base@7.0.0
  - @mj-biz-apps/community-entities@7.0.0
  - @mj-biz-apps/community-core@7.0.0
  - @mj-biz-apps/community-ng-widgets@7.0.0
