# @mj-biz-apps/community-entities

## 7.1.0

### Minor Changes

- 95758e1: Add 5 Layer 2 built-in Data Explorer views (`metadata/user-views/.builtin-views.json`) with paired `UI`-role permissions (`metadata/resource-permissions/.builtin-views-permissions.json`) covering Forums Directory & Channel Hierarchy (Hierarchy + Cards + Master-Detail Grid), Forum Posts Discussions & Engagement Console (Master-Detail Grid + Kanban), Forum Posts Engagement by Forum & Type (Pivot Data Bars), Forum Idea Posts Quadratic Ideation Votes & Roadmap (Combo Chart + Allocations Master-Detail), and Forum Posts Community Activity Timeline, along with the domain documentation guide (`docs/BUILT_IN_VIEWS.md`).

### Patch Changes

- Updated dependencies [43a1578]
- Updated dependencies [eb07c6f]
- Updated dependencies [d1a37ae]
  - @mj-biz-apps/community-core@7.1.0

## 7.0.0

### Major Changes

- 8930acf: Release v7.0.0, the first release, for MemberJunction 6.3 (line `6.3`, MJ `>=6.3.0-edge.4 <6.4.0`). Requires the v7 BizApps: `mj-bizapps-common`, `mj-bizapps-tasks`, `mj-bizapps-forms` and `mj-bizapps-collaboration` at `>=7.0.0 <8.0.0`. Ships the app's `metadata/` as a `v7.0.x` Metadata_Sync migration, so a fresh install gets its application, actions, RLS filters and permissions.

### Minor Changes

- 66953e8: Remove the retired `fnCommunityForumAccess` TVF from the unreleased `V202611060001` baseline (SQL Server & PostgreSQL) so fresh installs no longer fail referencing `fnCollaborationAccess` / `fnCollaborationSpaceStatuses` dropped by `bizapps-collaboration` `V202612080930`, and set `ParentID = MJ_BizApps_Collaboration: Spaces` plus matching `UI` role `ReadRLSFilterID` (`Collaboration: Visible Spaces`) on `MJ_BizApps_Community: Community Spaces` in both baseline migrations and declarative metadata (ordered before `space-types`).
- 66ed7a2: Implement Record Access Slice 6A for BizApps Community: configure `MaintainClosure` (`Containment`) on `Forum.ParentForumID`; project active `ForumMember` rows into `__mj.PrincipalGroupMember` (mapping `CanModerateQueue` to Tier 0); declare `MJ: Entity Access Policies` on Forums, Forum Posts, and Forum Post child entities; rewrite all Community RLS filters from `View` (`fnCommunityForumAccess`) to `Native / Native` (`__mj.RecordAccessGrant` + `__mj.RecordHierarchyClosure` + `__mj.vwUserEffectivePrincipals`); ship dual-DB SQL Server + PostgreSQL migration with atomic backfill-before-flip (`RecordAccessModel = 'RecordGrant'`) and clean retirement (`DROP FUNCTION fnCommunityForumAccess`) strictly after updating RLS filters.

### Patch Changes

- 5f37498: Move `@mj-biz-apps/community-actions` from `packages.shared` to `packages.server` in `mj-app.json`. It depends on server-only modules (`@memberjunction/actions`, `@memberjunction/aiengine`, `@memberjunction/communication-engine`, `pdfkit`), so placing it in `packages.server` matches the rest of the BizApps family and keeps it out of MJExplorer's browser dependency tree.
- Updated dependencies [8930acf]
  - @mj-biz-apps/community-core@7.0.0
