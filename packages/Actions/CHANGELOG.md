# @mj-biz-apps/community-actions

## 7.1.0

### Minor Changes

- eb07c6f: Promote the Community Chief of Staff skill into a full declarative **Community Moderator & Digest AI Agent** with least-privilege action bindings, a new `Community.ModerationEscalation` action, moderation triage and weekly digest prompts, and hardened Collaboration Space integration (permission-gated tab/card visibility, validated `SpaceID`/`ForumID` context propagation, empty/unauthorized states, and stale-metric resets on context switches).
- d1a37ae: Implement Wave 4B Unified Inbox Notifications for BizApps Community:
  - Ship 4 `MJ: User Notification Types` metadata records (`Community: Moderation Escalation`, `Community: Post Reply & Answer`, `Community: Mention`, `Community: Personalized Digest`) and register `notification-types` in `metadata/.mj-sync.json` `directoryOrder`.
  - Bridge `SendPersonalizedCommunityDigestAction` through `NotificationEngine` for Unified Inbox delivery while preserving HMAC-SHA256 `Reply-To` headers for `ProcessInboundDigestReplyAction` and honoring user preferences.
  - Add `ForumPostFlagServerEntity`, `CommunityNotificationService`, and reply/answer/mention/moderation triggers with mention deduplication and `ActionCompletedAt` auto-completion stamping.
  - Ship L0 `CommunityModerationCardDriver` and Angular `CommunityModerationCardComponent` with inline **Dismiss Flag**, **Hide Post**, and **Escalate** actions.

### Patch Changes

- 43a1578: Upgrade BizApps Community AI actions to invoke real MemberJunction `AIEngine` embeddings (with graceful deterministic offline fallback and `embeddingSource` metadata), add the declarative `Community: Epistemic Answer Grading` managed `AIPrompt` executed via `AIPromptRunner`, and expose an HMAC-SHA256 authenticated `ApiRoute()` webhook endpoint for `ProcessInboundDigestReplyAction` with replay/idempotency protection.
- Updated dependencies [95758e1]
- Updated dependencies [43a1578]
- Updated dependencies [eb07c6f]
- Updated dependencies [d1a37ae]
  - @mj-biz-apps/community-entities@7.1.0
  - @mj-biz-apps/community-core@7.1.0
  - @mj-biz-apps/community-engine-base@7.1.0

## 7.0.0

### Major Changes

- 8930acf: Release v7.0.0, the first release, for MemberJunction 6.3 (line `6.3`, MJ `>=6.3.0-edge.4 <6.4.0`). Requires the v7 BizApps: `mj-bizapps-common`, `mj-bizapps-tasks`, `mj-bizapps-forms` and `mj-bizapps-collaboration` at `>=7.0.0 <8.0.0`. Ships the app's `metadata/` as a `v7.0.x` Metadata_Sync migration, so a fresh install gets its application, actions, RLS filters and permissions.

### Minor Changes

- a0c5e08: Add the Community Chief of Staff skill under `metadata/chief-of-staff-skills/` granted to the `Chief of Staff` agent template, with metadata integrity and two-user RLS isolation tests.
- 01f1a0d: Fix a critical correlated-subquery column shadowing bug in the `Community: Visible Forum Posts` Row-Level Security filter (`fa.ForumID = [ForumID]` resolved `[ForumID]` to `fa.ForumID` instead of the outer `ForumPost` view, allowing any member of one space to read posts from other private/Team spaces), bind `Get Records` and `Get Record` core actions to the Community Chief of Staff skill, and add the More Cheese (ICF) public showcase guide, seeder, live integration/RLS harness, and automated screenshot-refresh skill.

### Patch Changes

- f7320db: Upgrade `CommunityEngineBase` for multi-provider/impersonation safety, permission-gated metadata loading, RLS-safe `CacheLocal` configuration, and bounded per-space container caching; collapse parallel and sequential `RunView` bursts into single batched `rv.RunViews([...])` calls across Angular, CoreEntitiesServer, Actions, and Server; and document the canonical 5-rule BizApps performance standard in `CLAUDE.md` and `AGENTS.md`.
- Updated dependencies [f7320db]
- Updated dependencies [66953e8]
- Updated dependencies [5f37498]
- Updated dependencies [66ed7a2]
- Updated dependencies [8930acf]
  - @mj-biz-apps/community-engine-base@7.0.0
  - @mj-biz-apps/community-entities@7.0.0
  - @mj-biz-apps/community-core@7.0.0
