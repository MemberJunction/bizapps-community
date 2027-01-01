// @vitest-environment jsdom
import '@angular/compiler';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed, getTestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { MJGlobal } from '@memberjunction/global';
import {
  COMMUNITY_MODERATION_CARD_DRIVER_KEY,
  COMMUNITY_NOTIFICATION_TYPE_IDS,
  COMMUNITY_NOTIFICATION_TYPE_NAMES,
  type NotificationFeedRecord,
  type NotificationNavigationIntent,
} from '@mj-biz-apps/community-core';
import {
  CommunityBaseNotificationCardComponent,
  CommunityModerationCardComponent,
  RegisterCommunityModerationNotificationCard,
  type NotificationActionCompletedEvent,
  type NotificationMarkReadEvent,
} from './community-moderation-card.component.ts';
import type {
  CommunityModerationCardActionRequest,
  CommunityModerationCardExecutor,
} from './community-moderation-card.service.ts';

const here = dirname(fileURLToPath(import.meta.url));
const RAW_COLOR_PATTERN = new RegExp('#[0-9a-fA-F]{3,8}\\b|\\b(?:rg' + 'ba?|hs' + 'la?)\\(', 'g');

const FLAG_ID = '11111111-1111-4111-8111-111111111111';
const POST_ID = '22222222-2222-4222-8222-222222222222';
const FORUM_ID = '33333333-3333-4333-8333-333333333333';
const USER_ID = '44444444-4444-4444-8444-444444444444';
const NOTIF_ID = '55555555-5555-4555-8555-555555555555';

function makeNotification(overrides: Partial<NotificationFeedRecord> = {}): NotificationFeedRecord {
  return {
    ID: NOTIF_ID,
    UserID: USER_ID,
    NotificationTypeID: COMMUNITY_NOTIFICATION_TYPE_IDS.ModerationEscalation,
    NotificationTypeName: COMMUNITY_NOTIFICATION_TYPE_NAMES.ModerationEscalation,
    CardDriverClass: COMMUNITY_MODERATION_CARD_DRIVER_KEY,
    Title: 'Moderation Review Needed: Credential Exposure',
    Message: 'Flagged for Needs Redaction: API secret detected.',
    ResourceRecordID: FLAG_ID,
    ResourceConfiguration: JSON.stringify({
      cardKind: 'community-moderation',
      flagId: FLAG_ID,
      postId: POST_ID,
      forumId: FORUM_ID,
      forumName: 'General Q&A',
      postTitle: 'Credential Exposure',
      postExcerpt: 'Check my config snippet...',
      reasonCategory: 'Needs Redaction',
      reasonDetails: 'API secret detected.',
      severity: 'critical',
      recommendedAction: 'recommend_redaction',
      reporterName: 'Community Moderator & Digest',
      authorName: 'Alex Member',
      openFlagCount: 2,
      status: 'Open',
    }),
    Priority: 'High',
    NeedsAction: true,
    Unread: true,
    ActionCompletedAt: null,
    ...overrides,
  };
}

beforeAll(() => {
  try {
    getTestBed().initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
  } catch {
    // Already initialized in worker
  }
});

afterEach(() => {
  TestBed.resetTestingModule();
  document.body.innerHTML = '';
});

describe('CommunityModerationCardComponent', () => {
  it('renders badges, excerpt, metadata, and Dismiss Flag / Hide Post / Escalate / Open Post actions', async () => {
    await TestBed.configureTestingModule({
      imports: [CommunityModerationCardComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    const fixture = TestBed.createComponent(CommunityModerationCardComponent);
    fixture.componentInstance.Notification = makeNotification();
    await fixture.whenStable();
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.mjc-mod-card__title')?.textContent).toContain('Credential Exposure');
    expect(root.querySelector('.mjc-mod-card__excerpt')?.textContent).toContain('Check my config snippet');

    const buttons = Array.from(root.querySelectorAll('button'));
    expect(buttons.length).toBe(4);
    expect(buttons.map((b) => b.textContent?.trim())).toEqual([
      'Dismiss Flag',
      'Hide Post',
      'Escalate',
      'Open Post',
    ]);
    for (const btn of buttons) {
      expect(btn.disabled).toBe(false);
    }
  });

  it('executes Dismiss Flag, Hide Post, and Escalate with optional note, emits ActionCompleted, and disables buttons on success', async () => {
    for (const actionKey of ['dismiss-flag', 'hide-post', 'escalate'] as const) {
      await TestBed.configureTestingModule({
        imports: [CommunityModerationCardComponent],
        providers: [provideZonelessChangeDetection()],
      }).compileComponents();

      const requests: CommunityModerationCardActionRequest[] = [];
      const executor: CommunityModerationCardExecutor = {
        execute: async (req) => {
          requests.push(req);
          return {
            success: true,
            bannerLabel: `Handled ${req.action}`,
            bannerDetail: 'Action completed on server.',
          };
        },
      };

      const fixture = TestBed.createComponent(CommunityModerationCardComponent);
      const comp = fixture.componentInstance;
      comp.Notification = makeNotification();
      comp.Executor = executor;
      comp.moderatorNote = 'Reviewed by moderator';

      const completed: NotificationActionCompletedEvent[] = [];
      const readChanges: NotificationMarkReadEvent[] = [];
      comp.ActionCompleted.subscribe((e) => completed.push(e));
      comp.MarkReadChange.subscribe((e) => readChanges.push(e));

      await fixture.whenStable();
      fixture.detectChanges();

      await comp.onInlineAction(actionKey);
      fixture.detectChanges();

      expect(requests.length).toBe(1);
      expect(requests[0].action).toBe(actionKey);
      expect(requests[0].flagId).toBe(FLAG_ID);
      expect(requests[0].postId).toBe(POST_ID);
      expect(requests[0].moderatorNote).toBe('Reviewed by moderator');

      expect(completed).toEqual([{ NotificationID: NOTIF_ID, ActionKey: actionKey }]);
      expect(readChanges).toEqual([{ NotificationID: NOTIF_ID, Unread: false }]);
      expect(comp.isResolved).toBe(true);
      expect(comp.isActionDisabled('dismiss-flag')).toBe(true);
      expect(comp.isActionDisabled('hide-post')).toBe(true);
      expect(comp.isActionDisabled('escalate')).toBe(true);

      const root = fixture.nativeElement as HTMLElement;
      expect(root.querySelector('.mjc-mod-card__resolved')?.textContent).toContain(`Handled ${actionKey}`);
      TestBed.resetTestingModule();
    }
  });

  it('shows error banner and keeps buttons enabled when server action fails', async () => {
    await TestBed.configureTestingModule({
      imports: [CommunityModerationCardComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    const fixture = TestBed.createComponent(CommunityModerationCardComponent);
    const comp = fixture.componentInstance;
    comp.Notification = makeNotification();
    comp.Executor = {
      execute: async () => ({
        success: false,
        bannerLabel: '',
        bannerDetail: '',
        errorMessage: 'Only forum moderators may dismiss flags.',
      }),
    };

    const completed: NotificationActionCompletedEvent[] = [];
    comp.ActionCompleted.subscribe((e) => completed.push(e));

    await comp.onInlineAction('dismiss-flag');
    fixture.detectChanges();

    expect(completed.length).toBe(0);
    expect(comp.actionError).toContain('Only forum moderators');
    expect(comp.isResolved).toBe(false);
    expect(comp.isActionDisabled('dismiss-flag')).toBe(false);
  });

  it('disables mutation buttons when pre-resolved or Busy and emits Navigate on Open Post', async () => {
    await TestBed.configureTestingModule({
      imports: [CommunityModerationCardComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    const fixture = TestBed.createComponent(CommunityModerationCardComponent);
    const comp = fixture.componentInstance;
    comp.Notification = makeNotification({ ActionCompletedAt: '2026-12-31T21:00:00.000Z' });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(comp.isResolved).toBe(true);
    expect(comp.isActionDisabled('dismiss-flag')).toBe(true);
    expect(comp.isActionDisabled('hide-post')).toBe(true);
    expect(comp.isActionDisabled('escalate')).toBe(true);

    const navEvents: NotificationNavigationIntent[] = [];
    comp.Navigate.subscribe((intent) => navEvents.push(intent));
    comp.onOpenTarget();
    expect(navEvents.length).toBe(1);
    expect(navEvents[0].RecordID).toBe(POST_ID);
  });

  it('requires explicit confirmation before executing Hide Post from the card UI', async () => {
    await TestBed.configureTestingModule({
      imports: [CommunityModerationCardComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    const executed: string[] = [];
    const fixture = TestBed.createComponent(CommunityModerationCardComponent);
    const comp = fixture.componentInstance;
    comp.Notification = makeNotification();
    comp.Executor = {
      execute: async (req) => {
        executed.push(req.action);
        return { success: true, bannerLabel: 'Post Hidden', bannerDetail: 'Hidden.' };
      },
    };
    await fixture.whenStable();
    fixture.detectChanges();

    // First click on Hide Post opens confirmation dialog without mutating
    comp.onRequestHidePost();
    fixture.detectChanges();
    expect(comp.pendingHideConfirmation).toBe(true);
    expect(executed.length).toBe(0);

    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.mjc-mod-card__confirm')).not.toBeNull();

    // Cancelling closes confirmation without mutating
    comp.onCancelHidePost();
    fixture.detectChanges();
    expect(comp.pendingHideConfirmation).toBe(false);
    expect(executed.length).toBe(0);
  });

  it('registers in MJGlobal ClassFactory and adheres to --mj-* tokens, mjButton, and strict TypeScript', () => {
    RegisterCommunityModerationNotificationCard();
    const registered = MJGlobal.Instance.ClassFactory.GetRegistration(
      CommunityBaseNotificationCardComponent,
      COMMUNITY_MODERATION_CARD_DRIVER_KEY,
    );
    expect(registered).toBeTruthy();

    const tsSource = readFileSync(resolve(here, 'community-moderation-card.component.ts'), 'utf8');
    const svcSource = readFileSync(resolve(here, 'community-moderation-card.service.ts'), 'utf8');
    const htmlSource = readFileSync(resolve(here, 'community-moderation-card.component.html'), 'utf8');
    const cssSource = readFileSync(resolve(here, 'community-moderation-card.component.css'), 'utf8');

    expect(cssSource).not.toMatch(RAW_COLOR_PATTERN);
    expect(htmlSource).not.toMatch(RAW_COLOR_PATTERN);
    expect(tsSource).not.toMatch(RAW_COLOR_PATTERN);
    expect(svcSource).not.toMatch(RAW_COLOR_PATTERN);
    expect(htmlSource).not.toContain('fa-regular');
    expect(tsSource).not.toMatch(/\bany\b/);
    expect(tsSource).not.toMatch(/\bunknown\b/);
    expect(svcSource).not.toMatch(/\bany\b/);
    expect(svcSource).not.toMatch(/\bunknown\b/);
  });
});
