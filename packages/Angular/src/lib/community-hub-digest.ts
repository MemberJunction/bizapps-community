import { Metadata } from '@memberjunction/core';
import {
  executeDigestPdfExport,
  executeSendTestDigest,
} from './community-hub-actions-service.ts';
import type { CommunityCommonsItem } from './community-hub-commons.ts';
import type {
  CommunityHubDigestCadence,
  CommunityHubPreferences,
} from './community-hub-preferences.ts';
import {
  BuildPersonalizedDigestPreview,
  type PersonalizedDigestPreviewItem,
  type PersonalizedDigestProfileSummary,
  type SendDigestSummaryView,
} from './community-hub-wedge.ts';

export async function runDigestPdfExport(params: {
  spaceName: string;
  allowedForumIDs: ReadonlyArray<string>;
}): Promise<string | null> {
  try {
    const outcome = await executeDigestPdfExport({
      spaceName: params.spaceName.trim() || 'MemberJunction Community',
      allowedForumIDs: params.allowedForumIDs,
    });
    return outcome.error;
  } catch (err) {
    return err instanceof Error ? err.message : 'Digest export failed.';
  }
}

export async function runPersonalizedDigestPreview(params: {
  commonsItems: ReadonlyArray<CommunityCommonsItem>;
  activeTopicFilter: string | null;
}): Promise<{
  profile: PersonalizedDigestProfileSummary;
  items: PersonalizedDigestPreviewItem[];
}> {
  const user = Metadata.Provider?.CurrentUser;
  const preview = await BuildPersonalizedDigestPreview({
    userId: user?.ID ?? 'demo-member',
    userName: user?.Name ?? 'Community Member',
    commonsItems: params.commonsItems,
    explicitTopicTags: params.activeTopicFilter ? [params.activeTopicFilter] : [],
    maxItems: 5,
  });
  return { profile: preview.profile, items: preview.items };
}

export async function runSendTestDigest(params: {
  spaceName: string;
  allowedForumIDs: ReadonlyArray<string>;
  scopeSpaceId: string | null;
  digestPreviewItems: ReadonlyArray<PersonalizedDigestPreviewItem>;
}): Promise<{ result: SendDigestSummaryView | null; error: string | null }> {
  try {
    return await executeSendTestDigest({
      spaceName: params.spaceName.trim() || 'MemberJunction Community',
      allowedForumIDs: params.allowedForumIDs,
      scopeSpaceId: params.scopeSpaceId,
      digestPreviewItems: params.digestPreviewItems,
    });
  } catch (err) {
    return {
      result: null,
      error: err instanceof Error ? err.message : 'Failed to dispatch test digest.',
    };
  }
}

export function resolveRovingListNextIndex(params: {
  key: string;
  currentIndex: number;
  length: number;
  forwardKey: string;
  backwardKey: string;
}): number | null {
  if (params.length <= 0 || params.currentIndex < 0) {
    return null;
  }
  if (params.key === params.forwardKey) {
    return (params.currentIndex + 1) % params.length;
  }
  if (params.key === params.backwardKey) {
    return (params.currentIndex - 1 + params.length) % params.length;
  }
  if (params.key === 'Home') {
    return 0;
  }
  if (params.key === 'End') {
    return params.length - 1;
  }
  return null;
}

export function buildRelatedDetailItems(
  active: CommunityCommonsItem | null,
  allItems: ReadonlyArray<CommunityCommonsItem>,
): ReadonlyArray<CommunityCommonsItem> {
  if (!active) {
    return [];
  }
  const others = allItems.filter((item) => item.id !== active.id);
  const sameSpace = others.filter((item) => item.spaceId === active.spaceId);
  const otherSpaces = others.filter((item) => item.spaceId !== active.spaceId);
  return [...sameSpace, ...otherSpaces].slice(0, 4);
}

export interface DigestHostContext {
  spaceName: () => string;
  allowedForumIDs: () => ReadonlyArray<string>;
  scopeSpaceId: () => string | null;
  commonsItems: () => ReadonlyArray<CommunityCommonsItem>;
  activeTopicFilter: () => string | null;
  preferences: CommunityHubPreferences;
  captureTrigger: () => HTMLElement | null;
  scheduleFocus: () => void;
  restoreFocus: (trigger: HTMLElement | null) => void;
  openDetailItem: (sourceItemId: string) => void;
  markForCheck: () => void;
}

export class DigestDrawerController {
  public isExporting = false;
  public exportError: string | null = null;
  public isDrawerOpen = false;
  public cadence: CommunityHubDigestCadence = 'weekly';
  public profileSummary: PersonalizedDigestProfileSummary | null = null;
  public previewItems: PersonalizedDigestPreviewItem[] = [];
  public isLoadingPreview = false;
  public isSendingTest = false;
  public sendTestResult: SendDigestSummaryView | null = null;
  public sendTestError: string | null = null;

  private previewNonce = 0;
  private lastTrigger: HTMLElement | null = null;
  private readonly host: DigestHostContext;

  constructor(host: DigestHostContext) {
    this.host = host;
  }

  public get topMatchTitle(): string | null {
    return this.previewItems[0]?.title ?? null;
  }

  public get topMatchScorePct(): number {
    return this.previewItems[0]?.matchScorePct ?? 0;
  }

  public resetTransient(): void {
    this.sendTestResult = null;
    this.sendTestError = null;
  }

  public async exportPdf(): Promise<void> {
    if (this.isExporting) {
      return;
    }
    this.isExporting = true;
    this.exportError = null;
    this.host.markForCheck();
    try {
      this.exportError = await runDigestPdfExport({
        spaceName: this.host.spaceName(),
        allowedForumIDs: this.host.allowedForumIDs(),
      });
    } finally {
      this.isExporting = false;
      this.host.markForCheck();
    }
  }

  public async refreshPreview(): Promise<void> {
    const nonce = ++this.previewNonce;
    this.isLoadingPreview = true;
    this.host.markForCheck();
    try {
      const preview = await runPersonalizedDigestPreview({
        commonsItems: this.host.commonsItems(),
        activeTopicFilter: this.host.activeTopicFilter(),
      });
      if (nonce !== this.previewNonce) {
        return;
      }
      this.profileSummary = preview.profile;
      this.previewItems = preview.items;
    } finally {
      if (nonce === this.previewNonce) {
        this.isLoadingPreview = false;
        this.host.markForCheck();
      }
    }
  }

  public openDrawer(): void {
    if (!this.isDrawerOpen) {
      this.lastTrigger = this.host.captureTrigger();
    }
    this.isDrawerOpen = true;
    this.sendTestError = null;
    this.host.markForCheck();
    void this.refreshPreview();
    this.host.scheduleFocus();
  }

  public closeDrawer(): void {
    const trigger = this.lastTrigger;
    this.lastTrigger = null;
    this.isDrawerOpen = false;
    this.host.markForCheck();
    this.host.restoreFocus(trigger);
  }

  public setCadence(cadence: CommunityHubDigestCadence): void {
    this.cadence = cadence;
    void this.host.preferences.SetDigestCadence(cadence);
    this.host.markForCheck();
  }

  public openItemInDetail(sourceItemId: string): void {
    this.lastTrigger = null;
    this.isDrawerOpen = false;
    this.host.openDetailItem(sourceItemId);
  }

  public async sendTest(): Promise<void> {
    if (this.isSendingTest) {
      return;
    }
    this.isSendingTest = true;
    this.sendTestError = null;
    this.sendTestResult = null;
    this.host.markForCheck();
    try {
      const outcome = await runSendTestDigest({
        spaceName: this.host.spaceName(),
        allowedForumIDs: this.host.allowedForumIDs(),
        scopeSpaceId: this.host.scopeSpaceId(),
        digestPreviewItems: this.previewItems,
      });
      this.sendTestResult = outcome.result;
      this.sendTestError = outcome.error;
    } finally {
      this.isSendingTest = false;
      this.host.markForCheck();
    }
  }
}
