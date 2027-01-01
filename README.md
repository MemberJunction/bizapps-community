<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://github.com/MemberJunction/MJ/raw/main/MJ_logo_dark.png">
    <source media="(prefers-color-scheme: light)" srcset="https://github.com/MemberJunction/MJ/raw/main/MJ_logo_dark.png">
    <img alt="MemberJunction" src="https://github.com/MemberJunction/MJ/raw/main/MJ_logo_webp.webp" width="220">
  </picture>
</p>

<h1 align="center">BizApps Community</h1>

<p align="center">
  <strong>AI-native discussions, verified Q&amp;A canon, quadratic ideation wallets, and personalized digests where every conversation stays in your database and makes your AI smarter.</strong>
</p>

<p align="center">
  A free <a href="https://github.com/MemberJunction/MJ">MemberJunction</a> Open App built on <a href="https://github.com/MemberJunction/bizapps-collaboration">BizApps Collaboration</a><br>
  for professional associations, trade federations, chapters, guilds, and member organizations.
</p>

<p align="center">
  <img alt="MemberJunction Open App" src="https://img.shields.io/badge/MemberJunction-Open%20App-264FAF">
  <img alt="Price: free" src="https://img.shields.io/badge/price-free-2e7d32">
  <img alt="License: BUSL-1.1" src="https://img.shields.io/badge/license-BUSL--1.1-0D9488">
  <img alt="Showcase: More Cheese ICF" src="https://img.shields.io/badge/showcase-More%20Cheese%20ICF-D97706">
</p>

<p align="center">
  <a href="#why-community">Why</a> &middot;
  <a href="#more-cheese-icf-feature-tour">Feature Tour</a> &middot;
  <a href="#architecture">Architecture</a> &middot;
  <a href="#features">Features</a> &middot;
  <a href="#extend-it">Extend It</a> &middot;
  <a href="#quickstart--verification">Quickstart</a> &middot;
  <a href="docs/SHOWCASE_GUIDE.md"><strong>Showcase Guide</strong></a> &middot;
  <a href="docs/COMMUNITY_GUIDE.md">Feature Guide</a> &middot;
  <a href="docs/NOTIFICATIONS.md">Notifications</a>
</p>

![BizApps Community — International Cheese Federation Knowledge Stream, Spaces & Ask-First Deflection](docs/images/readme/01-community-knowledge-stream.png)

> **Explore the complete live walkthrough:** Read the **[More Cheese (ICF) Public Showcase & Architecture Guide (`docs/SHOWCASE_GUIDE.md`)](docs/SHOWCASE_GUIDE.md)** for member journeys, AI Chief of Staff prompts, multi-persona Row-Level Security verification, and reproducible quickstart commands.

---

## Why Community

Every member organization runs on the hard-won knowledge of its practitioners: how master cheesemakers stabilize indigenous starter cultures across seasonal pasture shifts, how affineurs keep natural-rind caves at `89%–93% RH`, which regulatory templates actually clear customs, and which priorities matter most to the membership.

Yet legacy SaaS forums trap that institutional memory in an external silo and bury the real answer inside 40-reply chronological threads full of *"+1"* and *"Following"*. Worse, because the forum sits outside your core data platform, your AI agents cannot safely learn from what members solved yesterday without scraping web pages or bypassing permissions.

**BizApps Community is an open-code, AI-native community platform that runs directly inside your MemberJunction database.** Every Space, Forum, Thread, Canon Verified Answer, Quadratic Ideation Vote, and Collaborative Playbook obeys the exact same native MemberJunction Row-Level Security boundary (Slice 6A `MJ: Entity Access Policies` / `RecordAccessGrant` / `RecordHierarchyClosure`) and feeds your organization's Chief of Staff AI—with zero external SaaS seat fees.

---

## More Cheese (ICF) Feature Tour

Every screenshot below was captured live at HiDPI (`1440x900 @2x`) from `CommunityHubResource` and `/app/chat` against the self-contained **International Cheese Federation (ICF)** showcase dataset (`pnpm run seed:showcase`) logged in as Managing Director **Claire Dubois** (`claire.dubois@morecheese.org`) with `0` browser console errors.

### 1. Knowledge Stream & Hybrid Semantic Ask-First Deflection
![Knowledge Stream — ICF Cheesemakers Forum Feed, Spaces, Topic Tags & Ask-First Rail](docs/images/readme/01-community-knowledge-stream.png)
*3-column Knowledge Stream uniting dynamic ICF Community Spaces (`ICF Cheesemakers Forum`, `Master Affineur & Cave Science Guild`, and `Team`-band `World Cheese Awards Judges Council`), Official Topic Tags, pinned discussions, and live semantic Ask-First deflection (`0.65` cosine + `0.35` lexical/tag + epistemic canon boost).*

### 2. Living Thread Synthesis & 1-Click Working Space Graduation
![Thread Detail & Living Synthesis — Cave-Aging Consensus Summary & Peer Replies](docs/images/readme/02-community-thread-synthesis.png)
*Slide-over Thread Detail Drawer distilling multi-turn cave-aging replies into a structured **Living Thread Synthesis** (`SummaryMarkdown`) with inline `[n]` contributor citations, Open Questions, and idempotent 1-click graduation into a child BizApps Collaboration Working Space.*

### 3. Verified Q&A Canon Workbench (Dual Human + AI Epistemic Grading)
![Q&A Canon Workbench — Starter-Culture Canon Verified Answers & AI Epistemic Confidence](docs/images/readme/03-community-qa-canon.png)
*Single-accepted-answer server enforcement paired with AI epistemic grading (`Canon Verified >= 0.85` vs. `Novel Insight` / `Partially Outdated`), confidence rubrics, and 1-click Canon promotion.*

### 4. Quadratic Ideation Wallet (`Cost = Votes^2`)
![Quadratic Ideation Wallet — 2027 World Cheese Congress 100-Point Voice Credit Allocations](docs/images/readme/04-community-quadratic-ideation.png)
*Campaign-isolated 100-point priority wallets for the **2027 World Cheese Congress** enforcing `Cost = Votes^2` both server-side (`IdeaPostServerDriver`) and live client-side with refund-on-revote persistence.*

### 5. Playbooks & Interactive Mini-Apps (`@memberjunction/ng-artifacts`)
![Playbooks & Interactive Experiences — Living Cold-Chain SOPs & Sensory Calibration Quiz](docs/images/readme/05-community-playbooks-interactive.png)
*Category A versioned **`MJ: Artifacts`** (`ForumArtifactPost` & `ForumInteractivePost`) rendered via `@memberjunction/ng-artifacts` (`<mj-artifact-viewer-panel>` wrapped by `CommunityArtifactViewerComponent`) alongside Category C relational `ForumPost` discussions and interactive quiz leaderboards.*

### 6. Embedding-Personalized Digest & Zero-Login Reply-by-Email
![Personalized Digest Drawer — Embedding-Ranked ICF Brief & Reply-by-Email Preview](docs/images/readme/06-community-personalized-digest.png)
*Per-member embedding-ranked brief with `"Why this was picked for you"` explanations, `UserInfoEngine.Instance` cadence persistence, MJ `CommunicationEngine` dispatch, and HMAC-SHA256 `Reply-To` tokens.*

### 7. Chief of Staff AI Community Copilot
![Chief of Staff AI Community Copilot — Grounded ICF Spaces, Canon Q&A & Congress Ideation Briefing](docs/images/readme/07-chief-of-staff-ai-community.png)
*Read-only executive briefing produced live in `/app/chat` by MemberJunction's Chief of Staff using the Community skill—summarizing all 3 ICF Spaces, the `Canon Verified` starter-culture protocol, and top Congress ideation proposals with zero database mutations.*

---

## Architecture

```mermaid
flowchart LR
  subgraph S["BizApps Collaboration Space (One Permission Boundary)"]
    direction TB
    F["1. Collapsed Forum - Ask-First Composer & Living Synthesis"]
    D["2. Personalized Digest - Embedding Ranking & Reply-by-Email"]
    W["3. Collaboration Bridge - 1-Click Graduate Thread to Space"]
    C["4. Living AI Context - Chief of Staff & Canon Knowledge"]
  end
  F --> D
  F --> W
  F --> C
```

`BizApps Community` installs into schema `__mj_BizAppsCommunity` and builds on four hard upstream dependencies—[`BizApps Collaboration`](https://github.com/MemberJunction/bizapps-collaboration), `BizApps Common`, `BizApps Tasks`, and `BizApps Forms`—using **100% hard SQL `FOREIGN KEY` constraints** and MemberJunction's `IsA` entity inheritance:

| Table | Role |
|---|---|
| `CommunitySpace` | `IsA` shared-primary-key extension on `__mj_BizAppsCollaboration.Space(ID)` holding community-wide settings (`Slug`, `CommunityKind`, `AnonymousReadMode`, `AskFirstEnabled`, `DefaultDigestCadence`). |
| `ForumType` & `Forum` | Extensible forum container registry (`ServerDriverClass`, `UIDriverClass`, `ExtensionEntity` `IsA` child table) and hierarchical `Forum` channels (`ParentForumID`, `VisibilityBand`, `PostingPolicy`). |
| `ForumRoleType` & `ForumMember` | Per-forum participant roles (`forum-admin`, `moderator`, `topic-host`, `expert-reviewer`, `contributor`, `observer`, `muted`) with explicit capability flags. |
| `PostType` & `ForumPost` | Extensible post plug-in registry and unified `ForumPost` base table for root posts and replies, with polymorphic entity links (`LinkedEntityID` + `LinkedRecordID`). |
| `ForumQuestionPost` & `ForumAnswerPost` | `IsA` `ForumPost` subtype tables for Q&A questions and dual human/AI epistemic rubric-graded answers. |
| `ForumIdeaCampaign` & `ForumIdeaPost` | `IsA` `Forum` and `IsA` `ForumPost` subtype tables for 100-point budget allocation and quadratic voting (`ForumIdeaAllocation`). |
| `ForumFormPost` | `IsA` `ForumPost` subtype table with hard SQL FKs to `__mj_BizAppsForms.Form(ID)` and `FormDistribution(ID)`. |
| `ForumArtifactPost` & `ForumInteractivePost` | Category A `IsA` `ForumPost` subtype tables with hard SQL FKs to `__mj.Artifact(ID)` (`ArtifactID` / `ComponentArtifactID`), `__mj.ArtifactVersion(ID)` (`PinnedArtifactVersionID`), and `__mj_BizAppsCollaboration.SpaceItem(ID)`, rendered via `CommunityArtifactViewerComponent` (`@memberjunction/ng-artifacts` / `<mj-artifact-viewer-panel>`). |

### Packages Topology

| Package | Role | Key Exports |
|---|---|---|
| `@mj-biz-apps/community-core` | Pure domain rules & math | Band permissions, quadratic voting math, Living Thread Synthesis thresholds, embedding personalization, 4-tier config cascade. |
| `@mj-biz-apps/community-entities` | Subtype directory & resolvers | `ForumSubtypeDirectory`, `PostSubtypeDirectory`, `EntitySubtypeResolver` registrations for dynamic `IsA` typing. |
| `@mj-biz-apps/community-engine-base` | Browser-safe metadata engine | `CommunityEngineBase` (`BaseSingleton`) with O(1) in-memory lookups and 4-tier settings resolution. |
| `@mj-biz-apps/community-core-entities-server` | Server drivers & entity extensions | `BaseForumServerDriver`, `BasePostServerDriver`, `CommunitySpaceServerDriver`, `CommunityEngine`. |
| `@mj-biz-apps/community-actions` | Server actions | Ask-First deflection, Epistemic Answer Grading, Living Thread Synthesis, Digest PDF & Email dispatch, Inbound Reply-by-Email. |
| `@mj-biz-apps/community-server` | Host bootstrap & public edge | `LoadBizAppsCommunityServer`, `CommunityPublicEdgeService`, `ThreadGraduationService`. |
| `@mj-biz-apps/community-ng-widgets` | Angular embeddable widgets | `BaseForumUIDriver`, `BasePostUIDriver`, `CommunitySpaceUIDriver`, `<mj-community-forum-card>`, `<mj-community-post-view>`. |
| `@mj-biz-apps/community-ng` | Angular Explorer surface & Hub | `LoadBizAppsCommunityClient`, `CommunityHubResource`, `CommunityArtifactViewerComponent` (`@memberjunction/ng-artifacts` / `<mj-artifact-viewer-panel>`), Dual Form Registration parity. |

---

## Features

| Area | Capabilities |
|---|---|
| **Discussions & AI Synthesis** | Hybrid semantic **Ask-First Deflection** (`Community.AskFirstDeflection`), **Living Thread Synthesis** (`Community.LivingThreadSynthesis` with `[n]` citations), and **1-Click Working Space Graduation** (`ThreadGraduationService`). |
| **Epistemic Q&A Canon** | Server-enforced single accepted answer, AI rubric grading (`Canon Verified >= 0.85`), freshness tracking, and 1-click Canon promotion. |
| **Quadratic Ideation** | 100-point campaign-scoped member wallets enforcing `Cost = Votes^2` with atomic refund-on-revote persistence. |
| **Category A Artifacts vs. Category C Posts** | Rich versioned Docs, Slides, Sheets, and Interactive Mini-Apps (`ForumArtifactPost`, `ForumInteractivePost`) rendered via `@memberjunction/ng-artifacts` (`<mj-artifact-viewer-panel>` inside `CommunityArtifactViewerComponent`), while high-volume conversational `ForumPost` replies remain Category C relational records. |
| **Personalized Digests & Reply-by-Email** | `CommunityEmbeddingPersonalizationService` + MJ `CommunicationEngine` dispatch + HMAC-SHA256 `Reply-To` inbound reply verification (`Community.ProcessInboundDigestReply`). |
| **Database-Level RLS** | Every Forum, Post, and child row evaluates Slice 6A native `MJ: Entity Access Policies` backed by `__mj.RecordAccessGrant`, `__mj.RecordHierarchyClosure` (`Containment`), and `__mj.vwUserEffectivePrincipals` across `Team` and `Shared` bands. |

---

## Extend It

Built on MemberJunction's `IsA` table inheritance and `@RegisterClass` polymorphism, you can add domain-specific Forum types, Post types, server drivers, and Angular UI renderers without touching a single line of Community Core:

```mermaid
flowchart LR
  subgraph CORE["Unmodified Community Core (100% Upgrade-Safe)"]
    FT["ForumType Registry"]
    PT["PostType Registry"]
    F["Forum (Parent PK)"]
    FP["ForumPost (Parent PK)"]
  end

  subgraph EXT["Your Upgrade-Safe Extensions & Bridge Open Apps"]
    FISA["Custom Forum IsA Table (PK/FK -> Forum.ID)"]
    PISA["Custom Post IsA Table (PK/FK -> ForumPost.ID)"]
    DRV["@RegisterClass ServerDriverClass & UIDriverClass"]
    ART["Interactive Component Artifacts (MJ: Artifacts)"]
  end

  FT --> DRV
  PT --> DRV
  F -. "1:1 IsA" .-> FISA
  FP -. "1:1 IsA" .-> PISA
  FP --> ART
```

---

## Quickstart & Verification

```bash
# Build all 8 packages
pnpm run build

# Seed the self-contained More Cheese (ICF) showcase dataset (idempotent)
pnpm run seed:showcase

# Run live CRUD, multi-persona wire RLS & live-LLM Chief of Staff integration tests
pnpm run test:integration:live

# Refresh all 7 HiDPI (1440x900 @2x) marketing screenshots
pnpm run screenshots:refresh

# Run everything: build, then the unit & static guard tier, then the browser tier
pnpm run test:all

# Or one tier at a time. `pnpm test` (unit & static guards) needs built packages first, as in CI
# (build.yml runs `pnpm run build:packages`, then `pnpm run test`)
pnpm run build:packages && pnpm test
# Browser tier: artifact integration (test-harnesses/integration.mjs), Playwright e2e & WCAG 2.1 AA, readiness report
pnpm run test:browser
```

### Quality & Verification Matrix
- **Live Integration, RLS & AI (`test-harnesses/integration-live.mjs`)**: Verifies live CRUD + teardown, multi-persona GraphQL wire RLS (Claire Team Owner vs. Elena Shared Member vs. Catarina unaffiliated), and live-LLM Chief of Staff execution with `0` mutations.
- **Cross-Stack Artifact Viewer & 8-Cell Multi-Viewport Playwright Suite (`test-harnesses/integration.mjs`)**: Verifies Category A `@memberjunction/ng-artifacts` (`CommunityArtifactViewerComponent` / `<mj-artifact-viewer-panel>`) rendering, adversarial RLS boundaries, and Light/Dark WCAG 2.1 AA parity across 4 viewports.
- **Static & Architecture Guards**: `check-downstream-names.mjs`, `check-type-safety.mjs` (`0` `any`/`unknown`), `verify-migration-parity.mjs`, and `docs-rubric-contract.spec.ts`.

---

## Documentation

- [**Built-In Views Guide (`docs/BUILT_IN_VIEWS.md`)**](docs/BUILT_IN_VIEWS.md) — Out-of-the-box Data Explorer views (Forums Hierarchy & Cards, Discussions Master-Detail & Kanban, Engagement Pivot, Quadratic Ideation Chart, Activity Timeline) with stable View IDs and governance controls.
- [**More Cheese (ICF) Public Showcase & Architecture Guide (`docs/SHOWCASE_GUIDE.md`)**](docs/SHOWCASE_GUIDE.md) — End-to-end member journeys, screenshots, AI Chief of Staff prompts, and multi-persona RLS matrix.
- [**README Screenshots Playbook (`docs/README_SCREENSHOTS_PLAYBOOK.md`)**](docs/README_SCREENSHOTS_PLAYBOOK.md) — Reproducible HiDPI screenshot refresh workflow & agent skill (`.claude/skills/refresh-readme-screenshots/SKILL.md`).
- [**Feature & Architecture Guide (`docs/COMMUNITY_GUIDE.md`)**](docs/COMMUNITY_GUIDE.md) — Deep dive into Personalized Digests, HMAC Reply-by-Email, Ask-First Deflection, Epistemic Q&A, Living Synthesis, and Quadratic Voting.
- [**Extensibility Plan (`docs/EXTENSIBILITY_PLAN.md`)**](docs/EXTENSIBILITY_PLAN.md) — `IsA` hard-FK subtype tables, 4-tier configuration cascade, and peer `SpaceType` interop.
- [**In-Place & Slide-Over `@memberjunction/ng-artifacts` Forum Viewer Specification (`.mj/specs/ng-artifacts-forum-viewer/spec.md`)**](.mj/specs/ng-artifacts-forum-viewer/spec.md) — `CommunityArtifactViewerComponent`, batched `RunView`, and Category A / B / C rubric.
- [**Angular Explorer Package Guide (`packages/Angular/README.md`)**](packages/Angular/README.md) — Component API, `PinnedArtifactVersionID`, accessibility, and `--mj-*` design tokens.
- [**Cross-Stack Integration & Playwright Suite Guide (`packages/IntegrationTests/README.md`)**](packages/IntegrationTests/README.md) — World seed topology, adversarial RLS matrix, and `test-harnesses/integration.mjs`.
- [**CLAUDE.md**](CLAUDE.md) & [**AGENTS.md**](AGENTS.md) — Metadata, migration, 5-rule performance standard, and docs-vs-notes rubric.
