import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vitest/config';

const here = dirname(fileURLToPath(import.meta.url));

function firstExisting(candidates: string[]): string | null {
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

const uiPrimitivesAngularEntry = firstExisting([
  resolve(here, 'node_modules/@memberjunction/ui-primitives-core/dist/angular/index.js'),
  resolve(here, '../../node_modules/@memberjunction/ui-primitives-core/dist/angular/index.js'),
  resolve(here, '../../../../node_modules/@memberjunction/ui-primitives-core/dist/angular/index.js'),
  resolve(here, '../../../MJ/packages/UI/primitives-core/dist/angular/index.js'),
  resolve(here, '../../../../MJ/packages/UI/primitives-core/dist/angular/index.js'),
]);

const uiPrimitivesRootEntry = firstExisting([
  resolve(here, 'node_modules/@memberjunction/ui-primitives-core/dist/index.js'),
  resolve(here, '../../node_modules/@memberjunction/ui-primitives-core/dist/index.js'),
  resolve(here, '../../../../node_modules/@memberjunction/ui-primitives-core/dist/index.js'),
  resolve(here, '../../../MJ/packages/UI/primitives-core/dist/index.js'),
  resolve(here, '../../../../MJ/packages/UI/primitives-core/dist/index.js'),
]);

const uiPrimitivesCoreEntry = firstExisting([
  resolve(here, 'node_modules/@memberjunction/ui-primitives-core/dist/core/index.js'),
  resolve(here, '../../node_modules/@memberjunction/ui-primitives-core/dist/core/index.js'),
  resolve(here, '../../../../node_modules/@memberjunction/ui-primitives-core/dist/core/index.js'),
  resolve(here, '../../../MJ/packages/UI/primitives-core/dist/core/index.js'),
  resolve(here, '../../../../MJ/packages/UI/primitives-core/dist/core/index.js'),
]);

const uiPrimitivesComponentSpecEntry = firstExisting([
  resolve(here, 'node_modules/@memberjunction/ui-primitives-core/dist/component-spec/index.js'),
  resolve(here, '../../node_modules/@memberjunction/ui-primitives-core/dist/component-spec/index.js'),
  resolve(here, '../../../../node_modules/@memberjunction/ui-primitives-core/dist/component-spec/index.js'),
  resolve(here, '../../../MJ/packages/UI/primitives-core/dist/component-spec/index.js'),
  resolve(here, '../../../../MJ/packages/UI/primitives-core/dist/component-spec/index.js'),
]);

/**
 * Inlines Angular external `templateUrl` and `styleUrl` references during Vitest JIT compilation
 * so standalone `.component.ts` components compile directly from their real `.html` and `.css` files.
 */
function inlineAngularComponentResourcesPlugin(): Plugin {
  return {
    name: 'mj-inline-angular-component-resources',
    enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('.component.ts')) {
        return null;
      }

      let transformed = code;
      const dir = dirname(id);

      transformed = transformed.replace(
        /templateUrl\s*:\s*['"]([^'"]+)['"]/g,
        (_match, relativePath: string) => {
          const fullPath = resolve(dir, relativePath);
          if (!existsSync(fullPath)) {
            return _match;
          }
          const html = readFileSync(fullPath, 'utf8');
          return `template: ${JSON.stringify(html)}`;
        },
      );

      transformed = transformed.replace(
        /styleUrl\s*:\s*['"]([^'"]+)['"]/g,
        (_match, relativePath: string) => {
          const fullPath = resolve(dir, relativePath);
          if (!existsSync(fullPath)) {
            return _match;
          }
          const css = readFileSync(fullPath, 'utf8');
          return `styles: [${JSON.stringify(css)}]`;
        },
      );

      if (transformed === code) {
        return null;
      }
      return { code: transformed, map: null };
    },
  };
}

const alias: Array<{ find: RegExp; replacement: string }> = [];
if (uiPrimitivesAngularEntry) {
  alias.push({ find: /^@memberjunction\/ui-primitives-core\/angular$/, replacement: uiPrimitivesAngularEntry });
}
if (uiPrimitivesCoreEntry) {
  alias.push({ find: /^@memberjunction\/ui-primitives-core\/core$/, replacement: uiPrimitivesCoreEntry });
}
if (uiPrimitivesComponentSpecEntry) {
  alias.push({ find: /^@memberjunction\/ui-primitives-core\/component-spec$/, replacement: uiPrimitivesComponentSpecEntry });
}
if (uiPrimitivesRootEntry) {
  alias.push({ find: /^@memberjunction\/ui-primitives-core$/, replacement: uiPrimitivesRootEntry });
}

export default defineConfig({
  plugins: [inlineAngularComponentResourcesPlugin()],
  resolve: {
    dedupe: [
      '@angular/core',
      '@angular/common',
      '@angular/compiler',
      '@angular/forms',
      '@angular/platform-browser',
      '@angular/platform-browser-dynamic',
      '@memberjunction/core',
      '@memberjunction/global',
      '@memberjunction/ng-ui-components',
      '@memberjunction/ui-primitives-core',
      'rxjs',
    ],
    alias,
  },
  test: {
    environment: 'jsdom',
    include: ['src/lib/**/*.spec.ts', 'src/client-bootstrap.test.ts', 'src/community-dashboard-widgets.test.ts'],
    server: {
      deps: {
        inline: [
          /@memberjunction\/ng-/,
          /@memberjunction\/ui-primitives-core/,
          /@mj-biz-apps\//,
          /@angular\//,
        ],
      },
    },
  },
});
