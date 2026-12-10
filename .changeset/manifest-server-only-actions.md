---
"@mj-biz-apps/community-entities": patch
---

Move `@mj-biz-apps/community-actions` from `packages.shared` to `packages.server` in `mj-app.json`. It depends on server-only modules (`@memberjunction/actions`, `@memberjunction/aiengine`, `@memberjunction/communication-engine`, `pdfkit`), so placing it in `packages.server` matches the rest of the BizApps family and keeps it out of MJExplorer's browser dependency tree.
