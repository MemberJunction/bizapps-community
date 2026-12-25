# @mj-biz-apps/community-core

## 7.1.0

### Minor Changes

- eb07c6f: Promote the Community Chief of Staff skill into a full declarative **Community Moderator & Digest AI Agent** with least-privilege action bindings, a new `Community.ModerationEscalation` action, moderation triage and weekly digest prompts, and hardened Collaboration Space integration (permission-gated tab/card visibility, validated `SpaceID`/`ForumID` context propagation, empty/unauthorized states, and stale-metric resets on context switches).

### Patch Changes

- 43a1578: Upgrade BizApps Community AI actions to invoke real MemberJunction `AIEngine` embeddings (with graceful deterministic offline fallback and `embeddingSource` metadata), add the declarative `Community: Epistemic Answer Grading` managed `AIPrompt` executed via `AIPromptRunner`, and expose an HMAC-SHA256 authenticated `ApiRoute()` webhook endpoint for `ProcessInboundDigestReplyAction` with replay/idempotency protection.

## 7.0.0

### Major Changes

- 8930acf: Release v7.0.0, the first release, for MemberJunction 6.3 (line `6.3`, MJ `>=6.3.0-edge.4 <6.4.0`). Requires the v7 BizApps: `mj-bizapps-common`, `mj-bizapps-tasks`, `mj-bizapps-forms` and `mj-bizapps-collaboration` at `>=7.0.0 <8.0.0`. Ships the app's `metadata/` as a `v7.0.x` Metadata_Sync migration, so a fresh install gets its application, actions, RLS filters and permissions.
