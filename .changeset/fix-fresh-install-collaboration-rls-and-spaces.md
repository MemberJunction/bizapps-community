---
"@mj-biz-apps/community-entities": minor
---

Remove the retired `fnCommunityForumAccess` TVF from the unreleased `V202611060001` baseline (SQL Server & PostgreSQL) so fresh installs no longer fail referencing `fnCollaborationAccess` / `fnCollaborationSpaceStatuses` dropped by `bizapps-collaboration` `V202612080930`, and set `ParentID = MJ_BizApps_Collaboration: Spaces` plus matching `UI` role `ReadRLSFilterID` (`Collaboration: Visible Spaces`) on `MJ_BizApps_Community: Community Spaces` in both baseline migrations and declarative metadata (ordered before `space-types`).
