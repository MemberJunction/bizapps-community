// The release gates' own tests must run on every PR into `next`, not first during a release.
// build.yml (from the reference) runs them before its install, but it needs a committed lockfile;
// until then repo-checks.yml runs them. Whichever workflow does, this test fails if none does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WORKFLOWS = join(dirname(fileURLToPath(import.meta.url)), '..', '.github', 'workflows');

const GUARD_COMMANDS = [
  'node --test .github/scripts/__tests__/*.spec.mjs',
  './.github/scripts/validate-package-repository.sh',
  './.github/scripts/validate-package-files.sh',
  './.github/scripts/__tests__/validate-package-lock-case.test.sh',
  './.github/scripts/__tests__/check-bump-level.test.sh',
];

function runsOnPullRequestsIntoNext(yaml) {
  const trigger = /^ {2}pull_request:\n((?: {4,}[^\n]*\n)+)/m.exec(yaml);
  return trigger !== null && /branches:\s*\[[^\]]*\bnext\b[^\]]*\]/.test(trigger[1]);
}

test('every release-gate test runs in a workflow triggered by PRs into next', () => {
  const workflows = readdirSync(WORKFLOWS)
    .filter((name) => name.endsWith('.yml'))
    .map((name) => ({ name, yaml: readFileSync(join(WORKFLOWS, name), 'utf8') }))
    .filter(({ yaml }) => runsOnPullRequestsIntoNext(yaml));
  for (const command of GUARD_COMMANDS) {
    const runner = workflows.find(({ yaml }) => yaml.includes(command));
    assert.ok(runner, `no workflow on PRs into next runs: ${command}`);
  }
});
