---
name: refresh-readme-screenshots
description: Re-seed the self-contained More Cheese (International Cheese Federation) Community showcase dataset and capture HiDPI (1440x900 @2x) Playwright screenshots for README.md and docs/SHOWCASE_GUIDE.md with zero console errors.
---

# Refresh BizApps Community README & Showcase Screenshots

Use this skill whenever `CommunityHubResource`, Knowledge Stream, Q&A Canon Workbench, Quadratic Ideation Wallet, Living Co-Authoring / Playbooks, Personalized Digest Drawer, or Chief of Staff Community skill UI changes and you need crisp, public-safe More Cheese (ICF) screenshots.

## Prerequisites
- Running local `MJAPI` (default `http://localhost:4139`) with dev auth enabled (`MJ_DEV_AUTH_DEFAULT_EMAIL=claire.dubois@morecheese.org`).
- Running local `MJExplorer` (default `http://localhost:4207`) serving the compiled `@mj-biz-apps/community-ng` package.
- `playwright-cli` installed on `PATH` (or `PLAYWRIGHT_CLI_BIN` set).

## Step-by-Step Procedure
1. **Seed the idempotent ICF Community dataset**:
   ```bash
   pnpm run seed:showcase
   ```
   Seeds 3 ICF Community Spaces (`ICF Cheesemakers Forum`, `Master Affineur & Cave Science Guild`, `World Cheese Awards Judges Council` [Team band]), 7 Forums across all 6 `ForumType`s, 17 posts/replies including Living Thread Synthesis, 2 `Canon Verified` Q&A answers (`0.96` / `0.94`), 3 Quadratic Ideation proposals (`Cost = Votes^2`), Living Playbook, Live AMA, and Interactive Sensory Quiz.
2. **Run the live integration, multi-persona RLS & AI smoke suite**:
   ```bash
   pnpm run test:integration:live
   ```
   Verifies `L1`–`L3` live GraphQL/CRUD/math, `R1`–`R3` wire RLS (Claire Team Owner vs. Elena Shared Member vs. Catarina unaffiliated), and `AI1` live-LLM Chief of Staff grounding with `0` mutations.
3. **Capture all 7 HiDPI (`1440x900 @2x`) screenshots**:
   ```bash
   pnpm run screenshots:refresh
   ```
   Optional flags:
   - `--only 1,3,4` — recapture selected shots only.
   - `--skip-chat` — skip the live-LLM `/app/chat` Chief of Staff capture.
4. **Visually inspect EVERY PNG under `docs/images/readme/`**:
   - Confirm `0` console errors, `< 500 KB` file size, crisp HiDPI typography, zero `"undefined"` / raw UUID leaks, and public-safe **Claire Dubois** (`CD`) persona (zero proprietary emails or tenant branding).
5. **Verify public-cleanliness & repo guards before committing**:
   ```bash
   # Confirm zero internal/proprietary email domains or tenant names appear in public docs/scripts
   pnpm test
   ```
