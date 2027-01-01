import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  checkRawButtons,
  findRawButtonViolationsInTemplate,
  findRawButtonViolationsInTs,
} from './check-raw-buttons.mjs';

describe('check-raw-buttons guard', () => {
  it('flags raw <button> elements missing mjButton in HTML templates', () => {
    const html = `
      <div>
        <button type="button" (click)="save()">Save</button>
        <button mjButton Variant="primary" type="button">OK</button>
        <!-- <button type="button">Commented out</button> -->
      </div>
    `;
    const violations = findRawButtonViolationsInTemplate(html, 'sample.component.html');
    assert.equal(violations.length, 1);
    assert.match(violations[0], /sample\.component\.html:3:/);
  });

  it('flags raw <button> inside @Component inline templates and referenced const fragments', () => {
    const source = `
      const HEADER = \`<button type="button" aria-label="Refresh">R</button>\`;
      function buildIframeHtml() {
        return \`<html><body><button onclick="pick()">A</button></body></html>\`;
      }
      @Component({
        standalone: true,
        selector: 'test-comp',
        template: \`\${HEADER}<button mjButton Variant="flat" type="button">Valid</button><button type="button">Bad</button>\`,
      })
      export class TestComp {}
    `;
    const violations = findRawButtonViolationsInTs(source, 'test.component.ts');
    assert.equal(violations.length, 2);
    assert.ok(violations.some((v) => v.includes('test.component.ts:9:')));
    assert.ok(violations.some((v) => v.includes('test.component.ts:2:') && v.includes('Refresh')));
  });

  it('passes with zero violations across packages/Angular/src and packages/AngularWidgets/src', () => {
    const problems = checkRawButtons();
    assert.deepEqual(problems, []);
  });
});
