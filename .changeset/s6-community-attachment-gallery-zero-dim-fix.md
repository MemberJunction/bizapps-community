---
"@mj-biz-apps/community-ng": patch
---

Remove the redundant nested download anchor inside `<video>` fallback markup in `CommunityAttachmentGalleryComponent` so Playwright viewport sweeps detect zero zero-dimension interactive controls, and refresh E2E and OpenApp readiness verification reports.
