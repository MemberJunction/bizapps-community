---
"@mj-biz-apps/community-core": minor
"@mj-biz-apps/community-core-entities-server": minor
"@mj-biz-apps/community-actions": minor
"@mj-biz-apps/community-ng": minor
---

Implement Wave 4B Unified Inbox Notifications for BizApps Community:
- Ship 4 `MJ: User Notification Types` metadata records (`Community: Moderation Escalation`, `Community: Post Reply & Answer`, `Community: Mention`, `Community: Personalized Digest`) and register `notification-types` in `metadata/.mj-sync.json` `directoryOrder`.
- Bridge `SendPersonalizedCommunityDigestAction` through `NotificationEngine` for Unified Inbox delivery while preserving HMAC-SHA256 `Reply-To` headers for `ProcessInboundDigestReplyAction` and honoring user preferences.
- Add `ForumPostFlagServerEntity`, `CommunityNotificationService`, and reply/answer/mention/moderation triggers with mention deduplication and `ActionCompletedAt` auto-completion stamping.
- Ship L0 `CommunityModerationCardDriver` and Angular `CommunityModerationCardComponent` with inline **Dismiss Flag**, **Hide Post**, and **Escalate** actions.
