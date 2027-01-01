import { Metadata, RunView } from '@memberjunction/core';
import type { ElementRef } from '@angular/core';
import type { DomSanitizer } from '@angular/platform-browser';
import type { CommunityAttachmentItem } from '@mj-biz-apps/community-core';
import {
  LoadAccessibleArtifactsCatalog,
  type AccessibleArtifactCatalogItem,
  type DraftCommunityAttachment,
} from './community-attachment-picker.ts';
import { AskShareComposerController } from './community-hub-ask-share.ts';
import {
  ComputeNextTrapFocusTarget,
  type AskShareEntryType,
  type AuthorizedForumOption,
  type CommunityCommonsItem,
  type CommunityCommonsReply,
  type CommunitySpaceFilterId,
  type LiveForumTopicTagRow,
} from './community-hub-commons.ts';
import { DetailSheetController } from './community-hub-detail-controller.ts';
import { DigestDrawerController } from './community-hub-digest.ts';
import { LivingDocController } from './community-hub-living-doc-controller.ts';
import type {
  CommunityHubDigestCadence,
  CommunityHubPreferences,
  CommunityHubTabKey,
} from './community-hub-preferences.ts';
import { QaCanonController } from './community-hub-qa-controller.ts';
import {
  getVisibleFocusableElements,
  restoreOverlayTriggerFocus,
  scheduleOverlayInitialFocus,
} from './community-hub-overlay.ts';
import type { MediaLibraryKindFilter, MediaLibraryScopeFilter } from './community-media-library.ts';

export interface CommunityHubControllerHost {
  doc: Document;
  sanitizer: DomSanitizer;
  preferences: CommunityHubPreferences;
  postTypeIdByCode: Map<string, string>;
  forumSpaceIdByForumId: Map<string, string>;
  authoredPostIds: Set<string>;
  repliesByRootPostId: Map<string, CommunityCommonsReply[]>;
  attachmentsByPostId: Map<string, CommunityAttachmentItem[]>;
  getSpaceName: () => string;
  getScopeSpaceId: () => string | null;
  getIsOfflineDemoMode: () => boolean;
  getAuthorizedForums: () => ReadonlyArray<AuthorizedForumOption>;
  getAllowedForumIDs: () => ReadonlyArray<string>;
  getLoadedTopicTags: () => ReadonlyArray<LiveForumTopicTagRow>;
  getActiveSpaceFilter: () => CommunitySpaceFilterId;
  getActiveTopicFilter: () => string | null;
  getCommonsItems: () => ReadonlyArray<CommunityCommonsItem>;
  setCommonsItems: (next: CommunityCommonsItem[]) => void;
  getAskShareAttachments: () => DraftCommunityAttachment[];
  setAskShareAttachments: (next: DraftCommunityAttachment[]) => void;
  setStreamActionError: (msg: string | null) => void;
  clearInlineReplyDraft: (itemId: string) => void;
  onItemsChanged: () => void;
  onMediaChanged: () => void;
  onClearSynthesis: () => void;
  onAskShareCreated: (created: {
    entryType: AskShareEntryType;
    newItem: CommunityCommonsItem;
    resolvedForumId: string | null;
  }) => void;
  onInspectDeflection: (qaId: string) => void;
  captureTrigger: () => HTMLElement | null;
  getDetailDialog: () => ElementRef<HTMLElement> | undefined;
  getAskShareDialog: () => ElementRef<HTMLElement> | undefined;
  getDigestDialog: () => ElementRef<HTMLElement> | undefined;
  markForCheck: () => void;
}

export interface CommunityHubControllers {
  qa: QaCanonController;
  livingDocs: LivingDocController;
  digest: DigestDrawerController;
  detail: DetailSheetController;
  askShare: AskShareComposerController;
}

export function createCommunityHubControllers(
  host: CommunityHubControllerHost,
): CommunityHubControllers {
  const qa = new QaCanonController({
    allowedForumIDs: host.getAllowedForumIDs,
    authorizedForums: host.getAuthorizedForums,
    activeSpaceFilter: host.getActiveSpaceFilter,
    postTypeIdByCode: host.postTypeIdByCode,
    onItemsChanged: host.onItemsChanged,
    markForCheck: host.markForCheck,
  });

  const livingDocs = new LivingDocController({
    sanitizer: host.sanitizer,
    onItemsChanged: host.onItemsChanged,
    markForCheck: host.markForCheck,
  });

  const detail = new DetailSheetController({
    doc: host.doc,
    commonsItems: host.getCommonsItems,
    setCommonsItems: host.setCommonsItems,
    livingDocItems: () => livingDocs.items,
    authorizedForums: host.getAuthorizedForums,
    forumSpaceIdByForumId: host.forumSpaceIdByForumId,
    postTypeIdByCode: host.postTypeIdByCode,
    authoredPostIds: host.authoredPostIds,
    repliesByRootPostId: host.repliesByRootPostId,
    attachmentsByPostId: host.attachmentsByPostId,
    setStreamActionError: host.setStreamActionError,
    clearInlineReplyDraft: host.clearInlineReplyDraft,
    onMediaChanged: host.onMediaChanged,
    onClearSynthesis: host.onClearSynthesis,
    captureTrigger: host.captureTrigger,
    scheduleFocus: () => scheduleOverlayInitialFocus(() => host.getDetailDialog()?.nativeElement, host.doc),
    restoreFocus: (trigger) => restoreOverlayTriggerFocus(trigger, '.mjc-inspect-btn', host.doc),
    markForCheck: host.markForCheck,
  });

  const digest = new DigestDrawerController({
    spaceName: host.getSpaceName,
    allowedForumIDs: host.getAllowedForumIDs,
    scopeSpaceId: host.getScopeSpaceId,
    commonsItems: host.getCommonsItems,
    activeTopicFilter: host.getActiveTopicFilter,
    preferences: host.preferences,
    captureTrigger: host.captureTrigger,
    scheduleFocus: () => scheduleOverlayInitialFocus(() => host.getDigestDialog()?.nativeElement, host.doc),
    restoreFocus: (trigger) => restoreOverlayTriggerFocus(trigger, '#mjc-header-digest-btn', host.doc),
    openDetailItem: (sourceItemId) => detail.open(sourceItemId),
    markForCheck: host.markForCheck,
  });

  const askShare = new AskShareComposerController({
    isOfflineDemoMode: host.getIsOfflineDemoMode,
    authorizedForums: host.getAuthorizedForums,
    allowedForumIDs: host.getAllowedForumIDs,
    loadedTopicTags: host.getLoadedTopicTags,
    activeSpaceFilter: host.getActiveSpaceFilter,
    qaCanonItems: () => qa.items,
    commonsItems: host.getCommonsItems,
    postTypeIdByCode: host.postTypeIdByCode,
    attachmentsByPostId: host.attachmentsByPostId,
    getAttachments: host.getAskShareAttachments,
    setAttachments: host.setAskShareAttachments,
    onCreated: host.onAskShareCreated,
    onInspectDeflection: host.onInspectDeflection,
    captureTrigger: host.captureTrigger,
    scheduleFocus: () => scheduleOverlayInitialFocus(() => host.getAskShareDialog()?.nativeElement, host.doc),
    restoreFocus: (trigger) => restoreOverlayTriggerFocus(trigger, '#mjc-header-ask-share-btn', host.doc),
    markForCheck: host.markForCheck,
  });

  return { qa, livingDocs, digest, detail, askShare };
}

export interface RestoredHubPreferences {
  activeTabKey: CommunityHubTabKey | null;
  porchCollapsed: boolean;
  digestCadence: CommunityHubDigestCadence | null;
  activeTopicFilter: string | null;
  mediaLibraryKindFilter: MediaLibraryKindFilter | null;
  mediaLibraryScopeFilter: MediaLibraryScopeFilter | null;
}

export function readRestoredHubPreferences(
  preferences: CommunityHubPreferences,
  validTabKeys: ReadonlyArray<CommunityHubTabKey>,
): RestoredHubPreferences {
  const savedTab = preferences.GetActiveTab();
  return {
    activeTabKey: savedTab && validTabKeys.includes(savedTab) ? savedTab : null,
    porchCollapsed: preferences.GetPorchCollapsed(true),
    digestCadence: preferences.GetDigestCadence() ?? null,
    activeTopicFilter: preferences.GetActiveTopicFilter() ?? null,
    mediaLibraryKindFilter: preferences.GetMediaLibraryKind() ?? null,
    mediaLibraryScopeFilter: preferences.GetMediaLibraryScope() ?? null,
  };
}

export async function fetchHubArtifactCatalog(): Promise<AccessibleArtifactCatalogItem[] | null> {
  const provider = Metadata.Provider;
  const user = provider?.CurrentUser;
  if (!provider || !user) {
    return null;
  }
  const entityId = new Metadata().EntityByName('MJ: Artifacts')?.ID;
  return LoadAccessibleArtifactsCatalog(RunView.FromMetadataProvider(provider), user, entityId);
}

export function handleOverlayTabTrap(
  event: KeyboardEvent,
  dialogEl: HTMLElement | undefined,
  doc: Document,
): void {
  if (event.key !== 'Tab' || !dialogEl) {
    return;
  }
  const focusables = getVisibleFocusableElements(dialogEl);
  if (focusables.length === 0) {
    event.preventDefault();
    dialogEl.focus();
    return;
  }
  const active = doc?.activeElement instanceof HTMLElement ? doc.activeElement : null;
  const nextTarget = ComputeNextTrapFocusTarget(focusables, active, event.shiftKey);
  if (nextTarget) {
    event.preventDefault();
    nextTarget.focus();
  }
}

export function populateMapFromEntries(
  target: Map<string, string>,
  entries: ReadonlyArray<[string, string]>,
): void {
  target.clear();
  for (const [k, v] of entries) {
    target.set(k, v);
  }
}
