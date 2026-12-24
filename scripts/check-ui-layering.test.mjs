import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  checkPackageUILayer,
  checkUILayering,
  findUILayerSourceViolations,
} from './check-ui-layering.mjs';

describe('check-ui-layering guard', () => {
  it('flags missing, invalid, or mismatched mjUILayer metadata', () => {
    const missing = checkPackageUILayer('packages/AngularWidgets/package.json', {}, 'widgets');
    assert.equal(missing.length, 1);
    assert.match(missing[0], /invalid or missing mjUILayer/);

    const wrong = checkPackageUILayer(
      'packages/AngularWidgets/package.json',
      { mjUILayer: 'surface' },
      'widgets',
    );
    assert.equal(wrong.length, 1);
    assert.match(wrong[0], /expected mjUILayer="widgets", found "surface"/);

    assert.deepEqual(
      checkPackageUILayer('packages/AngularWidgets/package.json', { mjUILayer: 'widgets' }, 'widgets'),
      [],
    );
  });

  it('flags @angular/router and Explorer imports/symbols in the widgets layer', () => {
    const violations = findUILayerSourceViolations(
      'packages/AngularWidgets/src/bad-widget.ts',
      `
      import { Router } from '@angular/router';
      import { NavigationService } from '@memberjunction/ng-shared';
      export class BadWidget extends BaseResourceComponent {}
      `,
      'widgets',
    );
    assert.equal(violations.length, 3);
    assert.ok(violations.some((v) => v.includes('@angular/router')));
    assert.ok(violations.some((v) => v.includes('@memberjunction/ng-shared')));
    assert.ok(violations.some((v) => v.includes('BaseResourceComponent')));
  });

  it('flags @angular/router and server-only imports in the surface layer', () => {
    const violations = findUILayerSourceViolations(
      'packages/Angular/src/lib/bad-surface.ts',
      `
      import { ActivatedRoute } from '@angular/router';
      import { ServeApp } from '@memberjunction/server';
      import PDFDocument from 'pdfkit';
      `,
      'surface',
    );
    assert.equal(violations.length, 3);
    assert.ok(violations.some((v) => v.includes('@angular/router')));
    assert.ok(violations.some((v) => v.includes('@memberjunction/server')));
    assert.ok(violations.some((v) => v.includes('pdfkit')));
  });

  it('verifies mjUILayer declarations and zero forbidden router/Explorer/server imports across the repo', () => {
    const violations = checkUILayering();
    assert.deepEqual(violations, []);
  });
});
