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

// An override range such as '>=6.3.0-edge.4 <6.4.0' lets pnpm pick 6.3.0 GA for some @memberjunction
// packages and keep an edge build for others once GA exists. One exact version keeps a single MJ copy.
// check-mj-line.mjs accepts an exact in-line version and its --fix leaves it alone.
test("the '@memberjunction/*' override is the open line's exact mjVersion", () => {
  const lines = JSON.parse(readFileSync(join(ROOT, 'release-lines.json'), 'utf8')).lines;
  const open = Object.values(lines).find((l) => l.branch === 'next');
  assert.ok(open, 'release-lines.json has no line on next');
  const m = /^\s+'@memberjunction\/\*':\s*'([^']+)'/m.exec(workspaceYaml);
  assert.ok(m, "pnpm-workspace.yaml has no '@memberjunction/*' override");
  assert.equal(m[1], open.mjVersion);
});

// pnpm 10 does not match the '@memberjunction/*' override key as a pattern, so it pins nothing: the MJ peers of
// Collaboration's and Tasks' 7.0.0 packages ('>=6.3.0-edge.4 <6.4.0') that no workspace package provides were
// auto-installed at 6.3.0-edge.5, a second MJ version beside the pinned one. .pnpmfile.cjs enforces the pin; this test
// reads the result pnpm actually wrote.
test("pnpm-lock.yaml resolves every @memberjunction package to the '@memberjunction/*' pin", () => {
  const pinned = /^\s+'@memberjunction\/\*':\s*'([^']+)'/m.exec(workspaceYaml)?.[1];
  assert.ok(pinned, "pnpm-workspace.yaml has no '@memberjunction/*' override");
  const lock = readFileSync(join(ROOT, 'pnpm-lock.yaml'), 'utf8');
  const packagesBlock = /^packages:\n([\s\S]*?)^snapshots:/m.exec(lock);
  assert.ok(packagesBlock, 'pnpm-lock.yaml has no packages: block');
  // Lockstep packages carry MJ's major version; Skyway ('@memberjunction/skyway-*' 0.9.x) keeps its own line.
  const major = pinned.split('.')[0];
  const mj = [...packagesBlock[1].matchAll(/^ {2}'(@memberjunction\/[^@']+)@([^'(]+)':/gm)].filter(([, , v]) => v.split('.')[0] === major);
  assert.ok(mj.length > 0, 'pnpm-lock.yaml lists no @memberjunction package on the pinned major');
  assert.deepEqual(mj.filter(([, , v]) => v !== pinned).map(([, n, v]) => `${n}@${v}`), []);
});

test('no minimumReleaseAgeExclude entry names an MJ version the workspace does not pin', () => {
  const pinned = /^\s+'@memberjunction\/\*':\s*'([^']+)'/m.exec(workspaceYaml)?.[1];
  const stale = [...workspaceYaml.matchAll(/^\s+-\s*'(@memberjunction\/[^@']+)@([^']+)'/gm)].filter(([, , v]) => v !== pinned);
  assert.deepEqual(stale.map(([, n, v]) => `${n}@${v}`), []);
});
