# BizApps Community — More Cheese (ICF) Public Showcase & Architecture Guide

Welcome to the live **International Cheese Federation (ICF)** showcase walkthrough for **BizApps Community** (`@mj-biz-apps/community-*`). Every screenshot, discussion thread, Canon Verified Q&A answer, Quadratic Ideation allocation, and Chief of Staff AI briefing in this guide is backed by the self-contained, 100% public-safe `scripts/seed-more-cheese-community.mjs` dataset running against MemberJunction `MJAPI` + `MJExplorer`.

---

## 1. Showcase Scenario: The International Cheese Federation (ICF)

The **International Cheese Federation (ICF)** unites artisan creameries, master affineurs, dairy microbiologists, and blind-tasting sensory judges across Europe, North America, and Asia-Pacific. Rather than scattering institutional knowledge across siloed legacy forums, ICF operates **three permission-bounded Community Spaces** directly inside MemberJunction:

| ICF Community Space | Kind | Visibility & Band Policy | Active Members |
|---|---|---|---|
| **ICF Cheesemakers Forum** | `Association Wide` | `Shared` band (`Full Read` anonymous edge) | Claire Dubois (Owner/Team), Bianca Fonseca, Marco Bellini, Haruto Yamamoto, Astrid Lindqvist, Henri Moreau, Elena Rossi |
| **Master Affineur & Cave Science Guild** | `Special Interest Group` | `Shared` band (`Teaser Only` anonymous edge) | Claire Dubois (Owner/Team), Bianca Fonseca, Marco Bellini, Astrid Lindqvist, Henri Moreau, Elena Rossi |
| **World Cheese Awards Judges Council** | `Working Group` | **`Team` band private** (`None` anonymous edge) | Claire Dubois (Owner/Team), Haruto Yamamoto (Team) — strictly hidden from `Shared` members & external users via Slice 6A native `RecordAccessGrant` RLS |

---

## 2. End-to-End Member Journeys

### Journey 1 — Knowledge Stream & Real-Time Ask-First Deflection
![Knowledge Stream — ICF Cheesemakers Forum Feed, Spaces, Topic Tags and Ask-First Rail](./images/readme/01-community-knowledge-stream.png)

Members arrive in the 3-column **Knowledge Stream** (`Feed` tab) as **Claire Dubois** (`claire.dubois@morecheese.org`):
- **Left Rail**: Dynamic ICF Community Spaces, 7 Forums across all 6 `ForumType`s, and 7 Official Topic Tags (`Starter Cultures`, `Cave Aging`, `Raw-Milk Safety`, `Sensory Judging`, `2027 Congress`, `Cold-Chain Export`, `Blind Panel Calibration`).
- **Center Stream**: Pinned and featured discussions, Canon Verified Q&As, Quadratic Ideation proposals, Living Playbooks, and the Live Master Affineur AMA with **Henri Moreau**.
- **Right Rail**: Live hybrid semantic **Ask-First Deflection** (`0.65` cosine similarity + `0.35` lexical/tag overlap + epistemic canon boost) preventing duplicate questions before they hit the stream.

### Journey 2 — Living Thread Synthesis & 1-Click Graduation
![Thread Detail Drawer showing Cave-Aging Living Thread Synthesis and Peer Replies](./images/readme/02-community-thread-synthesis.png)

Opening **"Preventing Winter Rind Cracking on 18-Month Alpine Wheels at 91% RH"** opens the slide-over Thread Detail Drawer:
- **Living Thread Synthesis (`SummaryMarkdown`)** distills multi-turn replies from **Henri Moreau**, **Marco Bellini**, and **Astrid Lindqvist** into actionable consensus bullets (`89%–93% RH`, `0.2–0.3 m/s` laminar airflow, `65°C` potable-water spruce board scrubbing) with inline `[n]` contributor citations and highlighted Open Questions.
- **1-Click Working Space Graduation**: Any high-energy thread can spin up a child BizApps Collaboration `Space` (`PromotedToSpaceID`) carrying the synthesis and contributor seats idempotently.

### Journey 3 — Verified Q&A Canon Workbench (Epistemic Grading)
![Q&A Canon Workbench showing Starter-Culture Canon Verified Answers](./images/readme/03-community-qa-canon.png)

In the **Q&A** tab, technical questions receive dual human + AI epistemic grading:
- **"How do you stabilize indigenous whey starter pH during spring pasture transitions?"** features **Henri Moreau**'s `Canon Verified` (`0.960` AI confidence) answer (`43.5°C` for `16–18 hours`, `30°SH` / `pH 4.25–4.35`, plus 15-minute `34°C` pre-ripening hold) alongside **Haruto Yamamoto**'s Hokkaido `Novel Insight` (`0.810`).
- **"Target brine salinity and Geotrichum balance for washed-rind mountain wheels?"** highlights **Bianca Fonseca**'s `Canon Verified` (`0.940` AI confidence) protocol (`3.5%–4.5% NaCl`, `pH > 5.6`).

### Journey 4 — Quadratic Ideation Wallet (`2027 World Cheese Congress`)
![Quadratic Ideation Wallet showing 2027 World Cheese Congress Proposals](./images/readme/04-community-quadratic-ideation.png)

In the **Ideas** tab, each ICF member holds a **100-point campaign-scoped wallet** enforcing $\text{Cost} = \text{Votes}^2$ (`ForumIdeaCampaign` + `ForumIdeaPost` + `ForumIdeaAllocation`):
1. **Open-Source Cave Telemetry Sensor Standard (LoRaWAN RH/CO2 Spec)** — `77 pts` allocated / `15.0` effective quadratic votes (`Planned`, `2027-Q2`).
2. **Global Raw-Milk Whey Starter Cryobank & Strain Exchange** — `86 pts` allocated / `16.0` effective quadratic votes (`Under Consideration`, `2027-Q3`).
3. **Cross-Border 2C-6C Cold-Chain Customs Fast-Track Playbook** — `52 pts` allocated / `10.0` effective quadratic votes (`Under Consideration`, `2027-Q4`).

### Journey 5 — Living Co-Authoring Playbooks & Interactive Experiences
![Playbooks and Interactive Sensory Calibration Quiz](./images/readme/05-community-playbooks-interactive.png)

In the **Playbooks** tab, **Category A `MJ: Artifacts`** (`ForumArtifactPost` & `ForumInteractivePost` rendered through `@memberjunction/ng-artifacts` / `CommunityArtifactViewerComponent`) live right alongside **Category C relational `ForumPost` discussions**:
- **ICF Living Playbook: 60-Day Raw-Milk Aging & Export Cold-Chain SOP (2026 Edition)**.
- **Interactive Sensory Calibration Quiz: Identify 6 Alpine Rind & Paste Defects** (`ForumInteractivePost` pinned to `ArtifactVersion` v1 with leaderboard sessions from **Haruto Yamamoto** `98/100` and **Claire Dubois** `94/100`).

### Journey 6 — Personalized Digest & Zero-Login Reply-by-Email
![Personalized Digest Drawer with Embedding-Ranked ICF Brief](./images/readme/06-community-personalized-digest.png)

Clicking **Personalized Digest** opens the per-member relevance drawer powered by `CommunityEmbeddingPersonalizationService`, `UserInfoEngine.Instance` cadence persistence, and MJ `CommunicationEngine` dispatch with HMAC-SHA256 `Reply-To` tokens (`reply+<payload>.<sig>@<domain>`).

### Journey 7 — Chief of Staff AI Community Copilot
![Chief of Staff AI Community Executive Briefing](./images/readme/07-chief-of-staff-ai-community.png)

Because every ICF Space, Forum, Post, Canon Answer, and Ideation Proposal sits in MemberJunction's SQL Server database under unified RLS, **Claire Dubois** asks `@Chief of Staff` directly in `/app/chat`:

> *"Give me a concise executive briefing in markdown bullets of our International Cheese Federation (ICF) Community spaces: list our 3 ICF Community Spaces, summarize our Canon Verified starter-culture Q&A guidance (incubation temperature and acidity), and highlight our top Quadratic Ideation proposals for the 2027 World Cheese Congress. Do not modify any records."*

The Chief of Staff executes read-only `Get Records` / `Get Record` queries bounded by the active user's permissions and produces a cited executive brief with **zero mutations**.

---

## 3. Architecture & Row-Level Security (RLS)

```mermaid
flowchart LR
  UI["CommunityHubResource Angular UI"] --> GQL["MJAPI GraphQL RunView & Actions"]
  AI["Chief of Staff AI Agent"] --> GQL
  GQL --> RLS["RLS: Community Visible Forums & Visible Forum Posts"]
  RLS --> RAG["RecordAccessGrant, RecordHierarchyClosure & vwUserEffectivePrincipals"]
  RAG --> DB["SQL Server / PostgreSQL __mj_BizAppsCommunity & __mj_BizAppsCollaboration"]
  UI --> ART["MJ Artifacts Viewer Category A"]
```

### Multi-Persona Wire RLS Verification Matrix (`pnpm run test:integration:live`)

| Test | Persona | Role & Membership | Expected Wire Result |
|---|---|---|---|
| `R1` | **Claire Dubois** (`claire.dubois@morecheese.org`) | Team Owner across all 3 ICF Spaces | Sees all **7 Forums** and both confidential **Team-band Judges Council** posts (`Blind-Tasting Table 4`, `Tie-Breaker Weighting`). |
| `R2` | **Elena Rossi** (`elena.rossi@morecheese.org`) | `Space Participant` (`Shared` band in Spaces 1 & 2 ONLY) | Sees all `Shared` forums & posts; sees **0** confidential `Team`-band Judges Council posts. |
| `R3` | **Catarina Silva** (`catarina.silva@morecheese.org`) | `Space Participant` (0 `SpaceMember` rows) | Sees **0** private Guild/Council forums and **0** `Team`-band posts. |

> **Security Architecture Note (Slice 6A Native RLS)**: All Community Row-Level Security filters (`Community: Visible Forums`, `Community: Visible Forum Posts`, `Community: Visible Forum Post Children`, `Community: Visible Forum Interactive Sessions`, and `Community: Visible Forum Idea Allocations`) evaluate native `MJ: Entity Access Policies` backed by `__mj.RecordAccessGrant`, `__mj.RecordHierarchyClosure` (`Containment`), and `__mj.vwUserEffectivePrincipals` across both SQL Server and PostgreSQL (`RecordAccessModel = 'RecordGrant'`). The legacy SQL table-valued function was retired in `V202612081000`.

---

## 4. Quickstart & Live Verification Commands

```bash
# 1. Seed the idempotent ICF Community showcase dataset (safe to re-run)
pnpm run seed:showcase

# 2. Run the full live integration, wire RLS & live-LLM Chief of Staff suite
pnpm run test:integration:live

# 3. Refresh all 7 HiDPI (1440x900 @2x) marketing screenshots
pnpm run screenshots:refresh

# 4. Run full build, unit tests, static guards, Playwright + axe-core WCAG 2.1 AA suite
pnpm test
```
