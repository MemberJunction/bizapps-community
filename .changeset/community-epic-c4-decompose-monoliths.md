---
"@mj-biz-apps/community-ng": patch
"@mj-biz-apps/community-server": patch
---

Decompose the four largest monolith modules (`community-hub-resource.component.ts`, `community-hub-commons.ts`, `community-attachment-picker.ts`, and `packages/Server/src/attachments.ts`) into cohesive, strictly typed, single-responsibility modules under 600 LOC each while preserving all public exports, selectors, and runtime behavior.
