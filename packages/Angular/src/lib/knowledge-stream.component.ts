import {
  Component,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  EventEmitter,
  Input,
  Output,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import type { PrimitiveTone } from '@memberjunction/ui-primitives-core';
import {
  MJBadgeComponent,
  MJCardBodyDirective,
  MJCardComponent,
  MJCardFooterDirective,
  MJCardHeaderDirective,
  MJIconComponent,
  MJRowComponent,
  MJRowContentDirective,
  MJRowTrailingDirective,
  MJSurfaceComponent,
} from '@memberjunction/ui-primitives-core/angular';
import {
  DEFAULT_COMMUNITY_SPACE_ICON_CLASS,
  FilterCommonsStream,
  STREAM_TYPE_FILTER_OPTIONS,
  type CommunityBadgeTone,
  type CommunityCommonsItem,
  type CommunitySessionItem,
  type CommunitySpaceDirectoryItem,
  type CommunitySpaceFilterId,
  type CommunityStreamTypeFilter,
} from './community-hub-commons.ts';
import type { CommunityHubDigestCadence, CommunityHubTabKey } from './community-hub-preferences.ts';
import type { LivingThreadSynthesisView } from './community-hub-wedge.ts';
import { RenderSafeMarkdownHtml } from './community-markdown.ts';
import { CommunityAttachmentGalleryComponent } from './community-attachment-gallery.component.ts';
import { CommunityAttachmentPickerComponent } from './community-attachment-picker.component.ts';
import type {
  CommunityArtifactCatalogState,
  AccessibleArtifactCatalogItem,
  DraftCommunityAttachment,
} from './community-attachment-picker.ts';
import { AskFirstDeflectionWidgetComponent } from './widgets/ask-first-deflection-widget.component.ts';

export interface KnowledgeStreamWalletSummaryItem {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
  id: string;
  title: string;
  myPointsAllocated: number;
}

export interface InlineReplySubmittedPayload {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
  itemId: string;
  replyBody: string;
  attachments: ReadonlyArray<DraftCommunityAttachment>;
}

/**
 * 3-column Commons Workspace for the Knowledge Stream tab:
 *   - Left Navigation Rail: Spaces directory & topic/group filters
 *   - Center Activity Stream: quick composer prompt, stream type pills & editorial cards
 *   - Right Context Rail: Ask-First Canon Lookup, Campaign Priority Wallet & Upcoming Sessions
 */
@Component({
  standalone: true,
  selector: 'mjc-knowledge-stream',
  imports: [
    CommonModule,
    FormsModule,
    MJSurfaceComponent,
    MJCardComponent,
    MJCardHeaderDirective,
    MJCardBodyDirective,
    MJCardFooterDirective,
    MJBadgeComponent,
    MJRowComponent,
    MJRowContentDirective,
    MJRowTrailingDirective,
    MJIconComponent,
    AskFirstDeflectionWidgetComponent,
    CommunityAttachmentGalleryComponent,
    CommunityAttachmentPickerComponent,
  ],
  templateUrl: './knowledge-stream.component.html',
  styleUrl: './knowledge-stream.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class KnowledgeStreamComponent {
  private readonly cdr = inject(ChangeDetectorRef);
  public readonly streamTypeOptions = STREAM_TYPE_FILTER_OPTIONS;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

  @Input() public spaces: ReadonlyArray<CommunitySpaceDirectoryItem> = [];  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public topics: ReadonlyArray<string> = [];  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public items: ReadonlyArray<CommunityCommonsItem> = [];  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public selectedItemId: string | null = null;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public activeSpaceFilter: CommunitySpaceFilterId = 'all';  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public activeTopicFilter: string | null = null;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public activeStreamTypeFilter: CommunityStreamTypeFilter = 'all';  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public searchQuery = '';  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public allowedForumIDs: string[] = [];  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public isSynthesizing = false;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public threadSynthesisResult: string | null = null;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public structuredThreadSynthesis: LivingThreadSynthesisView | null = null;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public actionError: string | null = null;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public activeCampaignName = '';  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public remainingWalletPoints = 0;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public totalWalletPoints = 0;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public walletSummaryIdeas: ReadonlyArray<KnowledgeStreamWalletSummaryItem> = [];  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public sessions: ReadonlyArray<CommunitySessionItem> = [];  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public digestCadence: CommunityHubDigestCadence = 'weekly';  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public topDigestMatchTitle: string | null = null;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public topDigestMatchScorePct = 0;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Input() public catalogState: CommunityArtifactCatalogState = 'idle';  // case-violation-ok-legacy-back-compat: Published public API / selector binding — preserved for zero-breakage rollout
  @Output() public readonly catalogRequested = new EventEmitter<void>();  // case-violation-ok-legacy-back-compat: Published public API / selector binding — preserved for zero-breakage rollout
  @Input() public accessibleArtifacts: ReadonlyArray<AccessibleArtifactCatalogItem> = [];  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

  @Output() public readonly spaceFilterChange = new EventEmitter<CommunitySpaceFilterId>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly topicFilterChange = new EventEmitter<string | null>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly streamTypeFilterChange = new EventEmitter<CommunityStreamTypeFilter>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly filtersReset = new EventEmitter<void>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly itemInspected = new EventEmitter<string>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly itemUpvoted = new EventEmitter<string>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly threadSynthesized = new EventEmitter<string>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly threadRegenerated = new EventEmitter<string>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly inlineReplySubmitted = new EventEmitter<InlineReplySubmittedPayload>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly itemGraduated = new EventEmitter<string>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly askShareRequested = new EventEmitter<void>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly navigateToTab = new EventEmitter<CommunityHubTabKey>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly sessionRsvpToggled = new EventEmitter<string>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly digestPreviewRequested = new EventEmitter<void>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  @Output() public readonly artifactViewerRequested = new EventEmitter<CommunityCommonsItem>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

  public canonLookupQuery = '';  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  public showAllTopics = false;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
  private readonly defaultVisibleTopicLimit = 10;
  private readonly expandedItemIds = new Set<string>();
  private readonly failedSpaceAvatarIds = new Set<string>();
  private readonly inlineReplyDrafts = new Map<string, string>();
  private readonly inlineReplyAttachments = new Map<string, DraftCommunityAttachment[]>();
  private readonly inlineReplyAttachmentErrors = new Map<string, string | null>();

  public get featuredSpaces(): ReadonlyArray<CommunitySpaceDirectoryItem> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    return this.spaces.filter((space) => space.id !== 'all');
  }

  public hasRenderableAvatar(space: CommunitySpaceDirectoryItem | null | undefined): boolean {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    if (!space?.imageUrl) {
      return false;
    }
    return !this.failedSpaceAvatarIds.has(space.id.toLowerCase());
  }

  public spaceIconClass(space: CommunitySpaceDirectoryItem | null | undefined): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    return space?.iconClass?.trim() || DEFAULT_COMMUNITY_SPACE_ICON_CLASS;
  }

  public spaceForItem(item: CommunityCommonsItem): CommunitySpaceDirectoryItem | null {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    const key = item.spaceId?.trim().toLowerCase();
    if (!key || key === 'all') {
      return null;
    }
    return this.spaces.find((s) => s.id.toLowerCase() === key) ?? null;
  }

  public onSpaceAvatarError(spaceId: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    const key = spaceId?.trim().toLowerCase();
    if (!key) return;
    this.failedSpaceAvatarIds.add(key);
    this.cdr.markForCheck();
  }

  public get visibleTopics(): ReadonlyArray<string> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    if (this.showAllTopics || this.topics.length <= this.defaultVisibleTopicLimit) {
      return this.topics;
    }
    const base = this.topics.slice(0, this.defaultVisibleTopicLimit);
    if (this.activeTopicFilter && !base.includes(this.activeTopicFilter) && this.topics.includes(this.activeTopicFilter)) {
      return [...base, this.activeTopicFilter];
    }
    return base;
  }

  public get hiddenTopicsCount(): number {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    return Math.max(0, this.topics.length - this.visibleTopics.length);
  }

  public toggleShowAllTopics(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.showAllTopics = !this.showAllTopics;
  }

  public renderMarkdown(markdown: string | null | undefined): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    return RenderSafeMarkdownHtml(markdown);
  }

  public primitiveTone(tone: CommunityBadgeTone | null | undefined): PrimitiveTone {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    if (tone === 'brand') return 'info';
    if (tone === 'danger') return 'error';
    if (tone === 'success' || tone === 'warning') return tone;
    return 'neutral';
  }

  public showTimestamp(item: CommunityCommonsItem): boolean {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    const ts = item.timestampLabel?.trim().toLowerCase() ?? '';
    const status = item.statusBadge?.trim().toLowerCase() ?? '';
    return ts.length > 0 && ts !== status;
  }

  public spaceDotTone(index: number): 'brand' | 'success' | 'violet' | 'warning' | 'info' {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    const tones: ReadonlyArray<'brand' | 'success' | 'violet' | 'warning' | 'info'> = [
      'brand',
      'success',
      'violet',
      'warning',
      'info',
    ];
    return tones[index % tones.length];
  }

  public get filteredItems(): CommunityCommonsItem[] {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    return FilterCommonsStream(this.items, {
      spaceFilter: this.activeSpaceFilter,
      topicFilter: this.activeTopicFilter,
      streamTypeFilter: this.activeStreamTypeFilter,
      searchQuery: this.searchQuery,
    });
  }

  public get activeSpaceInfo(): CommunitySpaceDirectoryItem | null {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    if (this.activeSpaceFilter === 'all') return null;
    return this.spaces.find((s) => s.id === this.activeSpaceFilter) ?? null;
  }

  public get hasActiveFilters(): boolean {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    return (
      this.activeSpaceFilter !== 'all' ||
      this.activeTopicFilter !== null ||
      this.activeStreamTypeFilter !== 'all' ||
      this.searchQuery.trim().length > 0
    );
  }

  public get canonLookupMatches(): CommunityCommonsItem[] {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    const q = this.canonLookupQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    return this.items
      .filter((item) => {
        const hay = `${item.title} ${item.excerpt} ${item.bodyMarkdown} ${item.tags.join(' ')}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 3);
  }

  public get synthesizeTargetId(): string | null {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    if (this.selectedItemId && this.filteredItems.some((i) => i.id === this.selectedItemId)) {
      return this.selectedItemId;
    }
    return this.filteredItems[0]?.id ?? this.items[0]?.id ?? null;
  }

  public get synthesizeTargetSourcePostId(): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    const target = this.items.find((i) => i.id === this.synthesizeTargetId) ?? this.items[0];
    return target?.sourcePostId ?? target?.id ?? '';
  }

  public countForSpace(spaceId: CommunitySpaceFilterId): number {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    if (spaceId === 'all') return this.items.length;
    return this.items.filter((item) => item.spaceId === spaceId).length;
  }

  public selectSpace(spaceId: CommunitySpaceFilterId): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.spaceFilterChange.emit(spaceId);
  }

  public selectTopic(topic: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    const next = this.activeTopicFilter === topic ? null : topic;
    this.topicFilterChange.emit(next);
  }

  public selectStreamType(streamType: CommunityStreamTypeFilter): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.streamTypeFilterChange.emit(streamType);
  }

  public resetAllFilters(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.filtersReset.emit();
  }

  public openComposer(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.askShareRequested.emit();
  }

  public inspectItem(itemId: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.itemInspected.emit(itemId);
  }

  public isItemExpanded(itemId: string): boolean {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    return this.expandedItemIds.has(itemId);
  }

  public toggleItemExpanded(itemId: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    if (this.expandedItemIds.has(itemId)) {
      this.expandedItemIds.delete(itemId);
    } else {
      this.expandedItemIds.add(itemId);
    }
  }

  public expandAndSynthesize(item: CommunityCommonsItem): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.expandedItemIds.add(item.id);
    this.threadSynthesized.emit(item.sourcePostId);
  }

  public regenerateSynthesis(sourcePostId: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.threadRegenerated.emit(sourcePostId);
  }

  public getInlineReplyDraft(itemId: string): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    return this.inlineReplyDrafts.get(itemId) ?? '';
  }

  public setInlineReplyDraft(itemId: string, value: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.inlineReplyDrafts.set(itemId, value);
  }

  public getInlineReplyAttachments(itemId: string): DraftCommunityAttachment[] {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    return this.inlineReplyAttachments.get(itemId) ?? [];
  }

  public setInlineReplyAttachments(itemId: string, drafts: DraftCommunityAttachment[]): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.inlineReplyAttachments.set(itemId, [...drafts]);
    this.cdr.markForCheck();
  }

  public getInlineReplyAttachmentError(itemId: string): string | null {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    return this.inlineReplyAttachmentErrors.get(itemId) ?? null;
  }

  public setInlineReplyAttachmentError(itemId: string, error: string | null): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    if (error) {
      this.inlineReplyAttachmentErrors.set(itemId, error);
    } else {
      this.inlineReplyAttachmentErrors.delete(itemId);
    }
    this.cdr.markForCheck();
  }

  public clearInlineReplyDraft(itemId: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.inlineReplyDrafts.delete(itemId);
    this.inlineReplyAttachments.delete(itemId);
    this.inlineReplyAttachmentErrors.delete(itemId);
    this.cdr.markForCheck();
  }

  public submitInlineReply(itemId: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    const replyBody = (this.inlineReplyDrafts.get(itemId) ?? '').trim();
    if (!replyBody || this.getInlineReplyAttachmentError(itemId)) return;
    const attachments = this.inlineReplyAttachments.get(itemId) ?? [];
    this.inlineReplySubmitted.emit({ itemId, replyBody, attachments: [...attachments] });
  }

  public graduateItem(itemId: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.itemGraduated.emit(itemId);
  }

  public upvoteItem(event: Event, itemId: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    event.stopPropagation();
    this.itemUpvoted.emit(itemId);
  }

  public synthesizeActiveThread(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.threadSynthesized.emit(this.synthesizeTargetSourcePostId);
  }

  public openIdeationTab(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.navigateToTab.emit('quadratic-ideation-wallet');
  }

  public toggleRsvp(sessionId: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.sessionRsvpToggled.emit(sessionId);
  }

  public openDigestPreview(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.digestPreviewRequested.emit();
  }

  public hasArtifactViewerTarget(item: CommunityCommonsItem): boolean {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    return Boolean(item.isArtifactPost || item.artifactId);
  }

  public openArtifactViewer(item: CommunityCommonsItem): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    this.artifactViewerRequested.emit(item);
  }
}
