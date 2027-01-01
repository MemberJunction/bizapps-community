# BizApps Community — Unified Inbox Notifications

BizApps Community integrates with MemberJunction's **Unified Inbox** via `NotificationEngine.Instance.SendNotification(...)` (`@memberjunction/notifications`). Production code **never** writes directly to `MJ: User Notifications` via `GetEntityObject` or `NewEntity`; every notification flows through `NotificationEngine` so user channel preferences, scoped notification policies, brand-kit email wrapping, and Edge 10 Unified Inbox metadata (`DefaultPriority`, `DefaultNeedsAction`, `CardDriverClass`, `ActionCompletedAt`) work consistently.

---

## Notification Types (`MJ: User Notification Types`)

Metadata source: [`metadata/notification-types/.community-notification-types.json`](../metadata/notification-types/.community-notification-types.json) (sync config: [`metadata/notification-types/.mj-sync.json`](../metadata/notification-types/.mj-sync.json), ordered in [`metadata/.mj-sync.json`](../metadata/.mj-sync.json)).

| Type Name | Primary Key (`ID`) | Trigger Event | Recipients | Default Priority (`Priority`) | Needs Action | Default Channels (InApp / Email / SMS) | Icon & Color | Card Driver |
|---|---|---|---|---|---|---|---|---|
| `Community: Moderation Escalation` | `6A9F4D21-3C8B-4E15-9A72-1F4E8C2B5D01` | New `Open` `ForumPostFlag` saved or `Community.ModerationEscalation` escalates a post/flag | Active forum moderators (`CanModerateQueue` / `CanConfigureForum`); forum admins on moderator-card escalation | `High` (`5`) | `true` | `true` / `true` / `false` | `fa-flag` `#C62828` | `CommunityModerationCard` |
| `Community: Post Reply & Answer` | `7B2E5C32-4D9A-4F26-AB83-2E5F9D3C6E02` | Published reply saved in `ForumPostServerEntity` or new `ForumAnswerPost` saved | Parent post author, root post author, question author, and `Every Post` `ForumSubscriptions` followers (excluding actor & muted/mentioned users) | `Normal` (`10`) | `false` | `true` / `false` / `false` | `fa-comment-dots` `#264FAF` | Standard |
| `Community: Mention` | `8C3F6D43-5EAB-4037-8C94-3F6A0E4D7F03` | `@mention` in a published `ForumPost` or reply body | Active `MJ: Users` matching `@handle` (excluding actor; scoped to active forum members on `PrivateForum`) | `Normal` (`10`) | `true` | `true` / `false` / `false` | `fa-at` `#264FAF` | Standard |
| `Community: Personalized Digest` | `9D4A7E54-6FBC-4148-9DA5-4A7B1F5E8A04` | `Community.SendPersonalizedDigest` dispatches a member's ranked brief | Authorized MJ-user digest recipients whose cadence/preferences are not muted | `Low` (`20`) | `false` | `true` / `true` / `false` | `fa-newspaper` `#00897B` | Standard |

All four types set `AllowUserPreference: true`, `AutoExpireDays: 30`, and `WrapInBrandKit: true`.

---

## Personalized Digest Bridge & `Reply-To` Token Preservation

In [`packages/Actions/src/custom/SendPersonalizedCommunityDigestAction.ts`](../packages/Actions/src/custom/SendPersonalizedCommunityDigestAction.ts):

1. **Unified Inbox In-App Bridge:** Internal MemberJunction users are bridged through `NotificationEngine.Instance.SendNotification` using `Community: Personalized Digest` with `priority: 'Low'`, `needsAction: false`, `forceDeliveryChannels: { inApp: true, email: false, sms: false }`, and `allowedDeliveryChannels: { email: false, sms: false }`. Digests appear inside the Unified Inbox and honor user in-app preferences without ever triggering a duplicate email lacking reply tokens, and signed `Reply-To` bearer tokens are never persisted into `MJ: User Notifications.ResourceConfiguration`.
2. **Strict `Reply-To` Preservation:** Email delivery remains on `CommunicationEngine` (or `CommunityTestCommunicationProvider` when `UseTestDriver=true`) with the exact RFC 5321 compact HMAC-SHA256 `Headers['Reply-To']` token address so [`ProcessInboundDigestReplyAction.ts`](../packages/Actions/src/custom/ProcessInboundDigestReplyAction.ts) continues to verify inbound email replies identically.
3. **Batched Email Preference Enforcement:** Before the recipient loop, `ResolvePersonalizedDigestPreferencesBatch` loads `MJ: User Notification Preferences` for all recipients in a single batched `RunView` query. If a user opted out (`Enabled = false` or `EmailEnabled = false`), email dispatch is suppressed while still honoring their in-app Unified Inbox preference.
4. **External Boundary:** Any non-MJ external email recipients remain on `CommunicationEngine` and never generate `MJ: User Notifications` rows.

---

## Custom Card: `CommunityModerationCard`

`Community: Moderation Escalation` renders with the custom `CommunityModerationCard` driver and Angular component supporting three inline moderation actions plus an optional moderator note:

- **Dismiss Flag (`dismiss-flag`):** Loads `MJ_BizApps_Community: Forum Post Flags` and updates `Status = 'Dismissed'`, `ResolutionOutcome = 'Dismissed'`, `ResolvedByUserID`, and `ResolvedAt` (appending the optional moderator note to `ReasonDetails`). Server-side `ForumPostFlagServerEntity` enforces active moderator authorization (`CanModerateQueue || CanConfigureForum`) and stamps `ActionCompletedAt`.
- **Hide Post (`hide-post`):** Updates `MJ_BizApps_Community: Forum Posts` (`Status = 'Archived'`) and resolves the open flag (`Status = 'ActionTaken'`, `ResolutionOutcome = 'Hidden'`). Server-side `ForumPostServerEntity` and `ForumPostFlagServerEntity` enforce moderator authorization and stamp `ActionCompletedAt`.
- **Escalate (`escalate`):** Invokes `Community.ModerationEscalation` via `GraphQLActionClient.RunAction` with `EscalationSource = 'moderator_card'` and optional `ModeratorNote`. Server-side `ModerationEscalationAction` enforces moderator authorization, stamps `ActionCompletedAt` on prior open moderation notifications, and notifies forum administrators (`CanConfigureForum`, excluding the acting moderator).
- **Resolved & Busy States:** On server success, the Angular card immediately displays a resolved banner, disables all three mutation buttons, and emits `ActionCompleted`, `MarkDone`, and `MarkReadChange`. Pre-resolved (`Notification.ActionCompletedAt` or `ResolvedBanner`) and `Busy` states keep mutation buttons disabled.

---

## `ActionCompletedAt` Auto-Completion Hooks

Every actionable moderation notification (`DefaultNeedsAction: true`) is automatically stamped with `ActionCompletedAt` via `RunView({ EntityName: 'MJ: User Notifications', ResultType: 'entity_object', ExtraFilter: "... AND ActionCompletedAt IS NULL" })`:

| Trigger | Source Location | Stamped `ResourceRecordID`(s) |
|---|---|---|
| `ForumPostFlag` transitions to `'Dismissed'` or `'ActionTaken'` | [`packages/CoreEntitiesServer/src/entities/ForumPostFlagServerEntity.ts`](../packages/CoreEntitiesServer/src/entities/ForumPostFlagServerEntity.ts) | `flag.ID` (plus `flag.PostID` when no other `Open` flags remain on the post) |
| `ForumPost` transitions to `'Archived'` or `'Redacted'` | [`packages/CoreEntitiesServer/src/entities/ForumPostServerEntity.ts`](../packages/CoreEntitiesServer/src/entities/ForumPostServerEntity.ts) | `post.ID` plus all `ForumPostFlags.ID` referencing `post.ID` |
| `ForumPost` deleted | [`packages/CoreEntitiesServer/src/entities/ForumPostServerEntity.ts`](../packages/CoreEntitiesServer/src/entities/ForumPostServerEntity.ts) | `post.ID` plus all `ForumPostFlags.ID` referencing `post.ID` |
| Inline `Escalate` from `CommunityModerationCard` | [`packages/Actions/src/custom/ModerationEscalationAction.ts`](../packages/Actions/src/custom/ModerationEscalationAction.ts) | `flagId` and `postId` prior open notifications (before dispatching the escalated admin notification) |

Stamping fails gracefully on pre-Edge-10 schemas where `ActionCompletedAt` is not yet present so primary moderation transactions are never interrupted.

---

## Deduplication, Privacy & Security Invariants

- **Reply vs. Mention Precedence (`PartitionReplyAndMentionRecipients`):** When a member is both a reply/answer recipient (post author or follower) and `@mentioned` in the same post, they receive **`Community: Mention`** only—never two notifications for the same post.
- **Zero Self-Notifications:** The acting author/moderator is always excluded from reply, mention, and moderator-card escalation notifications.
- **Private Forum & Team-Band Privacy Boundary:** All reply and `@mention` recipients are checked against active Space/Forum membership (`Space Members` / `ForumMembers`) and `Team`-band role capability (`CanSeeTeamBand`) in a batched query (failing closed on lookup error) so `Team`-band and `PrivateForum` excerpts can never leak to unauthorized users.
- **Needs Redaction Secret Protection:** Moderation alerts with `ReasonCategory = 'Needs Redaction'` or `RecommendedAction = 'recommend_redaction'` withhold raw post excerpts from notification bodies and emails so leaked credentials or PII are never copied out of the Moderation Queue.
- **Safe Escalation & Concurrent Resolution Guards:** Moderator-card escalation verifies targets and delivers escalated admin notifications before stamping prior open alerts (excluding newly created notification IDs), and `ForumPostFlagServerEntity` rejects overwriting already-resolved flags while binding `ResolvedByUserID` authoritatively server-side.
- **Server-Side Moderator AuthZ:** `ForumPostFlagServerEntity`, `ForumPostServerEntity` (redacting, hiding another user's post, or restoring an archived/redacted post), and `ModerationEscalationAction` (`EscalationSource = 'moderator_card'`) all verify active `CanModerateQueue` or `CanConfigureForum` forum role capabilities server-side.

---

## Source Index

- **Metadata:** [`metadata/notification-types/.community-notification-types.json`](../metadata/notification-types/.community-notification-types.json), [`metadata/notification-types/.mj-sync.json`](../metadata/notification-types/.mj-sync.json), [`metadata/.mj-sync.json`](../metadata/.mj-sync.json)
- **L0 Contracts, Constants & Card Driver:** [`packages/Core/src/notifications/notification-types.ts`](../packages/Core/src/notifications/notification-types.ts), [`packages/Core/src/notifications/notification-card-contracts.ts`](../packages/Core/src/notifications/notification-card-contracts.ts), [`packages/Core/src/notifications/community-moderation-card-driver.ts`](../packages/Core/src/notifications/community-moderation-card-driver.ts)
- **Server Notifier & Completion Hooks:** [`packages/CoreEntitiesServer/src/notifications/community-notification-service.ts`](../packages/CoreEntitiesServer/src/notifications/community-notification-service.ts), [`packages/CoreEntitiesServer/src/entities/ForumPostFlagServerEntity.ts`](../packages/CoreEntitiesServer/src/entities/ForumPostFlagServerEntity.ts), [`packages/CoreEntitiesServer/src/entities/ForumPostServerEntity.ts`](../packages/CoreEntitiesServer/src/entities/ForumPostServerEntity.ts), [`packages/CoreEntitiesServer/src/entities/ForumAnswerPostServerEntity.ts`](../packages/CoreEntitiesServer/src/entities/ForumAnswerPostServerEntity.ts)
- **Actions & Digest Bridge:** [`packages/Actions/src/custom/community-notification-bridge.ts`](../packages/Actions/src/custom/community-notification-bridge.ts), [`packages/Actions/src/custom/ModerationEscalationAction.ts`](../packages/Actions/src/custom/ModerationEscalationAction.ts), [`packages/Actions/src/custom/SendPersonalizedCommunityDigestAction.ts`](../packages/Actions/src/custom/SendPersonalizedCommunityDigestAction.ts)
- **Angular Custom Card & Registration:** [`packages/Angular/src/lib/notifications/community-moderation-card.component.ts`](../packages/Angular/src/lib/notifications/community-moderation-card.component.ts), [`packages/Angular/src/lib/notifications/community-moderation-card.component.html`](../packages/Angular/src/lib/notifications/community-moderation-card.component.html), [`packages/Angular/src/lib/notifications/community-moderation-card.component.css`](../packages/Angular/src/lib/notifications/community-moderation-card.component.css), [`packages/Angular/src/lib/notifications/community-moderation-card.service.ts`](../packages/Angular/src/lib/notifications/community-moderation-card.service.ts), [`packages/Angular/src/lib/client-bootstrap.ts`](../packages/Angular/src/lib/client-bootstrap.ts)
