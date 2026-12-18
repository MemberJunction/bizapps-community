# @mj-biz-apps/community-server

## 7.1.0

### Patch Changes

- @mj-biz-apps/community-actions@7.1.0
- @mj-biz-apps/community-core@7.1.0
- @mj-biz-apps/community-core-entities-server@7.1.0
- @mj-biz-apps/community-engine-base@7.1.0
- @mj-biz-apps/community-entities@7.1.0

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
