---
"@mj-biz-apps/community-core-entities-server": minor
"@mj-biz-apps/community-entities": minor
"@mj-biz-apps/community-server": minor
---

Implement Record Access Slice 6A for BizApps Community: configure `MaintainClosure` (`Containment`) on `Forum.ParentForumID`; project active `ForumMember` rows into `__mj.PrincipalGroupMember` (mapping `CanModerateQueue` to Tier 0); declare `MJ: Entity Access Policies` on Forums, Forum Posts, and Forum Post child entities; rewrite all Community RLS filters from `View` (`fnCommunityForumAccess`) to `Native / Native` (`__mj.RecordAccessGrant` + `__mj.RecordHierarchyClosure` + `__mj.vwUserEffectivePrincipals`); ship dual-DB SQL Server + PostgreSQL migration with atomic backfill-before-flip (`RecordAccessModel = 'RecordGrant'`) and clean retirement (`DROP FUNCTION fnCommunityForumAccess`) strictly after updating RLS filters.
