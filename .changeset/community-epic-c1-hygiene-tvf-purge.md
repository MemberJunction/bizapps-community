---
"@mj-biz-apps/community-server": minor
---

Purge stale `fnCommunityForumAccess` references from metadata descriptions, documentation, readiness checks, and parity verification scripts so they reflect Slice 6A native Row-Level Security (`MJ: Entity Access Policies` and `RecordAccessGrant`). Replace `scripts/verify-fn-community-forum-access.sql` with `scripts/verify-slice6a-record-access.sql`, update `scripts/verify-migration-parity.mjs`, and strengthen the retired-TVF regression guard.
