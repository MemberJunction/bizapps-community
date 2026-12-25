import { Metadata } from '@memberjunction/core';
import type { CommunityAttachmentItem } from '@mj-biz-apps/community-core';
import type { DraftCommunityAttachment } from './community-attachment-picker.ts';
import type {
  CommunityArtifactViewerRequest,
  ResolvedCommunityArtifactMetadata,
} from './community-artifact-viewer.ts';
import {
  GraduateStreamItem,
  type AuthorizedForumOption,
  type CommunityCommonsItem,
  type CommunityCommonsReply,
} from './community-hub-commons.ts';
import { buildRelatedDetailItems } from './community-hub-digest.ts';
import { submitDetailReplyViaHub } from './community-hub-interactions-coordinator.ts';
import type { CommunityHubLivingDocItem } from './community-hub-models.ts';
import { GraduateThreadViaProvider } from './community-hub-mutations.ts';
import { buildDetailArtifactRequestFromItem } from './community-hub-overlay.ts';

export interface DetailSheetHostContext {
  doc: Document;
  commonsItems: () => ReadonlyArray<CommunityCommonsItem>;
  setCommonsItems: (next: CommunityCommonsItem[]) => void;
  livingDocItems: () => ReadonlyArray<CommunityHubLivingDocItem>;
  authorizedForums: () => ReadonlyArray<AuthorizedForumOption>;
  forumSpaceIdByForumId: ReadonlyMap<string, string>;
  postTypeIdByCode: Map<string, string>;
  authoredPostIds: Set<string>;
  repliesByRootPostId: Map<string, CommunityCommonsReply[]>;
  attachmentsByPostId: Map<string, CommunityAttachmentItem[]>;
  setStreamActionError: (msg: string | null) => void;
  clearInlineReplyDraft: (itemId: string) => void;
  onMediaChanged: () => void;
  onClearSynthesis: () => void;
  captureTrigger: () => HTMLElement | null;
  scheduleFocus: () => void;
  restoreFocus: (trigger: HTMLElement | null) => void;
  markForCheck: () => void;
}

export class DetailSheetController {
  public itemId: string | null = null;
  public replyText = '';
  public replyAttachments: DraftCommunityAttachment[] = [];
  public replyAttachmentError: string | null = null;
  public actionMessage: string | null = null;
  public errorMessage: string | null = null;
  public artifactRequest: CommunityArtifactViewerRequest | null = null;
  public artifactMetadata: ResolvedCommunityArtifactMetadata | null = null;

  private lastTrigger: HTMLElement | null = null;
  private cachedDetailArtifactRequestKey: string | null = null;
  private cachedDetailArtifactRequest: CommunityArtifactViewerRequest | null = null;
  private readonly host: DetailSheetHostContext;

  constructor(host: DetailSheetHostContext) {
    this.host = host;
  }

  public get item(): CommunityCommonsItem | null {
    if (!this.itemId) {
      return null;
    }
    return this.host.commonsItems().find((i) => i.id === this.itemId) ?? null;
  }

  public get relatedItems(): ReadonlyArray<CommunityCommonsItem> {
    return buildRelatedDetailItems(this.item, this.host.commonsItems());
  }

  public get isArtifactViewerOpen(): boolean {
    return this.artifactRequest !== null;
  }

  public resetTransient(): void {
    this.itemId = null;
    this.replyText = '';
    this.replyAttachments = [];
    this.replyAttachmentError = null;
    this.actionMessage = null;
    this.errorMessage = null;
  }

  public buildArtifactRequest(item: CommunityCommonsItem): CommunityArtifactViewerRequest {
    const built = buildDetailArtifactRequestFromItem(item);
    if (this.cachedDetailArtifactRequest && this.cachedDetailArtifactRequestKey === built.key) {
      return this.cachedDetailArtifactRequest;
    }
    this.cachedDetailArtifactRequestKey = built.key;
    this.cachedDetailArtifactRequest = built.request;
    return built.request;
  }

  public openArtifactViewerForItem(item: CommunityCommonsItem): void {
    this.openArtifactViewerDrawer(this.buildArtifactRequest(item), item.artifactMetadata ?? null);
  }

  public openArtifactViewerDrawer(
    request: CommunityArtifactViewerRequest,
    metadata?: ResolvedCommunityArtifactMetadata | null,
  ): void {
    this.artifactRequest = request;
    this.artifactMetadata =
      metadata !== undefined
        ? metadata
        : (this.host.livingDocItems().find((d) => d.id === request.postId)?.artifactMetadata ?? null);
    this.host.markForCheck();
  }

  public closeArtifactViewerDrawer(): void {
    if (!this.artifactRequest) {
      return;
    }
    this.artifactRequest = null;
    this.artifactMetadata = null;
    this.host.markForCheck();
  }

  public open(itemId: string): void {
    if (!this.itemId) {
      this.lastTrigger = this.host.captureTrigger();
    }
    this.itemId = itemId;
    this.replyText = '';
    this.actionMessage = null;
    this.errorMessage = null;
    this.host.markForCheck();
    queueMicrotask(() => {
      const hubEl = this.host.doc?.querySelector<HTMLElement>('.mjc-community-hub');
      if (hubEl && typeof hubEl.scrollTo === 'function') {
        hubEl.scrollTo({ top: 0 });
      }
    });
    this.host.scheduleFocus();
  }

  public close(): void {
    const trigger = this.lastTrigger;
    this.lastTrigger = null;
    this.itemId = null;
    this.replyText = '';
    this.actionMessage = null;
    this.errorMessage = null;
    this.host.onClearSynthesis();
    this.host.markForCheck();
    this.host.restoreFocus(trigger);
  }

  public clearForTabSwitch(): void {
    if (!this.itemId) {
      return;
    }
    this.itemId = null;
    this.replyText = '';
    this.actionMessage = null;
    this.errorMessage = null;
  }

  public async submitReply(
    targetItemId?: string,
    replyTextOverride?: string,
    replyAttachmentsOverride?: ReadonlyArray<DraftCommunityAttachment>,
  ): Promise<void> {
    const targetItem = targetItemId
      ? (this.host.commonsItems().find((e) => e.id === targetItemId) ?? null)
      : this.item;
    const text = (replyTextOverride ?? this.replyText).trim();
    if (!targetItem || !text) {
      return;
    }
    if (replyAttachmentsOverride === undefined && this.replyAttachmentError) {
      this.errorMessage = this.replyAttachmentError;
      this.host.setStreamActionError(this.replyAttachmentError);
      this.host.markForCheck();
      return;
    }
    this.actionMessage = null;
    this.errorMessage = null;
    this.host.setStreamActionError(null);
    const outcome = await submitDetailReplyViaHub({
      item: targetItem,
      text,
      drafts: replyAttachmentsOverride ?? this.replyAttachments,
      authorizedForums: this.host.authorizedForums(),
      forumSpaceIdByForumId: this.host.forumSpaceIdByForumId,
      postTypeIdByCode: this.host.postTypeIdByCode,
      authoredPostIds: this.host.authoredPostIds,
      attachmentsByPostId: this.host.attachmentsByPostId,
    });
    if (!outcome.success) {
      const errMsg = outcome.errorMessage ?? 'Failed to save reply on server.';
      this.errorMessage = errMsg;
      this.host.setStreamActionError(errMsg);
      this.host.markForCheck();
      return;
    }
    if (!outcome.offlineFallback) {
      this.host.repliesByRootPostId.set(targetItem.sourcePostId.toLowerCase(), [...outcome.replies]);
    }
    if (outcome.persistedReplyId) {
      this.host.authoredPostIds.add(outcome.persistedReplyId.toLowerCase());
    }
    this.host.setCommonsItems(
      this.host.commonsItems().map((e) =>
        e.id === targetItem.id
          ? { ...e, replies: [...outcome.replies], replyCount: outcome.replyCount }
          : e,
      ),
    );
    this.host.onMediaChanged();
    if (replyTextOverride === undefined) {
      this.replyText = '';
      this.replyAttachments = [];
      this.replyAttachmentError = null;
    } else if (targetItemId) {
      this.host.clearInlineReplyDraft(targetItemId);
    }
    this.actionMessage = outcome.statusMessage ?? 'Reply saved to thread.';
    this.host.markForCheck();
  }

  public async graduateItem(itemId: string): Promise<void> {
    const targetItem = this.host.commonsItems().find((e) => e.id === itemId);
    if (!targetItem || targetItem.graduatedToDeliverable) {
      return;
    }
    this.actionMessage = null;
    this.errorMessage = null;
    this.host.setStreamActionError(null);
    const provider = Metadata.Provider;
    if (!provider) {
      this.host.setCommonsItems(GraduateStreamItem([...this.host.commonsItems()], itemId));
      this.actionMessage = 'Working Group created from this thread.';
      this.host.markForCheck();
      return;
    }
    const result = await GraduateThreadViaProvider({
      rootPostId: targetItem.sourcePostId,
      targetSpaceTypeCode: 'working-group',
      targetSpaceName: `${targetItem.title.slice(0, 80)} — Working Group`,
      seedInitialTaskTitle: `Operationalize: ${targetItem.title.slice(0, 80)}`,
      provider,
    });
    if (!result.success) {
      const errMsg = result.errorMessage ?? 'Failed to start Working Group space.';
      this.errorMessage = errMsg;
      this.host.setStreamActionError(errMsg);
      this.host.markForCheck();
      return;
    }
    this.host.setCommonsItems(
      GraduateStreamItem([...this.host.commonsItems()], itemId, result.promotedToSpaceId),
    );
    this.actionMessage = result.promotedToSpaceId
      ? `Working Group Space created (${result.promotedToSpaceId}).`
      : 'Working Group created from this thread.';
    this.host.markForCheck();
  }
}
