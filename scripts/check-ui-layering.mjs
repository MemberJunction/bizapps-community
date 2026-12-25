// Enforces MemberJunction v6.3+ `mjUILayer` declarations and strict UI package boundaries:
//   - Every non-test package declares a valid `mjUILayer` (`runtime` | `widgets` | `surface` | `shell`).
//   - Zero `@angular/router` imports across `packages/Angular/src` and `packages/AngularWidgets/src`.
//   - `packages/AngularWidgets/src` (`widgets` / L1-L2) has zero Explorer or server-only imports.
//   - `packages/Angular/src` (`surface` / L3) has zero server-only imports.
//
//   node scripts/check-ui-layering.mjs
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const VALID_UI_LAYERS = new Set(['runtime', 'widgets', 'surface', 'shell']);
const EXPECTED_LAYERS = {
  'packages/Core/package.json': 'runtime',
  'packages/Entities/package.json': 'runtime',
  'packages/EngineBase/package.json': 'runtime',
  'packages/CoreEntitiesServer/package.json': 'runtime',
  'packages/Actions/package.json': 'runtime',
  'packages/Server/package.json': 'runtime',
  'packages/AngularWidgets/package.json': 'widgets',
  'packages/Angular/package.json': 'surface',
};

const SKIPPED_DIRS = new Set(['node_modules', 'dist', '.turbo', 'generated']);

const WIDGETS_FORBIDDEN_IMPORTS = [
  '@angular/router',
  '@memberjunction/ng-shared',
  '@memberjunction/ng-base-application',
  '@memberjunction/ng-explorer',
  '@memberjunction/ng-explorer-core',
  '@memberjunction/server',
  '@mj-biz-apps/community-server',
  '@mj-biz-apps/community-actions',
  '@memberjunction/actions',
  'BaseResourceComponent',
  'BaseFormComponent',
];

const SURFACE_FORBIDDEN_IMPORTS = [
  '@angular/router',
  '@memberjunction/server',
  '@mj-biz-apps/community-server',
  '@mj-biz-apps/community-actions',
  '@memberjunction/actions',
  'pdfkit',
];

function walkTs(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (SKIPPED_DIRS.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      walkTs(full, out);
    } else if (name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.spec.ts')) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Validates a single package.json object's `mjUILayer` field against its expected layer.
 */
export function checkPackageUILayer(pkgPath, pkg, expected) {
  const violations = [];
  if (!VALID_UI_LAYERS.has(pkg?.mjUILayer)) {
    violations.push(`${pkgPath}: invalid or missing mjUILayer (${String(pkg?.mjUILayer)})`);
  } else if (pkg.mjUILayer !== expected) {
    violations.push(`${pkgPath}: expected mjUILayer="${expected}", found "${pkg.mjUILayer}"`);
  }
  return violations;
}

/**
 * Scans a TypeScript source string for forbidden imports/symbols for the given UI layer (`widgets` | `surface`).
 */
export function findUILayerSourceViolations(file, src, layer) {
  const violations = [];
  const forbidden = layer === 'widgets' ? WIDGETS_FORBIDDEN_IMPORTS : SURFACE_FORBIDDEN_IMPORTS;
  for (const token of forbidden) {
    if (src.includes(`'${token}`) || src.includes(`"${token}`)) {
      violations.push(`${file}: forbidden ${layer}-layer import "${token}"`);
    } else if (layer === 'widgets' && token.startsWith('Base') && new RegExp(`\\b${token}\\b`).test(src)) {
      violations.push(`${file}: forbidden Explorer base symbol "${token}"`);
    }
  }
  return violations;
}

export function checkUILayering() {
  const violations = [];

  for (const [pkgPath, expected] of Object.entries(EXPECTED_LAYERS)) {
    if (!existsSync(pkgPath)) {
      violations.push(`${pkgPath}: missing package.json`);
      continue;
    }
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
    violations.push(...checkPackageUILayer(pkgPath, pkg, expected));
  }

  for (const file of walkTs('packages/AngularWidgets/src')) {
    const src = readFileSync(file, 'utf8');
    violations.push(...findUILayerSourceViolations(file, src, 'widgets'));
  }

  for (const file of walkTs('packages/Angular/src')) {
    const src = readFileSync(file, 'utf8');
    violations.push(...findUILayerSourceViolations(file, src, 'surface'));
  }

  return violations;
}

if (process.argv[1] && process.argv[1].endsWith('check-ui-layering.mjs')) {
  const problems = checkUILayering();
  if (problems.length > 0) {
    for (const p of problems) console.error(p);
    console.error(`${problems.length} UI layering violation(s) found.`);
    process.exit(1);
  }
  console.log('All mjUILayer declarations and L0-L3 boundary guards passed.');
}
