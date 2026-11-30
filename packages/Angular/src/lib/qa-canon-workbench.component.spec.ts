// @vitest-environment jsdom
import '@angular/compiler';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed, getTestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { QaCanonItemInput } from './community-hub-workbench.ts';
import { QaCanonWorkbenchComponent } from './qa-canon-workbench.component.ts';

const here = dirname(fileURLToPath(import.meta.url));
const RAW_COLOR_PATTERN = new RegExp('#[0-9a-fA-F]{3,8}\\b|\\b(?:rg' + 'ba?|hs' + 'la?)\\(', 'g');

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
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

function createSeededQaItems(): QaCanonItemInput[] {
  return [
    {
      id: 'qa-uuid-1',
      questionPostId: 'q-post-1',
      title: 'How do dual-dialect Flyway migrations enforce SQL Server and PostgreSQL parity?',
      bodyMarkdown: '### Parity Workflow\nRun `mj migrate convert --split --bake-codegen` followed by provenance hashing.',
      epistemicStatus: 'Canon Verified',
      confidenceScore: 0.95,
      isAccepted: true,
    },
    {
      id: 'qa-uuid-2',
      questionPostId: 'q-post-2',
      title: 'When should ForumPost replies remain relational rows vs MJ: Artifacts?',
      bodyMarkdown: 'Keep high-volume conversational replies relational (`RootPostID`) for fast RLS queries.',
      epistemicStatus: 'Novel Insight',
      confidenceScore: 0.81,
      isAccepted: false,
    },
    {
      id: 'qa-uuid-3',
      questionPostId: 'q-post-3',
      title: 'Should impersonation context pin Engine ProviderToUse?',
      bodyMarkdown: 'Never pin an earlier provider across persona changes; follow Metadata.Provider.',
      epistemicStatus: 'Needs Review',
      confidenceScore: null,
      isAccepted: false,
    },
  ];
}

describe('QaCanonWorkbenchComponent', () => {
  it('renders frameless surface wrappers, mj-stat-tile KPIs with inner mj-metric, mj-row options, and mj-card inspector', async () => {
    await TestBed.configureTestingModule({
      imports: [QaCanonWorkbenchComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    const fixture = TestBed.createComponent(QaCanonWorkbenchComponent);
    const component = fixture.componentInstance;
    component.items = createSeededQaItems();
    component.selectedQaId = 'qa-uuid-1';
    component.showQuestionComposer = true;
    await fixture.whenStable();
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;

    const outerSurface = root.querySelector('mj-surface.mjc-qa-workbench-surface');
    expect(outerSurface).not.toBeNull();
    expect(outerSurface?.classList.contains('mj-surface-bare')).toBe(true);
    expect(outerSurface?.classList.contains('mj-surface-frameless')).toBe(true);

    const kpiWrapper = root.querySelector('mj-surface.mjc-qa-hero__stats') as HTMLElement | null;
    expect(kpiWrapper).not.toBeNull();
    expect(kpiWrapper?.classList.contains('mj-surface-bare')).toBe(true);
    expect(kpiWrapper?.classList.contains('mj-surface-frameless')).toBe(true);
    expect(kpiWrapper?.style.getPropertyValue('--_mj-surface-explicit-padding')).toBe('var(--mj-space-0)');

    const statTiles = root.querySelectorAll('mj-stat-tile.mjc-qa-stat');
    expect(statTiles.length).toBe(3);
    const metricValues = Array.from(root.querySelectorAll('mj-stat-tile.mjc-qa-stat .mj-metric-value')).map((el) =>
      el.textContent?.trim(),
    );
    expect(metricValues).toEqual(['3', '1', '88%']);

    expect(root.querySelector('mj-surface.mjc-qa-toolbar')).not.toBeNull();
    expect(root.querySelector('mj-card.mjc-qa-composer')).not.toBeNull();
    expect(root.querySelector('mj-card.mjc-qa-inspector')).not.toBeNull();

    const rows = root.querySelectorAll('mj-row.mjc-qa-list-item');
    expect(rows.length).toBe(3);
    expect(rows[0]?.getAttribute('role')).toBe('option');
    expect(rows[0]?.getAttribute('aria-selected')).toBe('true');

    expect(root.querySelectorAll('mj-badge').length).toBeGreaterThanOrEqual(5);

    const excerpts = Array.from(root.querySelectorAll('.mjc-qa-list-item__excerpt')).map((el) => el.textContent ?? '');
    for (const excerpt of excerpts) {
      expect(excerpt).not.toMatch(/(^|\n)\s{0,3}#{1,6}\s/);
      expect(excerpt).not.toMatch(/\*\*[^*]+\*\*/);
    }
  });

  it('handles empty items, zero-match filter card with mj-icon, zero stats, and long text cleanly', async () => {
    await TestBed.configureTestingModule({
      imports: [QaCanonWorkbenchComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    const fixture = TestBed.createComponent(QaCanonWorkbenchComponent);
    const component = fixture.componentInstance;
    component.items = [];
    await fixture.whenStable();
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('mj-card.mjc-qa-card')).not.toBeNull();
    const zeroStats = Array.from(root.querySelectorAll('mj-stat-tile.mjc-qa-stat .mj-metric-value')).map((el) =>
      el.textContent?.trim(),
    );
    expect(zeroStats).toEqual(['0', '0', '0%']);

    const veryLongText = 'DeterministicMigrationVerificationToken'.repeat(12);
    const filteredFixture = TestBed.createComponent(QaCanonWorkbenchComponent);
    filteredFixture.componentRef.setInput('items', [
      {
        id: 'qa-long',
        questionPostId: 'q-long',
        title: `Long title ${veryLongText}`,
        bodyMarkdown: `## Section\n**Bold** body with ${veryLongText}`,
        epistemicStatus: 'Needs Review',
        confidenceScore: 0,
        isAccepted: false,
      },
    ]);
    filteredFixture.componentInstance.onSearchQueryChange('zzz-no-such-match');
    await filteredFixture.whenStable();
    filteredFixture.detectChanges();

    const filteredRoot = filteredFixture.nativeElement as HTMLElement;
    expect(filteredRoot.querySelector('mj-card mj-icon')).not.toBeNull();

    const showAllBtn = filteredRoot.querySelector<HTMLButtonElement>('mj-card mj-icon')?.closest('mj-card')?.querySelector('button');
    showAllBtn?.click();
    await filteredFixture.whenStable();
    filteredFixture.detectChanges();
    expect(filteredRoot.querySelector('.mjc-qa-list-item__title')?.textContent).toContain(veryLongText);
  });

  it('uses only semantic --mj-* design tokens, FA6 Free Solid icons, and strict TypeScript', () => {
    const tsSource = readFileSync(resolve(here, 'qa-canon-workbench.component.ts'), 'utf8');
    const htmlSource = readFileSync(resolve(here, 'qa-canon-workbench.component.html'), 'utf8');
    const cssSource = readFileSync(resolve(here, 'qa-canon-workbench.component.css'), 'utf8');

    expect(stripCssComments(cssSource)).not.toMatch(RAW_COLOR_PATTERN);
    expect(cssSource).toContain('border-left-width: 1px');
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
