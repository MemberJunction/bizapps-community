// @vitest-environment jsdom
import '@angular/compiler';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed, getTestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { CommunityCommonsItem, CommunitySessionItem, CommunitySpaceDirectoryItem } from './community-hub-commons.ts';
import { KnowledgeStreamComponent, type KnowledgeStreamWalletSummaryItem } from './knowledge-stream.component.ts';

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

function createSeededSpaces(): CommunitySpaceDirectoryItem[] {
  return [
    { id: 'all', name: 'All Spaces', category: 'Directory', description: 'All active community spaces.' },
    {
      id: 'architecture-standards',
      name: 'Architecture & Standards Guild',
      category: 'Guild',
      description: 'Reference blueprints, API contracts, and migration standards.',
      iconClass: 'fa-solid fa-compass-drafting',
    },
    {
      id: 'product-ideation',
      name: 'Product Ideation Council',
      category: 'Council',
      description: 'Quarterly roadmap proposals with quadratic member voting.',
      iconClass: 'fa-solid fa-lightbulb',
    },
    {
      id: 'operations-playbooks',
      name: 'Operations Playbooks',
      category: 'Chapter',
      description: 'Production incident runbooks and failover rehearsals.',
      iconClass: 'fa-solid fa-book-open',
    },
  ];
}

function createSeededStreamItems(): CommunityCommonsItem[] {
  return [
    {
      id: 'post-uuid-101',
      title: 'Zero-Downtime Schema Migrations Across Multi-Region Clusters',
      excerpt: 'Use additive Expand-and-Contract columns paired with Flyway split-bake parity verification.',
      bodyMarkdown: '### Summary\nUse **Expand-and-Contract** columns paired with Flyway parity checks.',
      spaceId: 'architecture-standards',
      spaceLabel: 'Architecture & Standards Guild',
      streamType: 'verified-qa',
      entryTypeLabel: 'Verified Q&A',
      statusBadge: 'Canon Verified',
      statusTone: 'success',
      epistemicStatus: 'Canon Verified',
      confidenceScore: 0.96,
      authorName: 'Dr. Maya Patel',
      authorRole: 'Principal Architect · Steward',
      authorInitials: 'MP',
      timestampLabel: '2h ago',
      tags: ['migrations', 'flyway', 'postgres'],
      upvoteCount: 24,
      upvotedByMe: true,
      replyCount: 2,
      replies: [
        {
          id: 'reply-uuid-101a',
          authorName: 'Liam Chen',
          authorRole: 'Staff DB Engineer',
          authorInitials: 'LC',
          timestampLabel: '1h ago',
          bodyMarkdown: 'Confirmed zero table locks during 40M row backfill.',
          isAccepted: true,
          upvotes: 9,
        },
        {
          id: 'reply-uuid-101b',
          authorName: 'Nadia Gomez',
          authorRole: 'Release Manager',
          authorInitials: 'NG',
          timestampLabel: '35m ago',
          bodyMarkdown: 'Added pre-flight checklist to the release gate template.',
          isAccepted: false,
          upvotes: 3,
        },
      ],
      graduatedToDeliverable: true,
      promotedToSpaceId: 'WG-ARCH-1',
      deliverableTitle: 'Standard 042 — Additive Schema Policy',
      sourceTab: 'knowledge-stream',
      sourcePostId: 'post-uuid-101',
    },
    {
      id: 'post-uuid-102',
      title: 'Quadratic Priority Board Allocation Guidelines for Q3',
      excerpt: 'Stewards coordinate 100 voice credits per active member across vetted roadmap initiatives.',
      bodyMarkdown: 'Stewards coordinate **100 voice credits** per active member.',
      spaceId: 'product-ideation',
      spaceLabel: 'Product Ideation Council',
      streamType: 'ideation',
      entryTypeLabel: 'Ideation Proposal',
      statusBadge: 'Voting Open',
      statusTone: 'brand',
      epistemicStatus: null,
      confidenceScore: null,
      authorName: 'Elena Rostova',
      authorRole: 'Product Chair · Moderator',
      authorInitials: 'ER',
      timestampLabel: '5h ago',
      tags: ['governance', 'voting'],
      upvoteCount: 15,
      upvotedByMe: false,
      replyCount: 0,
      replies: [],
      graduatedToDeliverable: false,
      deliverableTitle: null,
      sourceTab: 'knowledge-stream',
      sourcePostId: 'post-uuid-102',
    },
    {
      id: 'post-uuid-103',
      title: 'On-Call Runbook: Webhook Retry Storm Backpressure',
      excerpt: 'Throttle downstream delivery queues safely using exponential jitter and circuit breakers.',
      bodyMarkdown: 'Throttle downstream queues using jittered backoff.',
      spaceId: 'operations-playbooks',
      spaceLabel: 'Operations Playbooks',
      streamType: 'living-guide',
      entryTypeLabel: 'Living Playbook',
      statusBadge: 'Needs Review',
      statusTone: 'warning',
      epistemicStatus: 'Novel Insight',
      confidenceScore: 0.72,
      authorName: 'Kenji Takahashi',
      authorRole: 'Reliability Lead · Contributor',
      authorInitials: 'KT',
      timestampLabel: '1d ago',
      tags: ['webhooks', 'sre'],
      upvoteCount: 0,
      upvotedByMe: false,
      replyCount: 0,
      replies: [],
      graduatedToDeliverable: false,
      deliverableTitle: null,
      sourceTab: 'knowledge-stream',
      sourcePostId: 'post-uuid-103',
    },
  ];
}

function createSeededSessions(): CommunitySessionItem[] {
  return [
    {
      id: 'session-1',
      title: 'Bi-Weekly Architecture Office Hours',
      scheduleLabel: 'Thu 10:00 AM CT',
      groupLabel: 'Architecture Guild',
      rsvped: false,
    },
    {
      id: 'session-2',
      title: 'Roadmap Quadratic Voting Calibration',
      scheduleLabel: 'Fri 1:00 PM CT',
      groupLabel: 'Product Council',
      rsvped: true,
    },
  ];
}

function createSeededWalletIdeas(): KnowledgeStreamWalletSummaryItem[] {
  return [
    { id: 'idea-1', title: 'Offline-first mobile field sync', myPointsAllocated: 36 },
    { id: 'idea-2', title: 'Automated accessibility CI audit gate', myPointsAllocated: 25 },
  ];
}

describe('KnowledgeStreamComponent', () => {
  it('renders ui-primitives-core components inside a frameless top-level surface with seeded data', async () => {
    await TestBed.configureTestingModule({
      imports: [KnowledgeStreamComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    const fixture = TestBed.createComponent(KnowledgeStreamComponent);
    const component = fixture.componentInstance;
    component.spaces = createSeededSpaces();
    component.topics = ['migrations', 'flyway', 'governance', 'webhooks'];
    component.items = createSeededStreamItems();
    component.activeCampaignName = 'Q3 Guild Roadmap';
    component.remainingWalletPoints = 39;
    component.totalWalletPoints = 100;
    component.walletSummaryIdeas = createSeededWalletIdeas();
    component.sessions = createSeededSessions();
    component.topDigestMatchTitle = 'Zero-Downtime Schema Migrations Across Multi-Region Clusters';
    component.topDigestMatchScorePct = 94;
    await fixture.whenStable();
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const wrapper = root.querySelector('mj-surface.mjc-commons-wrapper') as HTMLElement | null;
    expect(wrapper).not.toBeNull();
    expect(wrapper?.classList.contains('mj-surface-bare')).toBe(true);
    expect(wrapper?.classList.contains('mj-surface-frameless')).toBe(true);
    expect(wrapper?.style.getPropertyValue('--_mj-surface-explicit-padding')).toBe('var(--mj-space-0)');

    expect(root.querySelector('mj-card.mjc-quick-composer')).not.toBeNull();
    const cards = root.querySelectorAll('mj-card.mjc-stream-card');
    expect(cards.length).toBe(3);
    expect(root.querySelectorAll('mj-card.mjc-rail-card').length).toBeGreaterThanOrEqual(4);
    expect(root.querySelectorAll('mj-badge').length).toBeGreaterThanOrEqual(5);
    expect(root.querySelectorAll('mj-row.mjc-wallet-preview-item').length).toBe(3);
    expect(root.querySelectorAll('mj-row.mjc-session-item').length).toBe(2);

    const excerpts = Array.from(root.querySelectorAll('.mjc-stream-card__excerpt')).map((el) => el.textContent ?? '');
    for (const excerpt of excerpts) {
      expect(excerpt).not.toMatch(/(^|\n)\s{0,3}#{1,6}\s/);
      expect(excerpt).not.toMatch(/\*\*[^*]+\*\*/);
    }
  });

  it('renders empty state primitive card and mj-icon without crashing when items, spaces, and counts are empty/zero', async () => {
    await TestBed.configureTestingModule({
      imports: [KnowledgeStreamComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    const fixture = TestBed.createComponent(KnowledgeStreamComponent);
    const component = fixture.componentInstance;
    component.spaces = [];
    component.topics = [];
    component.items = [];
    component.sessions = [];
    component.walletSummaryIdeas = [];
    component.remainingWalletPoints = 0;
    component.totalWalletPoints = 0;
    component.topDigestMatchTitle = null;
    component.topDigestMatchScorePct = 0;
    await fixture.whenStable();
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const emptyCard = root.querySelector('mj-card.mjc-empty-stream');
    expect(emptyCard).not.toBeNull();
    expect(emptyCard?.querySelector('mj-icon')).not.toBeNull();
    expect(root.textContent).toContain('0 / 0 pts');
    expect(root.textContent).not.toContain('NaN');
  });

  it('handles very long titles, excerpts, and expanded replies while using semantic tokens and FA6 Free Solid icons only', async () => {
    await TestBed.configureTestingModule({
      imports: [KnowledgeStreamComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    const longWord = 'FederationConsistencyCheckpoint'.repeat(14);
    const fixture = TestBed.createComponent(KnowledgeStreamComponent);
    const component = fixture.componentInstance;
    const longItem = createSeededStreamItems()[0]!;
    longItem.title = `Extended Governance RFC: ${longWord}`;
    longItem.excerpt = `Detailed rationale covering ${longWord} without truncation crash.`;
    component.spaces = createSeededSpaces();
    component.items = [longItem];
    component.selectedItemId = longItem.id;
    component.toggleItemExpanded(longItem.id);
    await fixture.whenStable();
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.mjc-stream-card__title-btn')?.textContent).toContain(longWord);
    expect(root.querySelector('.mjc-inline-thread')).not.toBeNull();
    expect(root.querySelectorAll('.mjc-inline-reply mj-badge').length).toBe(1);

    const tsSource = readFileSync(resolve(here, 'knowledge-stream.component.ts'), 'utf8');
    const htmlSource = readFileSync(resolve(here, 'knowledge-stream.component.html'), 'utf8');
    const cssSource = readFileSync(resolve(here, 'knowledge-stream.component.css'), 'utf8');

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
