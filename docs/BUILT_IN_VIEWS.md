# Built-In Data Explorer Views — BizApps Community

BizApps Community ships **5 tenant-agnostic Layer 2 built-in `MJ: User Views`** out of the box so community managers, moderators, product leaders, and members can navigate forum hierarchies, operate discussion queues, analyze engagement across post types, track quadratic ideation voting, and monitor real-time community activity directly in **MemberJunction Data Explorer**.

> For the 3-layer built-in views architecture, ownership contract, security model, and authoring standard, see the MemberJunction Core guide: **[`guides/BUILT_IN_VIEWS_GUIDE.md`](https://github.com/MemberJunction/MJ/blob/next/guides/BUILT_IN_VIEWS_GUIDE.md)**.

---

## Community Workflows Covered

1. **Forum Taxonomy & Directory (`MJ_BizApps_Community: Forums`)** — Browse community forums and nested sub-forums in an interactive `Hierarchy` tree (`ParentForumID`), switch to a `ForumType`-grouped masonry `Cards` directory, or use the Master-Detail `Grid` to expand into `Sub-Forums`, `Forum Posts`, `Forum Members`, and `Subscriptions`.
2. **Thread Moderation & Engagement Operations (`MJ_BizApps_Community: Forum Posts`)** — Manage root community threads (`ReplyDepth = 0`) in a Master-Detail `Grid` with sticky reply/reaction/view totals and inline panels for nested `Thread Replies`, `Topic Tags`, `Reactions`, `Moderation Flags`, and `Attachments` — or flip to the `Status` `Kanban` board grouped by `Forum`.
3. **Forum & Post-Type Health Matrix (`MJ_BizApps_Community: Forum Posts`)** — Cross-tabulate `Forum → PostType × Status` in a data-bar `Pivot` matrix comparing thread counts, replies, reaction scores, and views with click-to-drill-down.
4. **Quadratic Ideation & Roadmap Prioritization (`MJ_BizApps_Community: Forum Idea Posts`)** — Compare `EffectiveQuadraticVotes` alongside `UniqueBackerCount` across roadmap statuses (`Under Consideration`, `Planned`, `In Progress`, `Shipped`, `Declined`) in a dual-axis `Combo` chart, or flip to `Grid` to expand each idea into individual `Member Allocations` (`Forum Idea Allocations`).
5. **Community Activity Stream (`MJ_BizApps_Community: Forum Posts`)** — Follow recent discussions, Q&A threads, ideas, playbooks, and announcements in a day-segmented chronological `Timeline` feed color-coded by `PostType`.

---

## Built-In Views Catalog

Declarative metadata lives in [`metadata/user-views/.builtin-views.json`](../metadata/user-views/.builtin-views.json) with paired `UI`-role read-only permissions in [`metadata/resource-permissions/.builtin-views-permissions.json`](../metadata/resource-permissions/.builtin-views-permissions.json).

| # | Entity | View Name | Primary Modality | Key Capabilities | Stable View ID | Deep Link |
|---|---|---|---|---|---|---|
| 1 | `MJ_BizApps_Community: Forums` | **Forums — Community Directory & Channel Hierarchy** | `Hierarchy` (+ `Cards`, `Grid`) | Left-to-right `ParentForumID` tree (`Icon`, `ColorHex`, search, depth 3), `ForumType`-grouped `Cards` switch, plus `Grid` Master-Detail (`Sub-Forums`, `Forum Posts`, `Forum Members`, `Subscriptions`) | `F9F257A0-3C1E-4E05-AA10-5BB2B5B2B30E` | `/app/data-explorer/Data?entity=MJ_BizApps_Community%3A%20Forums&viewId=F9F257A0-3C1E-4E05-AA10-5BB2B5B2B30E` |
| 2 | `MJ_BizApps_Community: Forum Posts` | **Forum Posts — Discussions & Engagement Console** | `Grid` (+ `Kanban`) | Root-thread filter (`ReplyDepth = 0`), sticky reply/reaction/view totals, status & band badges, 6-panel Master-Detail (`Thread Summary`, `Thread Replies` self-hierarchy, `Topic Tags`, `Reactions`, `Moderation Flags`, `Attachments`), plus `Status` `Kanban` switch | `F986AA0C-5588-4C1F-805C-AF639047041D` | `/app/data-explorer/Data?entity=MJ_BizApps_Community%3A%20Forum%20Posts&viewId=F986AA0C-5588-4C1F-805C-AF639047041D` |
| 3 | `MJ_BizApps_Community: Forum Posts` | **Forum Posts — Engagement by Forum & Type** | `Pivot` | Root-thread `Forum → PostType × Status` data-bar Pivot (`distinct-columns`, `dots` icons) over thread counts, replies, reactions, and views with drill-down `GridState` | `215BE5FE-A98F-46AC-9CCF-2163602222DE` | `/app/data-explorer/Data?entity=MJ_BizApps_Community%3A%20Forum%20Posts&viewId=215BE5FE-A98F-46AC-9CCF-2163602222DE` |
| 4 | `MJ_BizApps_Community: Forum Idea Posts` | **Forum Idea Posts — Quadratic Ideation Votes & Roadmap** | `Chart` (+ `Grid`) | Dual-axis `combo` Bar (`EffectiveQuadraticVotes`) + Line (`UniqueBackerCount`) by `IdeaStatus`, plus `Grid` Master-Detail into `Forum Idea Allocations` | `AEFAA868-FBF0-48CC-BB20-6F3A490D9FE3` | `/app/data-explorer/Data?entity=MJ_BizApps_Community%3A%20Forum%20Idea%20Posts&viewId=AEFAA868-FBF0-48CC-BB20-6F3A490D9FE3` |
| 5 | `MJ_BizApps_Community: Forum Posts` | **Forum Posts — Community Activity Timeline** | `Timeline` | Day-segmented vertical `Timeline` feed (`LastActivityAt`, colored by `PostType`) with curated activity `GridState` | `0155C4E8-2E82-4488-B57B-7E727CD131A9` | `/app/data-explorer/Data?entity=MJ_BizApps_Community%3A%20Forum%20Posts&viewId=0155C4E8-2E82-4488-B57B-7E727CD131A9` |

---

## Security, Administration & Customization

- **Database-Enforced Community & Space RLS (Slice 6A native `MJ: Entity Access Policies` / `RecordAccessGrant` / `RecordHierarchyClosure` RLS):** Every built-in view is owned by the platform `System` user (`not.set@nowhere.com`) and granted read-only `View` permission to the `UI` role. All queries, pivots, charts, and Master-Detail expansions enforce the viewer's exact SQL row-level security scope across `Shared`, `Team`, and `PrivateForum` boundaries.
- **Hide a View Globally:** Administrators (`User.Type = 'Owner'`) can open **Data Explorer → Configure View → Properties** and set **`IsShared = false`** to turn off any built-in view for non-owner users without deleting the record.
- **Restrict to Specific Roles:** Open **Configure View → Sharing** (`MJ: Resource Permissions`), revoke the `UI` role grant, and assign `View` only to designated community managers or moderators.
- **Customize Upgrade-Safely (`Save As`):** Open any built-in view and click **Save As** to save a custom copy with your own filters or columns while keeping shipped metadata cleanly upgradeable.
