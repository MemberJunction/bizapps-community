---
"@mj-biz-apps/community-actions": minor
---

Fix a critical correlated-subquery column shadowing bug in the `Community: Visible Forum Posts` Row-Level Security filter (`fa.ForumID = [ForumID]` resolved `[ForumID]` to `fa.ForumID` instead of the outer `ForumPost` view, allowing any member of one space to read posts from other private/Team spaces), bind `Get Records` and `Get Record` core actions to the Community Chief of Staff skill, and add the More Cheese (ICF) public showcase guide, seeder, live integration/RLS harness, and automated screenshot-refresh skill.
