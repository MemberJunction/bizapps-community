# Publishing Setup — bizapps-community

This repo publishes the eight `@mj-biz-apps/community-*` packages to npm with the open-app release
pipeline shared across the BizApps repos. The release workflows and their scripts are copied
byte-for-byte from **bizapps-tasks** (`next` at `4bad1c9dbd9e4a6d099a0e1d2cdc1dfaac718fc4`) and must
stay identical; checks specific to this repo live in `.github/workflows/repo-checks.yml`. Nothing
in the copied files is specific to this repo, so a re-sync is a diff against that commit.

## Branch model

This repo follows release lines (`guides/RELEASE_LINES.md`):

```
feature ──PR──▶ next ──(App opens Version Packages PR)──▶ main ──(publish.yml)──▶ npm
```

bizapps-community has one line, `6.3`, which releases directly from `next` through `main`
(`release-lines.json`; see "Publishing directly from `next`" in `guides/RELEASE_LINES.md`). There
is no `lts/*` branch yet, so the backport and `releasesThrough: branch` paths below are unused
until a line is cut.

- `next` is built on MJ Edge and **never versions or publishes**, except through a line whose
  `branch` is `"next"` (here `6.3`): then a push to `next` makes `version.yml` open the Version
  Packages PR (`changeset-release/main` → `main`), and merging it publishes from `main`. `next`
  itself still publishes nothing. PRs land there first, with a changeset (`pnpm run change`). A migration or `metadata/` change needs at least a **`minor`**
  changeset (`migration changeset` check).
- A `backport lts/X.Y` label on the PR into `next` makes `backport.yml` open the cherry-pick PR
  into that line once it merges. The changeset travels with it.
- Every push to a line runs `version.yml`, which refreshes that line's **Version Packages PR**,
  opened by the `blue-cypress-ci-bot` App. It runs `pnpm run version:prepare`: `changeset
  version`, the `mj-app.json` version and MJ range sync (`ci/sync-mj-app-version.mjs`), and a
  lockfile refresh.
  - The newest line (`releasesThrough: main` in `release-lines.json`): `changeset-release/main`
    → `main`. Publishes as `latest`; afterwards the App opens and merges a
    `release-back-merge/vX.Y.Z` PR into the line.
  - An older line (`releasesThrough: branch`): `changeset-release/lts/X.Y` → `lts/X.Y`.
    Publishes under the dist-tag `lts-X.Y`; no back-merge.
- **Merging that PR is the release** (`Cut the Release` dispatch, `line` input empty for the
  newest line). `release-readiness.yml` gates it (`rr:` checks: no pending changesets, bump
  level, metadata shipped, Postgres counterparts, release base current, migration immutability,
  packages on npm). `publish.yml` publishes over npm OIDC under the line's dist-tag, tags
  `vX.Y.Z`, checks the dist-tag, and opens a PR into `next` removing the changesets it released.
- There is no hand-opened PR into `main`, and nothing commits to `main` directly.

## npm authentication — OIDC (no NPM_TOKEN secret)

`publish.yml` declares `id-token: write`; npm verifies the GitHub Actions OIDC identity at publish
time. Each package's **Settings → Trusted Publisher** on npmjs.com must name
`MemberJunction/bizapps-community` and the `publish.yml` workflow.

## First publish — adding a new package

CI cannot publish a package that npm has never seen: a trusted publisher can only be attached to
a package that already exists, and creating one needs an interactive 2FA prompt. So a new package
is set up by hand, once, by someone with publish rights on its npm scope — on the PR that adds
it, not during the release.

The `new package seeded` check (`new-package-gate.yml`) blocks a PR into `next` that adds a
publishable package until that package carries a **seed version published through this repo's
`publish.yml`**. Existing on npm is not enough: a hand-made placeholder exists but proves nothing
about whether the trusted publisher is attached. The seed's public provenance attestation does,
because it can only be produced by a publish that went through it.

From a checkout of this repo, with npm 11.15 or newer (`npm install -g npm@^11.15.0`), `npm login`
(2FA on) and `gh auth login`:

```sh
.github/scripts/seed-new-npm-package.sh @mj-biz-apps/new-thing [@mj-biz-apps/other-thing ...]
```

For each package it creates the placeholder if one is missing, attaches the trusted publisher,
dispatches the seed and waits up to 10 minutes for the attestation. It checks live state before
every step, so it is safe to re-run. Then re-run the failed `new package seeded` job on the PR.

What it does, if you would rather do it by hand:

1. `npx -y setup-npm-trusted-publish <package>` — creates the package with a placeholder version.
2. `npm trust github <package> --file publish.yml --repo MemberJunction/bizapps-community --allow-publish -y`
   — attaches the trusted publisher (one 2FA prompt; no GitHub environment is used).
3. `gh workflow run publish.yml --ref next -f seed_package=<package> -f confirm_seed_package=<package>`
   — runs only the `seed-package` job, which publishes `0.0.1-seed.1` under the `seed` dist-tag
   (never `latest`). Nothing is built and no changeset is consumed. It succeeds only if step 2
   worked, and it refuses to run from any branch but `next` or `main`.

The release-side checks (`rr: packages on npm`, and the same step in `publish.yml`) still run and
still only ask whether every package exists; they are the backstop, not the proof.

## Org setup

- The `blue-cypress-ci-bot` App is installed on this repo, and the org `APP_CLIENT_ID` variable
  and `APP_PRIVATE_KEY` secret reach it.
- Rulesets, as `ci/protect.mjs` (bizapps-contact-center) builds them: `main` takes two, because a
  bypass applies to every rule in its ruleset and the release must skip the review but never the
  checks.
  - `protect-next`: PR required, one approval, the four door checks, strict.
  - `protect-main`: the review rule only (one approval). The App bypasses it for pull requests
    only, so `release.yml` can merge the Version Packages PR.
  - `protect-main-checks`: the seven `rr:` checks plus `build`, deletion and non-fast-forward. The
    App has no bypass here; the repository admin role keeps its pull-request bypass for a stuck
    check.
  - `protect-lts` on `lts/*`: PR required, one approval, code-owner review, the `lines:` checks,
    the door checks and `build`; App bypass for pull requests only, for the back-merge and an
    older line's release PR.

  `lines: mj pin` is skipped on PRs into `next` (`release-lines-gates.yml`: `base_ref != 'next'`),
  so with no `lts/*` branch the Version Packages PR into `main` is the only place it runs.
  `ci/protect.mjs` does not make it required on `main`; add it to `protect-main-checks` if it
  must block the release.

## Notes

- `migrations/` holds a `B`-prefixed Flyway baseline; the filename and changeset checks match the
  `V…` files added after it.
- Every new `migrations/*.sql` needs a `migrations-pg/` counterpart
  (`pnpm run mj:migrate:convert`). A PR without one gets a warning; `rr: pg counterparts` fails
  the release until it exists.
