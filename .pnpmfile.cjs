// Enforces pnpm-workspace.yaml's '@memberjunction/*' override on every package pnpm resolves.
//
// pnpm 10.33.0 does not match the '@memberjunction/*' key as a pattern: it pins nothing (an exact name such as
// '@memberjunction/ai-prompts' does work). Collaboration's and Tasks' 7.0.0 packages declare MJ as peers
// '>=6.3.0-edge.4 <6.4.0'. The peers no workspace package provides are auto-installed (autoInstallPeers) at the newest
// version in range; once 6.3.0-edge.5 was published, a clean resolution put 136 MJ packages in both edge.4 and edge.5.
// The pin exists to keep one MJ version, so this hook rewrites every MJ dependency and peer to it.
//
// Only MJ's lockstep packages are pinned: a dependency whose declared range starts at MJ's major version. Some packages in
// the scope keep their own version line (Skyway: '@memberjunction/skyway-core' '^0.9.0') and are left alone.
//
// The pin stays in pnpm-workspace.yaml (check-mj-line.mjs reads and --fix rewrites it there); this file only applies it.
// Only published (lockfile) installs read this file: next mode installs in a generated parent workspace that has its own
// root. scripts/workspace-settings.test.mjs checks the lockfile has one MJ version.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MJ_SCOPE = '@memberjunction/';
const PIN_LINE = /^\s+'@memberjunction\/\*':\s*'([^']+)'/m;

function readMjPin() {
  const workspaceFile = path.join(__dirname, 'pnpm-workspace.yaml');
  const pin = PIN_LINE.exec(fs.readFileSync(workspaceFile, 'utf8'))?.[1];
  if (!pin) throw new Error(`.pnpmfile.cjs: ${workspaceFile} has no '@memberjunction/*' override to enforce`);
  return pin;
}

const MJ_PIN = readMjPin();
const MJ_MAJOR = MJ_PIN.split('.')[0];

/** The major version a range starts at: '>=6.3.0-edge.4 <6.4.0' → '6', '^0.9.0' → '0'; undefined for 'workspace:*' etc. */
function firstMajor(range) {
  return /(\d+)\./.exec(String(range))?.[1];
}

function pinMj(deps) {
  for (const [name, range] of Object.entries(deps ?? {})) {
    if (name.startsWith(MJ_SCOPE) && firstMajor(range) === MJ_MAJOR) deps[name] = MJ_PIN;
  }
}

module.exports = {
  hooks: {
    readPackage(pkg) {
      pinMj(pkg.dependencies);
      pinMj(pkg.optionalDependencies);
      pinMj(pkg.peerDependencies);
      return pkg;
    },
  },
};
