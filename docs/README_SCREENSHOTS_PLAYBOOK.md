# BizApps Community — README & Showcase Screenshots Playbook

This playbook documents how to reproducibly refresh the public **More Cheese (International Cheese Federation)** showcase dataset and all 7 HiDPI (`1440x900 @2x`) screenshots embedded in [`README.md`](../README.md) and [`docs/SHOWCASE_GUIDE.md`](SHOWCASE_GUIDE.md).

## Shot Manifest (`docs/images/readme/`)

| # | File | Surface | What It Proves |
|---|---|---|---|
| 1 | `01-community-knowledge-stream.png` | `/app/community` (`Feed` tab) | 3-column Knowledge Stream with ICF Spaces, Official Topic Tags, Cave Aging/AMA/Q&A stream, and live Ask-First deflection rail. |
| 2 | `02-community-thread-synthesis.png` | `/app/community` (Thread Detail Drawer) | Slide-over thread view showing Living Thread Synthesis (`SummaryMarkdown`), inline `[n]` peer citations, and 1-click Working Space graduation. |
| 3 | `03-community-qa-canon.png` | `/app/community` (`Q&A` tab) | Epistemic Q&A Canon Workbench with `Canon Verified` (`0.96` / `0.94`) Starter-Culture & Washed-Rind answers. |
| 4 | `04-community-quadratic-ideation.png` | `/app/community` (`Ideas` tab) | `2027 World Cheese Congress` 100-point Quadratic Ideation Wallet (`Cost = Votes^2`) with real member allocations. |
| 5 | `05-community-playbooks-interactive.png` | `/app/community` (`Playbooks` tab) | Living Raw-Milk Cold-Chain SOPs and Interactive Sensory Calibration Quiz (`ForumInteractivePost`). |
| 6 | `06-community-personalized-digest.png` | `/app/community` (Digest Drawer) | Per-member embedding-ranked Personalized Digest preview with cadence controls and HMAC Reply-by-Email. |
| 7 | `07-chief-of-staff-ai-community.png` | `/app/chat` (`@Chief of Staff`) | Live-LLM executive briefing grounded in ICF Spaces, Canon Verified starter-culture guidance, and top Congress proposals (`0` DB mutations). |

## Reproduction Commands

```bash
# 1. Seed idempotent ICF Community data
pnpm run seed:showcase

# 2. Verify live CRUD, multi-persona GraphQL wire RLS & live-LLM Chief of Staff
pnpm run test:integration:live

# 3. Capture all 7 HiDPI screenshots (logged in as Claire Dubois, claire.dubois@morecheese.org)
pnpm run screenshots:refresh

# Optional: recapture specific shots or skip live LLM chat
pnpm run screenshots:refresh -- --only 1,2,3
pnpm run screenshots:refresh -- --skip-chat
```

## Quality Checklist Before Committing
- Every PNG inspected visually (`1440x900 @2x`, `< 500 KB`, `0` console errors).
- Presenter avatar shows public-safe **Claire Dubois** (`CD`, `claire.dubois@morecheese.org`).
- Zero proprietary names, internal URLs, raw UUIDs, or `"undefined"` placeholders.
- `pnpm test` passes (including `check-downstream-names.mjs`, `check-type-safety.mjs`, and `docs-rubric-contract.spec.ts`).
