// @vitest-environment jsdom
import '@angular/compiler';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Component, Input, provideZonelessChangeDetection } from '@angular/core';
import { TestBed, getTestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { DomSanitizer } from '@angular/platform-browser';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { UserInfo } from '@memberjunction/core';
import type { CommunityArtifactViewerRequest, ResolvedCommunityArtifactMetadata } from './community-artifact-viewer.ts';
import { CommunityArtifactViewerComponent } from './community-artifact-viewer.component.ts';
import type { LivingDocItemInput } from './community-hub-workbench.ts';
import { LivingCoAuthoringComponent } from './living-co-authoring.component.ts';

const here = dirname(fileURLToPath(import.meta.url));
const RAW_COLOR_PATTERN = new RegExp('#[0-9a-fA-F]{3,8}\\b|\\b(?:rg' + 'ba?|hs' + 'la?)\\(', 'g');

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

@Component({
  standalone: true,
  selector: 'mjc-community-artifact-viewer',
  template: '<div class="stub-artifact-viewer" [attr.data-mode]="mode">{{ request?.title }}</div>',
})
class StubCommunityArtifactViewerComponent {
  @Input() public mode = 'inline';
  @Input() public request: CommunityArtifactViewerRequest | null = null;
  @Input() public preloadedMetadata: ResolvedCommunityArtifactMetadata | null = null;
  @Input() public currentUser: UserInfo | null = null;
}

beforeAll(() => {
  try {
    getTestBed().initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
  } catch {
    // Environment already initialized in worker
  }
});

afterEach(() => {
  TestBed.resetTestingModule();
  document.body.innerHTML = '';
});

function createSeededLivingDocs(): LivingDocItemInput[] {
  return [
    {
      id: 'doc-uuid-1',
      title: 'Partner Webhook Rollover Playbook',
      bodyMarkdown: '### Runbook\nRotate signing secrets with a **24h dual-key overlap**.',
      postTypeCode: 'collaborative-doc',
      isArtifactPost: true,
      artifactId: 'art-uuid-1',
    },
    {
      id: 'doc-uuid-2',
      title: 'Quarterly Guild Readiness Check-In Form',
      bodyMarkdown: 'Collect structured cohort readiness signals and blocker counts.',
      postTypeCode: 'collaborative-sheet',
    },
    {
      id: 'doc-uuid-3',
      title: 'Platform Trivia Interactive Mini-App',
      bodyMarkdown: 'Interactive knowledge check executed inside an isolated sandbox.',
      postTypeCode: 'interactive-experience',
      experienceKind: 'Micro-App',
    },
  ];
}

describe('LivingCoAuthoringComponent', () => {
  function configureTestingModule(): void {
    TestBed.configureTestingModule({
      imports: [LivingCoAuthoringComponent],
      providers: [provideZonelessChangeDetection()],
    }).overrideComponent(LivingCoAuthoringComponent, {
      remove: { imports: [CommunityArtifactViewerComponent] },
      add: { imports: [StubCommunityArtifactViewerComponent] },
    });
  }

  it('renders frameless page/hero wrappers and composes mj-card, mj-metric, mj-row, and mj-badge primitives', async () => {
    configureTestingModule();
    await TestBed.compileComponents();

    const fixture = TestBed.createComponent(LivingCoAuthoringComponent);
    const component = fixture.componentInstance;
    component.items = createSeededLivingDocs();
    component.selectedDocId = 'doc-uuid-1';
    component.editingDocMarkdown = 'Updated notes';
    await fixture.whenStable();
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;

    const outerSurface = root.querySelector('mj-surface.mjc-living-workbench-surface') as HTMLElement | null;
    expect(outerSurface).not.toBeNull();
    expect(outerSurface?.classList.contains('mj-surface-bare')).toBe(true);
    expect(outerSurface?.classList.contains('mj-surface-frameless')).toBe(true);
    expect(outerSurface?.style.getPropertyValue('--_mj-surface-explicit-padding')).toBe('var(--mj-space-0)');

    const controlsSurface = root.querySelector('mj-surface.mjc-living-hero__controls');
    expect(controlsSurface).not.toBeNull();
    expect(controlsSurface?.classList.contains('mj-surface-bare')).toBe(true);
    expect(controlsSurface?.classList.contains('mj-surface-frameless')).toBe(true);

    expect(root.querySelector('mj-card.mjc-calc-card')).not.toBeNull();
    expect(root.querySelector('mj-surface.mjc-calc-output')).not.toBeNull();
    const specMetric = root.querySelector('mj-metric.mjc-calc-output__spec .mj-metric-value');
    expect(specMetric?.textContent?.trim()).toBeTruthy();

    const rows = root.querySelectorAll('mj-row.mjc-living-list-item');
    expect(rows.length).toBe(3);
    expect(rows[0]?.getAttribute('role')).toBe('option');
    expect(rows[0]?.getAttribute('aria-selected')).toBe('true');

    expect(root.querySelector('mj-card.mjc-living-card')).not.toBeNull();
    expect(root.querySelectorAll('mj-badge').length).toBeGreaterThanOrEqual(6);

    const excerpts = Array.from(root.querySelectorAll('.mjc-living-list-item__excerpt')).map((el) => el.textContent ?? '');
    for (const excerpt of excerpts) {
      expect(excerpt).not.toMatch(/(^|\n)\s{0,3}#{1,6}\s/);
      expect(excerpt).not.toMatch(/\*\*[^*]+\*\*/);
    }
  });

  it('renders interactive mini-app sandbox note inside mj-row and preserves allow-scripts iframe isolation', async () => {
    configureTestingModule();
    await TestBed.compileComponents();

    const sanitizer = TestBed.inject(DomSanitizer);
    const fixture = TestBed.createComponent(LivingCoAuthoringComponent);
    const component = fixture.componentInstance;
    component.items = createSeededLivingDocs();
    component.selectedDocId = 'doc-uuid-3';
    component.sandboxedMiniAppSrcdoc = sanitizer.bypassSecurityTrustHtml('<p id="ok">Ready</p>');
    await fixture.whenStable();
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('mj-row.mjc-living-sandbox-note')).not.toBeNull();
    const iframe = root.querySelector('#mjc-interactive-miniapp-frame');
    expect(iframe?.getAttribute('sandbox')).toBe('allow-scripts');
  });

  it('handles empty list, empty filtered card with mj-icon, zero-submission count, and long-text edge cases', async () => {
    configureTestingModule();
    await TestBed.compileComponents();

    const fixture = TestBed.createComponent(LivingCoAuthoringComponent);
    const component = fixture.componentInstance;
    component.items = [];
    component.formSubmissionCount = 0;
    await fixture.whenStable();
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('mj-card.mjc-living-card')?.textContent).toContain('No living documents');

    const veryLongTitle = 'AutonomousCoAuthoringSpecification'.repeat(12);
    const filteredFixture = TestBed.createComponent(LivingCoAuthoringComponent);
    filteredFixture.componentRef.setInput('items', [
      {
        id: 'doc-long',
        title: `Playbook ${veryLongTitle}`,
        bodyMarkdown: `## Header\n**Summary** ${veryLongTitle}`,
        postTypeCode: 'collaborative-sheet',
      },
    ]);
    filteredFixture.componentRef.setInput('selectedDocId', 'doc-long');
    filteredFixture.componentRef.setInput('formSubmissionCount', 0);
    await filteredFixture.whenStable();
    filteredFixture.detectChanges();

    const filteredRoot = filteredFixture.nativeElement as HTMLElement;
    const filterButtons = filteredRoot.querySelectorAll<HTMLButtonElement>('.mjc-living-pill');
    filterButtons[filterButtons.length - 1]?.click();
    await filteredFixture.whenStable();
    filteredFixture.detectChanges();

    expect(filteredRoot.querySelector('mj-card.mjc-living-card mj-icon')).not.toBeNull();

    const showAllBtn = filteredRoot.querySelector('mj-card.mjc-living-card mj-icon')?.closest('mj-card')?.querySelector('button');
    showAllBtn?.click();
    await filteredFixture.whenStable();
    filteredFixture.detectChanges();

    expect(filteredRoot.querySelector('#mjc-form-submit-btn')).not.toBeNull();
    expect(filteredRoot.textContent).toContain('0 recorded');
    expect(filteredRoot.querySelector('.mjc-living-list-item__title')?.textContent).toContain(veryLongTitle);
  });

  it('uses only semantic --mj-* design tokens, FA6 Free Solid icons, and strict TypeScript', () => {
    const tsSource = readFileSync(resolve(here, 'living-co-authoring.component.ts'), 'utf8');
    const htmlSource = readFileSync(resolve(here, 'living-co-authoring.component.html'), 'utf8');
    const cssSource = readFileSync(resolve(here, 'living-co-authoring.component.css'), 'utf8');

    expect(stripCssComments(cssSource)).not.toMatch(RAW_COLOR_PATTERN);
    expect(htmlSource).not.toMatch(RAW_COLOR_PATTERN);
    expect(htmlSource).not.toContain('fa-regular');
    expect(htmlSource).not.toContain('fa-sparkles');
    expect(tsSource).not.toMatch(/\bany\b/);
    expect(tsSource).not.toMatch(/\bunknown\b/);
    expect(tsSource).not.toContain('.Get(');
    expect(tsSource).not.toContain('.Set(');
    expect(tsSource).not.toContain(['local', 'Storage'].join(''));
  });
});
