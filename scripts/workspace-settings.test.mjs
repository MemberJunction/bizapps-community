// Guards the pnpm settings the release pipeline relies on.
//
// 1. pnpm 10 ignores pnpm-workspace.yaml's `overrides:` as soon as package.json has a `pnpm.overrides`
//    block: only the package.json keys reach the lockfile. The pipeline edits the workspace file
//    (`check-mj-line.mjs --fix` rewrites its `@memberjunction/*` override), so a `pnpm` key in
//    package.json would silently drop the MJ pin. Settings live in pnpm-workspace.yaml only.
// 2. The release gates (seed, new-package gate, repository/files validation) look at packages/* one
//    level deep. A workspace glob that reaches deeper, or names a folder with no package.json, lets a
//    package join the workspace without passing them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const rootPackage = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const workspaceYaml = readFileSync(join(ROOT, 'pnpm-workspace.yaml'), 'utf8');

function workspaceGlobs(yaml) {
  const block = /^packages:\n((?:[ \t]+-[^\n]*\n)+)/m.exec(yaml);
  assert.ok(block, 'pnpm-workspace.yaml must have a packages: list');
  return block[1]
    .split('\n')
    .map((line) => line.replace(/^\s*-\s*/, '').replace(/^['"]|['"]$/g, '').trim())
    .filter(Boolean);
}

test('root package.json has no "pnpm" key (pnpm 10 would ignore the workspace overrides)', () => {
  assert.equal(Object.hasOwn(rootPackage, 'pnpm'), false, 'move every pnpm setting to pnpm-workspace.yaml');
});

test('pnpm-workspace.yaml keeps the MJ override and does not claim pnpm 10 reads both places', () => {
  assert.match(workspaceYaml, /^\s+'@memberjunction\/\*':/m);
  assert.doesNotMatch(workspaceYaml, /pnpm 10 reads both/);
});

test('workspace globs are packages/* only, and every member has a package.json', () => {
  assert.deepEqual(workspaceGlobs(workspaceYaml), ['packages/*']);
  const members = readdirSync(join(ROOT, 'packages'), { withFileTypes: true }).filter((d) => d.isDirectory());
  assert.ok(members.length > 0);
  for (const dir of members) {
    assert.ok(existsSync(join(ROOT, 'packages', dir.name, 'package.json')), `packages/${dir.name} has no package.json`);
  }
});
