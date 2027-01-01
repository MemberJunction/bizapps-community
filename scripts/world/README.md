# Architect Association World Model (`ARCH-WORLD`)

The **American Guild of Practicing Architects (AGPA)** world model (`ARCH-WORLD`) is a comprehensive, realistic, deterministic reference dataset and persistent integration suite for **BizApps Community** (`@mj-biz-apps/community-*`), modeled after the `bizapps-orders` `ORD-WORLD` convention.

## Why `ARCH-WORLD` Exists

1. **Realistic Multi-Persona Association Grounding**: Exercises every Community capability — personalized embedding digests, reply-by-email HMAC loops, Hybrid Semantic Ask-First deflection, Living Thread Synthesis, Quadratic Ideation Wallets, Peer Case Rounds, Living Playbooks, Live AMAs, Interactive Quizzes, and 1-Click Working Space Graduation — against an authentic domain dataset.
2. **Zero-API-Key Determinism**: Uses `DeterministicSemanticEmbeddingProvider` and `CommunityTestCommunicationProvider` so CI, local test runs, and Explorer smoke tests execute with zero external LLM/SMTP credentials and zero variable API spend.
3. **Persistent Smoke-Test Fixture (`TeardownArchitectAssociationWorld` No-Op)**: Mirroring `ORD-WORLD`, `TeardownArchitectAssociationWorld()` is deliberately a **no-op**. Seeded records (and verified integration fixtures) remain intact so developers, QA, Explorer UI verification, and Playwright screenshot harnesses can inspect the live world immediately without destructive cleanup.

## Entity Graph & Taxonomy

```mermaid
flowchart TB
    Users["26 AGPA Members<br/>(Principals, BIM Leads, Passive House,<br/>Code Officials, Associates, Moderators)"]
    Spaces["4 Community Spaces<br/>(Practice Commons, Mass Timber Guild,<br/>Licensure Network, Principals & Risk Council)"]
    Forums["13 Forums<br/>(All 6 ForumTypes:<br/>general, qa, ideation, playbooks, case-rounds, ama)"]
    Tags["22 Topic Tags<br/>(Mass Timber, IBC 2027, Passive House,<br/>AIA Contracts, BIM/Revit, ARE Licensure, ...)"]
    Posts["68+ Posts & Multi-Turn Threads<br/>(All 13 PostTypes + Subtype Records)"]
    Wallet["Quadratic Ideation Campaign<br/>(5 Proposals, 21+ Member Backers, 100-pt Wallets)"]
    Graduation["Working Space Graduation<br/>(Child Space + Starter Task + Invited Participants)"]

    Users -->|"SpaceMember / ForumMember / Profile"| Spaces
    Spaces -->|"Owns (Isolated per Space)"| Forums
    Spaces -->|"Defines"| Tags
    Forums -->|"Contains"| Posts
    Posts -->|"Tagged via ForumPostTag"| Tags
    Posts -->|"Allocations (cost = votes^2)"| Wallet
    Posts -->|"1-Click Promotion"| Graduation
```

### Scale Summary

| Entity Group | Minimum Required | `ARCH-WORLD` Seeded | Coverage Notes |
| --- | ---: | ---: | --- |
| **Members (`ARCH_MEMBERS`)** | >= 24 | **26** | Principals, Project Architects, Structural/BIM Leads, Sustainability/Passive House Specialists, Emerging Associates, Code Officials, Chapter Presidents, Moderators, Cold-Start New Member, Muted/Removed Member |
| **Community Spaces (`ARCH_COMMUNITY_SPACES`)** | 4 | **4** | National Practice Commons (`Open`/`Full Read`), Mass Timber & Sustainable Design Guild (`Open`/`Teaser Only`), Licensure & Emerging Professionals Network (`Open`/`Full Read`), Firm Principals & Risk Council (`Private`/`None`) |
| **Forums (`ARCH_FORUMS`)** | >= 10 | **13** | Covers all 6 `ForumType` codes (`general-discussion`, `qa-knowledge-base`, `ideation-campaign`, `playbooks-and-docs`, `peer-case-rounds`, `live-events-and-amas`), including `Team`-band restricted forums |
| **Topic Tags (`ARCH_TOPIC_TAGS`)** | >= 20 | **22** | Mass Timber, IBC 2027, BIM/Revit, Passive House, Net-Zero Retrofit, AIA Contracts, ARE Licensure, AI Rendering, Adaptive Reuse, Seismic, Zoning Variance, Firm Succession, Acoustics, Facade Envelopes, Historic Preservation, Embodied Carbon, MEP Coordination, Design-Build, Construction Admin, Public Procurement, Fire & Life Safety, Thermal Bridging |
| **Posts (`ARCH_POSTS`)** | >= 60 | **68** | Covers all 13 `PostType` codes (`discussion`, `reply`, `comment`, `question`, `answer`, `idea-proposal`, `poll-or-form`, `collaborative-doc`, `collaborative-sheet`, `collaborative-deck`, `case-review`, `live-ama`, `interactive-experience`), deep 3–5 turn debates, Canon Verified Q&A, locked thread, reactions, and moderation flags |

## Dual Persistence & Execution Modes

`ARCH-WORLD` supports two complementary persistence & execution modes via [`scripts/world/arch-world-loader.mjs`](./arch-world-loader.mjs):

### Mode A: Live SQL Server / PostgreSQL Database Seeding (MJ Explorer)

`BuildArchitectAssociationWorldSql(dialect, options)` emits a complete, **27-table FK-safe** idempotent SQL seed script (`IF NOT EXISTS ... INSERT ... ELSE UPDATE` for `'sqlserver'`, `INSERT ... ON CONFLICT ("ID") DO UPDATE SET ...` for `'postgres'`, and `INSERT ... ON CONFLICT("ID") DO UPDATE SET ...` for `'sqlite'`) in **identical topological dependency order** across all three dialects:

1. `__mj_BizAppsCollaboration.SpaceType` (2 space types)
2. `__mj_BizAppsCollaboration.SpaceRoleType` (4 space role types, including `A7C40010-4E12-4B8F-9A10-000000000003` Contributor)
3. `__mj_BizAppsCommunity.ForumType` (6 forum types)
4. `__mj_BizAppsCommunity.PostType` (13 post types)
5. `__mj_BizAppsCommunity.ForumRoleType` (7 forum role types)
6. `__mj.User` (all 26 `ARCH_MEMBERS` with `ID`, `Name`, `FirstName`, `LastName`, `Email`, `Type`, `IsActive`)
7. `__mj_BizAppsCollaboration.Space` (4 spaces)
8. `__mj_BizAppsCollaboration.SpaceMember` (64 space memberships)
9. `__mj_BizAppsCommunity.CommunitySpace` (4 community spaces)
10. `__mj_BizAppsCommunity.Forum` (13 forums)
11. `__mj_BizAppsCommunity.ForumMember` (14 forum memberships)
12. `__mj_BizAppsCommunity.CommunityMemberProfile` (26 profiles)
13. `__mj_BizAppsCommunity.ForumTopicTag` (22 space-local tags)
14. `__mj_BizAppsCommunity.ForumPost` (68 posts in topological parent/root-before-child order)
15. `__mj_BizAppsCommunity.ForumSubscription` (10 subscriptions)
16. `__mj_BizAppsCommunity.ForumQuestionPost` (inserted initially with `AcceptedAnswerPostID = NULL` for cyclic-FK safety)
17. `__mj_BizAppsCommunity.ForumAnswerPost` (7 answers) + cyclic-FK-safe `UPDATE ForumQuestionPost` linking `AcceptedAnswerPostID` and `AICanonAnswerPostID`
18. `__mj_BizAppsCommunity.ForumIdeaCampaign` (1 campaign)
19. `__mj_BizAppsCommunity.ForumIdeaPost` (5 proposals)
20. `__mj_BizAppsCommunity.ForumIdeaAllocation` (25 allocations) + `UPDATE ForumIdeaPost` aggregate recomputation
21. `__mj_BizAppsCommunity.ForumCasePost` (2 peer case reviews)
22. `__mj_BizAppsCommunity.ForumAMAPost` (2 live AMAs)
23. `__mj_BizAppsCommunity.ForumInteractivePost` (1 interactive quiz backed by `Artifact` + `ArtifactVersion`)
24. `__mj_BizAppsCommunity.ForumInteractiveSession` (6 player attempts)
25. `__mj_BizAppsCommunity.ForumPostTag` (38 space-scoped post tags)
26. `__mj_BizAppsCommunity.ForumPostReaction` (10 reactions)
27. `__mj_BizAppsCommunity.ForumPostFlag` (2 moderation flags)

```bash
# Export SQL Server or PostgreSQL seed files
node scripts/world/arch-world-loader.mjs --sql-out .local-storage/arch-world.sql --dialect sqlserver
node scripts/world/arch-world-loader.mjs --sql-out .local-storage/arch-world.pg.sql --dialect postgres

# Or apply directly against a live database connection (or pass options.sqlPool / pgPool / sqlExecutor)
ARCH_WORLD_MSSQL_URL="Server=...;Database=...;..." node scripts/world/arch-world-loader.mjs --apply-db --dialect sqlserver
ARCH_WORLD_PG_URL="postgres://..." node scripts/world/arch-world-loader.mjs --apply-db --dialect postgres
```

#### Release Fortress Certification Wrapper (`certify-seed-world.mjs`)

`scripts/world/certify-seed-world.mjs` is invoked by `mj test estate-certify` (via `mj-app.json` `certification.worldSeedScript`). It requires `DB_PLATFORM` (`sqlserver` or `postgres`; SQLite/in-memory fallbacks are disabled) plus the corresponding `ARCH_WORLD_*_URL` / `DATABASE_URL` or `DB_*` / `PG_*` connection settings.

When resolving `pg` or `mssql`, the wrapper checks in order:
1. `MJ_ROOT` (and `$MJ_ROOT/packages/MJAPI`) plus workspace root/parent paths.
2. `@memberjunction/postgresql-dataprovider` / `@memberjunction/sqlserver-dataprovider` (directly or via `@memberjunction/cli`) when strict pnpm isolation does not hoist `pg`/`mssql`.

If neither resolves a driver (for example in a standalone checkout without `@memberjunction/cli`), set `MJ_ROOT` to the MemberJunction monorepo/workspace root containing the driver or corresponding `@memberjunction/*-dataprovider` package.

### Mode B: Offline/CI Relational SQLite + `ArchWorldEntityProvider` Store

For zero-credential CI, integration suites, and Playwright E2E verification, `LoadArchitectAssociationWorld()` uses Node's built-in `node:sqlite` (`DatabaseSync` with `PRAGMA foreign_keys = ON;`) backed by `.local-storage/arch-world.sqlite` (and JSON snapshot `.local-storage/arch-world-state.json`) alongside `ArchWorldEntityProvider`:
- Every `RunView()` and `Save()` executes real relational SQLite operations under strict foreign-key enforcement.
- `e2e/harness/harness-store.mjs` hydrates `ARCH-WORLD` directly from `.local-storage/arch-world.sqlite` so Playwright UI verification reflects persisted database state.

## Idempotent Natural-Key Loader & Persistence Contract

`LoadArchitectAssociationWorld(options)` (`scripts/world/arch-world-loader.mjs`) upserts every entity in FK-safe topological order using `RunView` natural-key lookups, `Metadata.GetEntityObject(...)`, authoritative `BaseEntity.ValidateAsync()`, and `entity.Save()`, synchronized to `.local-storage/arch-world.sqlite` (`ARCH_WORLD_SQLITE_FILE`) and `.local-storage/arch-world-state.json` (`ARCH_WORLD_STATE_FILE`):

- `User`: `Email` (case-insensitive)
- `Space` / `CommunitySpace`: `Slug`
- `SpaceMember`: `(SpaceID, UserID)`
- `Forum` / `ForumIdeaCampaign`: `(SpaceID, Slug)`
- `ForumMember`: `(ForumID, UserID)`
- `CommunityMemberProfile`: `(SpaceID, UserID)`
- `ForumSubscription`: `(ForumID, UserID)`
- `ForumTopicTag`: `(SpaceID, Slug)`
- `ForumPost` + subtype extensions (`Question`, `Answer`, `Idea`, `Case`, `AMA`, `Interactive`): `ID` / `(ForumID, Slug)`
- `ForumPostTag`: `(PostID, TopicTagID)`
- `ForumIdeaAllocation`: `(IdeaPostID, UserID)` (followed by aggregate recomputation of `TotalPointsAllocated`, `EffectiveQuadraticVotes`, `UniqueBackerCount`)
- `ForumInteractiveSession`: `(InteractivePostID, UserID, AttemptNumber)`
- `ForumPostReaction`: `(PostID, UserID, ReactionKind)`
- `ForumPostFlag`: `(PostID, ReportedByUserID, ReasonCategory)`

Calling `LoadArchitectAssociationWorld({ store })` twice in sequence produces `createdCount === 0`, `updatedCount === 0`, `idempotent === true`, and identical record counts across every entity group and SQLite table.

### Why `TeardownArchitectAssociationWorld()` Is a No-Op

`TeardownArchitectAssociationWorld({ store })` intentionally preserves all seeded records and returns:

```js
{
  preserved: true,
  reason: 'ARCH-WORLD teardown is deliberately a no-op so the American Guild of Practicing Architects dataset persists for live smoke testing, Explorer exploration, and Playwright visual capture.',
  counts: { ... }
}
```

### Repeat-Run Invariance

Because `TeardownArchitectAssociationWorld()` retains the world after test execution, `scripts/world/arch-world-integration.mjs` explicitly verifies **two consecutive integration suite runs** against the exact same retained store and SQLite database:
- Double-loading remains idempotent (`createdCount === 0`).
- Double SQL execution (`ExecuteArchitectAssociationWorldSql`) across SQL Server, PostgreSQL, and SQLite with `PRAGMA foreign_keys = ON` produces 0 FK violations and identical counts across all 27 tables.
- Thread graduation uses `BuildDeterministicGraduationUUID` and returns `alreadyGraduated: true` on run #2 with zero duplicate Spaces or Tasks.
- Quadratic wallet updates use refund-on-revote (`CommunityRules.ValidateIdeaAllocationChange`) so consecutive runs never exhaust the 100-point member budget or violate `(IdeaPostID, UserID)` uniqueness.
- Inbound email replies use deterministic message correlation IDs / idempotent check guards so repeat runs stay bounded and deterministic.

## Running Verification

```bash
# Run seed + ARCH-WORLD persistent relational integration suite
node --test scripts/seed-world.test.mjs

# Run ARCH-WORLD integration suite standalone
node --test scripts/world/arch-world-integration.mjs

# Load & verify persisted SQLite database in an independent child process
node scripts/world/arch-world-loader.mjs --load
node scripts/world/arch-world-loader.mjs --verify

# Print world dataset density summary
node scripts/world/arch-world-data.mjs
```
