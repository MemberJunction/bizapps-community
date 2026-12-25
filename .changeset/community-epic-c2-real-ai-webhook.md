---
"@mj-biz-apps/community-core": patch
"@mj-biz-apps/community-actions": patch
"@mj-biz-apps/community-server": patch
---

Upgrade BizApps Community AI actions to invoke real MemberJunction `AIEngine` embeddings (with graceful deterministic offline fallback and `embeddingSource` metadata), add the declarative `Community: Epistemic Answer Grading` managed `AIPrompt` executed via `AIPromptRunner`, and expose an HMAC-SHA256 authenticated `ApiRoute()` webhook endpoint for `ProcessInboundDigestReplyAction` with replay/idempotency protection.
