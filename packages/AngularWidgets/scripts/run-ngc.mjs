#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG_DIR = resolve(HERE, '..');

function resolveNgcExecutable() {
  const candidates = [
    join(PKG_DIR, 'node_modules', '.bin', 'ngc'),
    join(PKG_DIR, '..', 'Angular', 'node_modules', '.bin', 'ngc'),
    join(PKG_DIR, '..', '..', 'node_modules', '.bin', 'ngc'),
    join(PKG_DIR, '..', '..', '..', 'node_modules', '.bin', 'ngc'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return 'ngc';
}

function buildFallbackPaths() {
  const deps = [
    '@angular/platform-browser',
    '@memberjunction/ng-ui-components',
  ];
  const fallbackPaths = {};
  for (const dep of deps) {
    const localPkg = join(PKG_DIR, 'node_modules', dep);
    const rootPkg = join(PKG_DIR, '..', '..', 'node_modules', dep);
    const megaRootPkg = join(PKG_DIR, '..', '..', '..', 'node_modules', dep);
    if (existsSync(localPkg) || existsSync(rootPkg) || existsSync(megaRootPkg)) {
      continue;
    }
    const siblingPkg = join(PKG_DIR, '..', 'Angular', 'node_modules', dep);
    if (existsSync(siblingPkg)) {
      fallbackPaths[dep] = [siblingPkg];
    }
  }
  return fallbackPaths;
}

const ngcBin = resolveNgcExecutable();
const fallbackPaths = buildFallbackPaths();
let tsconfigArg = 'tsconfig.json';
let tempTsconfigPath = null;

if (Object.keys(fallbackPaths).length > 0) {
  tempTsconfigPath = join(PKG_DIR, '.tsconfig.ngc-fallback.json');
  writeFileSync(
    tempTsconfigPath,
    JSON.stringify(
      {
        extends: './tsconfig.json',
        compilerOptions: {
          paths: fallbackPaths,
        },
      },
      null,
      2,
    ),
    'utf8',
  );
  tsconfigArg = tempTsconfigPath;
}

let ngcStatus = 1;
try {
  const ngcRes = spawnSync(ngcBin, ['-p', tsconfigArg], {
    cwd: PKG_DIR,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  ngcStatus = ngcRes.status ?? 1;
} finally {
  if (tempTsconfigPath && existsSync(tempTsconfigPath)) {
    unlinkSync(tempTsconfigPath);
  }
}

if (ngcStatus !== 0) {
  process.exit(ngcStatus);
}

const copyRes = spawnSync(process.execPath, [join(HERE, 'copy-assets.mjs')], {
  cwd: PKG_DIR,
  stdio: 'inherit',
});
process.exit(copyRes.status ?? 1);
