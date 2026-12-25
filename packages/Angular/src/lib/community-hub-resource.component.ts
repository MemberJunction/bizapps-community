import {
  Component, ChangeDetectionStrategy, ChangeDetectorRef, ElementRef, EventEmitter,
  HostListener, Input, OnChanges, OnInit, Output, type SimpleChanges,
  ViewChild, ViewChildren, QueryList, inject,
} from '@angular/core';
import { CommonModule, DOCUMENT } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer } from '@angular/platform-browser';
import { CompositeKey, Metadata, type UserInfo } from '@memberjunction/core';
import { RegisterClass, UUIDsEqual } from '@memberjunction/global';
import { BaseResourceComponent } from '@memberjunction/ng-shared';
import { MJButtonDirective, MJPageLayoutComponent, MJPageBodyComponent } from '@memberjunction/ng-ui-components';
import { CommunityButtonPressedDirective } from './community-button-pressed.directive.ts';
import type { ResourceData } from '@memberjunction/core-entities';
import type { CommunityAttachmentItem } from '@mj-biz-apps/community-core';
import { CommunityArtifactViewerComponent } from './community-artifact-viewer.component.ts';
import { CommunityAttachmentGalleryComponent } from './community-attachment-gallery.component.ts';
import { CommunityAttachmentPickerComponent } from './community-attachment-picker.component.ts';
import type {
  AccessibleArtifactCatalogItem,
  CommunityArtifactCatalogState,
  DraftCommunityAttachment,
} from './community-attachment-picker.ts';
import { CommunityHubPreferences, type CommunityHubTabKey } from './community-hub-preferences.ts';
import type { LivingThreadSynthesisView } from './community-hub-wedge.ts';
import { PersistIdeaAllocationAtomic, type IdeaAllocationAggregateRow } from './community-hub-ideation.ts';
import {
  BuildDynamicSpaceDirectory, BuildEditorialPorchHighlights, COMMUNITY_SPACES_DIRECTORY,
  DEFAULT_COMMUNITY_SPACE_ICON_CLASS, FindMatchedCanonQuestion,
  SanitizeCommunitySpaceColor, SanitizeCommunitySpaceIconClass, SanitizeCommunitySpaceImageUrl,
  type AskShareEntryType, type AuthorizedForumOption, type CommunityCommonsItem,
  type CommunityCommonsReply, type CommunityFeaturedHighlight, type CommunitySessionItem,
  type CommunitySpaceDirectoryItem, type CommunitySpaceFilterId, type CommunitySpaceRowProjection,
  type CommunityStreamTypeFilter, type LiveForumTopicTagRow, type MatchedCanonQuestion,
} from './community-hub-commons.ts';
import { executeThreadSynthesis, loadGraduatedWorkingSpaceRecord } from './community-hub-actions-service.ts';
import { AskShareComposerController, buildCreatedAskShareEntries } from './community-hub-ask-share.ts';
import {
  createCommunityHubControllers, fetchHubArtifactCatalog, handleOverlayTabTrap,
  populateMapFromEntries, readRestoredHubPreferences,
} from './community-hub-controller-wiring.ts';
import { DetailSheetController } from './community-hub-detail-controller.ts';
import { DigestDrawerController, resolveRovingListNextIndex } from './community-hub-digest.ts';
import { buildSeededHubFallbackState } from './community-hub-fallback.ts';
import {
  computeCampaignWalletSummary, computePointsSpentOnOtherIdeas, computeSelectedIdeaPointPresets,
  filterVisibleIdeationItems, proposeIdeaViaProvider, resolveActiveCampaign,
} from './community-hub-ideation-state.ts';
import { buildMergedCommonsItems, toggleCommonsItemUpvote } from './community-hub-interactions-coordinator.ts';
import { LivingDocController } from './community-hub-living-doc-controller.ts';
import {
  COMMUNITY_HUB_TABS, type CommunityHubCampaign, type CommunityHubFeedPost,
  type CommunityHubIdeaItem, type CommunityHubLivingDocItem,
  type CommunityHubQACanonItem, type CommunityHubTabDefinition,
} from './community-hub-models.ts';
import { QaCanonController } from './community-hub-qa-controller.ts';
import {
  canStepIdeaVote, computeIdeaNextVoteDeltaCost, computeSteppedIdeaAllocation,
  upsertLocalUserAllocation,
} from './community-hub-qa-ideation.ts';
import { loadLiveHubState, type LiveHubLoadResult } from './community-hub-state-loader.ts';
import { KnowledgeStreamComponent, type KnowledgeStreamWalletSummaryItem } from './knowledge-stream.component.ts';
import { QaCanonWorkbenchComponent } from './qa-canon-workbench.component.ts';
import { LivingCoAuthoringComponent } from './living-co-authoring.component.ts';
import {
  BuildMediaLibraryEntries, type MediaLibraryEntry,
  type MediaLibraryKindFilter, type MediaLibraryScopeFilter,
} from './community-media-library.ts';
import { CommunityMediaLibraryComponent } from './community-media-library.component.ts';
import { RenderSafeMarkdownHtml, StripMarkdownToPlainText } from './community-markdown.ts';
import { ComputeQuadraticEffectiveVotes, type IdeationWalletSummary } from './community-hub-workbench.ts';
import { QuadraticVotingSliderComponent } from './widgets/quadratic-voting-slider.component.ts';

export {
  COMMUNITY_HUB_TABS,
  type CommunityHubCampaign,
  type CommunityHubFeedPost,
  type CommunityHubIdeaItem,
  type CommunityHubLivingDocItem,
  type CommunityHubQACanonItem,
  type CommunityHubTabDefinition,
};

/**
 * Top-level Community Hub resource (`Application.DefaultNavItems[].DriverClass` =
 * `'CommunityHubResource'` in `metadata/applications/.applications.json`).
 * Thin orchestration shell delegating Ask/Share, digest, detail, Q&A, living docs,
 * ideation, and multi-wave loading to cohesive `community-hub-*.ts` modules.
 */
@RegisterClass(BaseResourceComponent, 'CommunityHubResource')
@Component({
  standalone: true,
  selector: 'mjc-community-hub-resource',
  imports: [
    CommonModule,
    FormsModule,
    MJButtonDirective,
    CommunityButtonPressedDirective,
    MJPageLayoutComponent,
    MJPageBodyComponent,
    KnowledgeStreamComponent,
    QaCanonWorkbenchComponent,
    LivingCoAuthoringComponent,
    QuadraticVotingSliderComponent,
    CommunityArtifactViewerComponent,
    CommunityAttachmentGalleryComponent,
    CommunityAttachmentPickerComponent,
    CommunityMediaLibraryComponent,
  ],
  templateUrl: './community-hub-resource.component.html',
  styleUrl: './community-hub-resource.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CommunityHubResource extends BaseResourceComponent implements OnInit, OnChanges {
  @Input() public ScopeSpaceId: string | null = null;
  @Input() public ScopeForumId: string | null = null;
  @Input() public InitialTabKey: CommunityHubTabKey | null = null;
  @Input() public EmbeddedMode = false;
  @Input() public ShowTabBar = true;
  @Output() public readonly embeddedTabRequested = new EventEmitter<CommunityHubTabKey>();
  @Output() public readonly graduatedSpaceOpened = new EventEmitter<{ spaceId: string }>();

  public readonly tabs = COMMUNITY_HUB_TABS;
  public readonly spaceDirectory = COMMUNITY_SPACES_DIRECTORY.filter((s) => s.id !== 'all');
  public activeTabKey: CommunityHubTabKey = COMMUNITY_HUB_TABS[0].key;
  public focusedTabKey: CommunityHubTabKey = COMMUNITY_HUB_TABS[0].key;
  public activeSection: 'hub' | 'spaces' = 'hub';
  public embeddedCollaborationMode = false;
  public activeGraduatedSpaceId: string | null = null;
  public graduatedSpaceRecord: CommunitySpaceRowProjection | null = null;
  public isLoadingGraduatedSpace = false;

  public spaceName = 'MemberJunction Community';
  public activeHeaderSpace: CommunitySpaceDirectoryItem | null = null;
  public isOfflineDemoMode = false;
  public authorizedForums: AuthorizedForumOption[] = [];
  public allowedForumIDs: string[] = [];
  public feedPosts: CommunityHubFeedPost[] = [];
  public selectedFeedPostId: string | null = null;
  public threadSynthesisResult: string | null = null;
  public structuredThreadSynthesis: LivingThreadSynthesisView | null = null;
  public isSynthesizingFeed = false;

  public headerSearchQuery = '';
  public porchCollapsed = true;
  public commonsItems: CommunityCommonsItem[] = [];
  public streamSpaces: CommunitySpaceDirectoryItem[] = [];
  public streamTopics: string[] = [];
  public loadedTopicTags: LiveForumTopicTagRow[] = [];
  public activeSpaceFilter: CommunitySpaceFilterId = 'all';
  public activeTopicFilter: string | null = null;
  public activeStreamTypeFilter: CommunityStreamTypeFilter = 'all';
  public sessions: CommunitySessionItem[] = [];
  public isHubLoading = true;
  public catalogState: CommunityArtifactCatalogState = 'idle';
  public hubLoadError: string | null = null;
  public streamActionError: string | null = null;

  public askShareAttachments: DraftCommunityAttachment[] = [];
  public accessibleArtifacts: AccessibleArtifactCatalogItem[] = [];

  public campaigns: CommunityHubCampaign[] = [];
  public selectedCampaignId: string | null = null;
  public ideationItems: CommunityHubIdeaItem[] = [];
  public allUserAllocations: IdeaAllocationAggregateRow[] = [];
  public selectedIdeaId: string | null = null;
  public focusedIdeaId: string | null = null;
  public ideationErrorMessage: string | null = null;
  public ideationLoadFailed = false;
  public showIdeaComposer = false;
  public newIdeaTitle = '';
  public newIdeaSummary = '';
  public persistenceErrorMessage: string | null = null;

  public mediaLibraryEntries: MediaLibraryEntry[] = [];
  public mediaLibraryKindFilter: MediaLibraryKindFilter = 'all';
  public mediaLibraryScopeFilter: MediaLibraryScopeFilter = 'all';
  public mediaLibrarySearchQuery = '';

  private readonly failedHeaderAvatarUrls = new Set<string>();
  private readonly postTypeIdByCode = new Map<string, string>();
  private readonly userAddedCommonsItems: CommunityCommonsItem[] = [];
  private readonly forumSpaceIdByForumId = new Map<string, string>();
  private readonly spaceNameById = new Map<string, string>();
  private readonly repliesByRootPostId = new Map<string, CommunityCommonsReply[]>();
  private readonly upvotedPostIds = new Set<string>();
  private readonly tagNamesByPostId = new Map<string, string[]>();
  private readonly attachmentsByPostId = new Map<string, CommunityAttachmentItem[]>();
  private readonly authoredPostIds = new Set<string>();
  private readonly preferences = new CommunityHubPreferences();
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly doc = inject(DOCUMENT);

  private currentUserId: string | null = null;
  private previousSpaceFilterBeforeWorkingSpace: CommunitySpaceFilterId | null = null;
  private loadHubStateVersion = 0;
  private isInitialized = false;

  @ViewChildren('tabButton') private tabButtons!: QueryList<ElementRef<HTMLButtonElement>>;
  @ViewChildren('ideaButton') private ideaButtons!: QueryList<ElementRef<HTMLButtonElement>>;
  @ViewChild('detailSheetDialog') private detailSheetDialog?: ElementRef<HTMLElement>;
  @ViewChild('askShareDialog') private askShareDialog?: ElementRef<HTMLElement>;
  @ViewChild('digestDrawerDialog') private digestDrawerDialog?: ElementRef<HTMLElement>;
  @ViewChild(KnowledgeStreamComponent) private knowledgeStreamRef?: KnowledgeStreamComponent;

  private readonly controllers = createCommunityHubControllers({
    doc: this.doc,
    sanitizer: this.sanitizer,
    preferences: this.preferences,
    postTypeIdByCode: this.postTypeIdByCode,
    forumSpaceIdByForumId: this.forumSpaceIdByForumId,
    authoredPostIds: this.authoredPostIds,
    repliesByRootPostId: this.repliesByRootPostId,
    attachmentsByPostId: this.attachmentsByPostId,
    getSpaceName: () => this.spaceName,
    getScopeSpaceId: () => this.ScopeSpaceId,
    getIsOfflineDemoMode: () => this.isOfflineDemoMode,
    getAuthorizedForums: () => this.authorizedForums,
    getAllowedForumIDs: () => this.allowedForumIDs,
    getLoadedTopicTags: () => this.loadedTopicTags,
    getActiveSpaceFilter: () => this.activeSpaceFilter,
    getActiveTopicFilter: () => this.activeTopicFilter,
    getCommonsItems: () => this.commonsItems,
    setCommonsItems: (next) => {
      this.commonsItems = next;
    },
    getAskShareAttachments: () => this.askShareAttachments,
    setAskShareAttachments: (next) => {
      this.askShareAttachments = next;
    },
    setStreamActionError: (msg) => {
      this.streamActionError = msg;
    },
    clearInlineReplyDraft: (itemId) => this.knowledgeStreamRef?.clearInlineReplyDraft(itemId),
    onItemsChanged: () => this.rebuildCommonsItems(),
    onMediaChanged: () => this.rebuildMediaLibraryEntries(),
    onClearSynthesis: () => {
      this.structuredThreadSynthesis = null;
    },
    onAskShareCreated: (created) => this.handleAskShareCreated(created),
    onInspectDeflection: (qaId) => this.inspectAskShareDeflection(qaId),
    captureTrigger: () => this.captureTrigger(),
    getDetailDialog: () => this.detailSheetDialog,
    getAskShareDialog: () => this.askShareDialog,
    getDigestDialog: () => this.digestDrawerDialog,
    markForCheck: () => this.cdr.markForCheck(),
  });
  public readonly qa: QaCanonController = this.controllers.qa;
  public readonly livingDocs: LivingDocController = this.controllers.livingDocs;
  public readonly digest: DigestDrawerController = this.controllers.digest;
  public readonly detail: DetailSheetController = this.controllers.detail;
  public readonly askShare: AskShareComposerController = this.controllers.askShare;

  public get hasActiveCampaign(): boolean {
    return this.campaigns.length > 0;
  }

  public get activeCampaign(): CommunityHubCampaign {
    return resolveActiveCampaign({
      campaigns: this.campaigns,
      selectedCampaignId: this.selectedCampaignId,
      isOfflineDemoMode: this.isOfflineDemoMode,
    });
  }

  public get visibleIdeationItems(): CommunityHubIdeaItem[] {
    return filterVisibleIdeationItems(this.ideationItems, this.activeCampaign.id);
  }

  public get walletSummary(): IdeationWalletSummary {
    return computeCampaignWalletSummary({
      hasActiveCampaign: this.hasActiveCampaign,
      isOfflineDemoMode: this.isOfflineDemoMode,
      visibleItems: this.visibleIdeationItems,
      budgetPoints: this.activeCampaign.budgetPoints,
    });
  }

  public get remainingWalletPoints(): number {
    return this.walletSummary.remainingPoints;
  }

  public get selectedIdeaPointPresets(): number[] {
    return computeSelectedIdeaPointPresets({
      selectedIdea: this.selectedIdeaItem,
      activeCampaign: this.activeCampaign,
      currentPoints: this.pointsOnSelectedIdea,
      remainingBudget: this.remainingWalletPoints,
    });
  }

  public get walletSummaryIdeas(): ReadonlyArray<KnowledgeStreamWalletSummaryItem> {
    return this.visibleIdeationItems.map((i) => ({
      id: i.id,
      title: i.title,
      myPointsAllocated: i.myPointsAllocated,
    }));
  }

  public get matchedCanonQuestion(): MatchedCanonQuestion | null {
    return FindMatchedCanonQuestion(this.headerSearchQuery, this.qa.items, this.commonsItems);
  }

  public get featuredHighlights(): ReadonlyArray<CommunityFeaturedHighlight> {
    return BuildEditorialPorchHighlights({
      commonsItems: this.commonsItems,
      qaCanonItems: this.qa.items,
      livingDocItems: this.livingDocs.items,
    });
  }

  public get hasActiveOverlay(): boolean {
    return Boolean(this.askShare.isOpen || this.digest.isDrawerOpen || this.detail.isArtifactViewerOpen);
  }

  public get activeCurrentUser(): UserInfo | null {
    return Metadata.Provider?.CurrentUser ?? null;
  }

  public renderMarkdown(markdown: string | null | undefined): string {
    return RenderSafeMarkdownHtml(markdown);
  }

  public stripMarkdown(markdown: string | null | undefined): string {
    return StripMarkdownToPlainText(markdown);
  }

  public get selectedFeedPost(): CommunityHubFeedPost | null {
    return this.feedPosts.find((p) => p.id === this.selectedFeedPostId) ?? this.feedPosts[0] ?? null;
  }

  public get selectedIdeaItem(): CommunityHubIdeaItem | null {
    return this.ideationItems.find((i) => i.id === this.selectedIdeaId) ?? null;
  }

  public get pointsOnSelectedIdea(): number {
    return this.selectedIdeaItem?.myPointsAllocated ?? 0;
  }

  public get pointsOnOtherIdeas(): number {
    return computePointsSpentOnOtherIdeas({
      ideationItems: this.ideationItems,
      activeCampaignId: this.activeCampaign.id,
      allUserAllocations: this.allUserAllocations,
      selectedIdeaId: this.selectedIdeaId,
    });
  }

  public get headerSpaceAvatarUrl(): string | null {
    const url = this.activeHeaderSpace?.imageUrl ?? null;
    return !url || this.failedHeaderAvatarUrls.has(url) ? null : url;
  }

  public get headerSpaceIconClass(): string | null {
    return this.activeHeaderSpace?.iconClass ?? null;
  }

  public get headerSpaceColor(): string | null {
    return this.activeHeaderSpace?.color ?? null;
  }

  public onHeaderAvatarError(url: string): void {
    if (!url) return;
    this.failedHeaderAvatarUrls.add(url);
    this.cdr.markForCheck();
  }

  public get graduatedSpaceAvatarUrl(): string | null {
    const url = SanitizeCommunitySpaceImageUrl(this.graduatedSpaceRecord?.ImageURL);
    return !url || this.failedHeaderAvatarUrls.has(url) ? null : url;
  }

  public get graduatedSpaceIconClass(): string {
    return SanitizeCommunitySpaceIconClass(this.graduatedSpaceRecord?.IconClass) ?? DEFAULT_COMMUNITY_SPACE_ICON_CLASS;
  }

  public get graduatedSpaceColor(): string | null {
    return SanitizeCommunitySpaceColor(this.graduatedSpaceRecord?.Color);
  }

  public override ngOnInit(): void {
    super.ngOnInit();
    queueMicrotask(() => {
      this.NotifyLoadStarted();
      this.isInitialized = true;
      this.restoreUserPreferences();
      if (this.InitialTabKey && this.tabs.some((t) => t.key === this.InitialTabKey)) {
        this.activeTabKey = this.InitialTabKey;
        this.focusedTabKey = this.InitialTabKey;
      }
      void this.loadHubState().finally(() => this.NotifyLoadComplete());
    });
  }

  public ngOnChanges(changes: SimpleChanges): void {
    if (changes['InitialTabKey'] && this.InitialTabKey && this.tabs.some((t) => t.key === this.InitialTabKey)) {
      this.activeTabKey = this.InitialTabKey;
      this.focusedTabKey = this.InitialTabKey;
      this.cdr.markForCheck();
    }
    if (this.isInitialized && (changes['ScopeSpaceId'] || changes['ScopeForumId'])) {
      void this.loadHubState();
    }
  }

  private restoreUserPreferences(): void {
    const saved = readRestoredHubPreferences(
      this.preferences,
      this.tabs.map((t) => t.key),
    );
    if (saved.activeTabKey) {
      this.activeTabKey = saved.activeTabKey;
      this.focusedTabKey = saved.activeTabKey;
    }
    this.porchCollapsed = saved.porchCollapsed;
    if (saved.digestCadence) this.digest.cadence = saved.digestCadence;
    if (saved.activeTopicFilter) this.activeTopicFilter = saved.activeTopicFilter;
    if (saved.mediaLibraryKindFilter) this.mediaLibraryKindFilter = saved.mediaLibraryKindFilter;
    if (saved.mediaLibraryScopeFilter) this.mediaLibraryScopeFilter = saved.mediaLibraryScopeFilter;
  }

  private rebuildMediaLibraryEntries(): void {
    this.mediaLibraryEntries = BuildMediaLibraryEntries({
      commonsItems: this.commonsItems,
      currentUserId: this.currentUserId,
      authoredPostIds: this.authoredPostIds,
      spaceNameById: this.spaceNameById,
      isOfflineDemoMode: this.isOfflineDemoMode,
    });
  }

  private rebuildCommonsItems(): void {
    this.commonsItems = buildMergedCommonsItems({
      feedPosts: this.feedPosts,
      qaCanonItems: this.qa.items,
      ideationItems: this.ideationItems,
      livingDocItems: this.livingDocs.items,
      userAddedCommonsItems: this.userAddedCommonsItems,
      isOfflineDemoMode: this.isOfflineDemoMode,
      upvotedPostIds: this.upvotedPostIds,
      repliesByRootPostId: this.repliesByRootPostId,
      tagNamesByPostId: this.tagNamesByPostId,
      attachmentsByPostId: this.attachmentsByPostId,
      spaceNameById: this.spaceNameById,
      forumSpaceIdByForumId: this.forumSpaceIdByForumId,
    });
    this.rebuildMediaLibraryEntries();
    void this.digest.refreshPreview();
  }

  private resetTransientSpaceState(): void {
    this.userAddedCommonsItems.length = 0;
    this.forumSpaceIdByForumId.clear();
    this.spaceNameById.clear();
    this.activeHeaderSpace = null;
    this.failedHeaderAvatarUrls.clear();
    this.repliesByRootPostId.clear();
    this.upvotedPostIds.clear();
    this.tagNamesByPostId.clear();
    this.attachmentsByPostId.clear();
    this.authoredPostIds.clear();
    this.mediaLibraryEntries = [];
    this.detail.resetTransient();
    this.qa.resetTransient();
    this.livingDocs.resetTransient();
    this.digest.resetTransient();
    this.streamActionError = null;
    this.hubLoadError = null;
    this.threadSynthesisResult = null;
    this.structuredThreadSynthesis = null;
    this.ideationErrorMessage = null;
    this.showIdeaComposer = false;
    this.askShareAttachments = [];
    this.askShare.attachmentError = null;
    this.catalogState = 'idle';
    this.accessibleArtifacts = [];
  }

  public retryHubLoad(): void {
    if (!this.isHubLoading) {
      void this.loadHubState();
    }
  }

  public async requestArtifactCatalog(): Promise<void> {
    if (this.isOfflineDemoMode || this.catalogState === 'loading' || this.catalogState === 'ready') {
      return;
    }
    if (!Metadata.Provider?.CurrentUser) return;
    const version = this.loadHubStateVersion;
    this.catalogState = 'loading';
    this.cdr.markForCheck();
    try {
      const catalog = await fetchHubArtifactCatalog();
      if (!catalog || version !== this.loadHubStateVersion) return;
      this.accessibleArtifacts = catalog;
      this.catalogState = 'ready';
    } catch {
      if (version === this.loadHubStateVersion) this.catalogState = 'error';
    } finally {
      if (version === this.loadHubStateVersion) this.cdr.markForCheck();
    }
  }

  private applyDirectoryState(loaded: LiveHubLoadResult): void {
    populateMapFromEntries(this.postTypeIdByCode, loaded.postTypeIdEntries);
    populateMapFromEntries(this.spaceNameById, loaded.spaceNameEntries);
    populateMapFromEntries(this.forumSpaceIdByForumId, loaded.forumSpaceIdEntries);
    this.loadedTopicTags = loaded.loadedTopicTags;
    this.streamSpaces = loaded.streamSpaces;
    this.streamTopics = loaded.streamTopics;
    this.authorizedForums = loaded.authorizedForums;
    this.allowedForumIDs = loaded.allowedForumIDs;
    this.spaceName = loaded.spaceName;
    this.activeHeaderSpace = loaded.activeHeaderSpace;
  }

  private async loadHubState(): Promise<void> {
    const loadVersion = ++this.loadHubStateVersion;
    this.isHubLoading = true;
    this.cdr.markForCheck();
    try {
      this.resetTransientSpaceState();
      const provider = Metadata.Provider;
      if (!provider) {
        this.applySeededFallback();
        return;
      }
      const user: UserInfo | undefined = provider.CurrentUser;
      this.isOfflineDemoMode = false;
      this.currentUserId = user?.ID ?? null;
      if (!user) {
        this.clearLiveHubData(
          'Authenticated user session is required to load Community Hub.',
          [],
          [],
        );
        return;
      }

      const loaded = await loadLiveHubState({
        provider,
        user,
        scopeSpaceId: this.ScopeSpaceId,
        scopeForumId: this.ScopeForumId,
        fallbackSpaceName: this.spaceName,
        authoredPostIds: this.authoredPostIds,
        repliesByRootPostId: this.repliesByRootPostId,
        upvotedPostIds: this.upvotedPostIds,
        tagNamesByPostId: this.tagNamesByPostId,
        attachmentsByPostId: this.attachmentsByPostId,
        isStale: () => loadVersion !== this.loadHubStateVersion,
        onDirectoryLoaded: (baseResult) => {
          if (loadVersion !== this.loadHubStateVersion) {
            return;
          }
          this.applyDirectoryState(baseResult);
        },
      });
      if (loaded.stale || loadVersion !== this.loadHubStateVersion) {
        return;
      }

      this.applyDirectoryState(loaded);
      if (loaded.forumError) {
        this.clearLiveHubData(loaded.forumError, this.streamSpaces, this.streamTopics);
        return;
      }
      this.hubLoadError = loaded.hubLoadError;
      this.feedPosts = loaded.feedPosts;
      this.selectedFeedPostId = this.feedPosts[0]?.id ?? null;
      this.qa.items = loaded.qaCanonItems;
      this.qa.selectedId = this.qa.items[0]?.id ?? null;
      this.campaigns = loaded.campaigns;
      const keepsCampaign = this.campaigns.some(
        (c) => this.selectedCampaignId && UUIDsEqual(c.id, this.selectedCampaignId),
      );
      if (!keepsCampaign) {
        this.selectedCampaignId = this.campaigns[0]?.id ?? null;
      }
      this.ideationItems = loaded.ideationItems;
      this.allUserAllocations = loaded.allUserAllocations;
      this.ideationLoadFailed = loaded.ideationLoadFailed;
      this.ideationErrorMessage = loaded.ideationErrorMessage;
      this.livingDocs.items = loaded.livingDocItems;
      this.sessions = [];
      this.rebuildCommonsItems();
      this.syncSelectionDefaults();
    } catch (err) {
      if (loadVersion !== this.loadHubStateVersion) {
        return;
      }
      const message = err instanceof Error ? err.message : 'Failed to load Community Hub state.';
      this.clearLiveHubData(message, this.streamSpaces, this.streamTopics);
    } finally {
      if (loadVersion === this.loadHubStateVersion) {
        this.isHubLoading = false;
        this.cdr.markForCheck();
      }
    }
  }

  private clearLiveHubData(
    errorMessage: string | null,
    spaces: CommunitySpaceDirectoryItem[],
    topics: string[],
  ): void {
    this.isOfflineDemoMode = false;
    this.feedPosts = [];
    this.selectedFeedPostId = null;
    this.qa.clear();
    this.ideationItems = [];
    this.allUserAllocations = [];
    this.campaigns = [];
    this.selectedCampaignId = null;
    this.livingDocs.clear();
    this.sessions = [];
    this.streamSpaces =
      spaces.length > 0 ? spaces : BuildDynamicSpaceDirectory({ isOfflineDemoMode: false });
    this.streamTopics = topics;
    this.hubLoadError = errorMessage;
    if (errorMessage) {
      this.ideationLoadFailed = true;
      this.ideationErrorMessage = errorMessage;
    }
    this.rebuildCommonsItems();
    this.syncSelectionDefaults();
    this.cdr.markForCheck();
  }

  private applySeededFallback(): void {
    this.resetTransientSpaceState();
    this.isOfflineDemoMode = true;
    this.authorizedForums = [];
    this.allowedForumIDs = [];
    this.loadedTopicTags = [];
    this.allUserAllocations = [];
    const fallback = buildSeededHubFallbackState();
    this.currentUserId = fallback.currentUserId;
    this.accessibleArtifacts = fallback.accessibleArtifacts;
    this.streamSpaces = fallback.streamSpaces;
    this.streamTopics = fallback.streamTopics;
    this.sessions = fallback.sessions;
    this.campaigns = fallback.campaigns;
    this.selectedCampaignId = fallback.selectedCampaignId;
    this.feedPosts = fallback.feedPosts;
    this.selectedFeedPostId = fallback.selectedFeedPostId;
    this.qa.items = fallback.qaCanonItems;
    this.qa.selectedId = fallback.selectedQaId;
    this.ideationItems = fallback.ideationItems;
    this.livingDocs.items = fallback.livingDocItems;
    this.rebuildCommonsItems();
    this.syncSelectionDefaults();
    this.cdr.markForCheck();
  }

  private syncSelectionDefaults(): void {
    const firstVisibleIdea = this.visibleIdeationItems[0]?.id ?? null;
    this.selectedIdeaId = firstVisibleIdea;
    this.focusedIdeaId = firstVisibleIdea;
    this.livingDocs.syncSelection();
  }

  public onHeaderSearchChange(query: string): void {
    this.headerSearchQuery = query;
    this.cdr.markForCheck();
  }

  public clearHeaderSearch(): void {
    this.headerSearchQuery = '';
    this.cdr.markForCheck();
  }

  public openMatchedCanonSpotlight(): void {
    const matched = this.matchedCanonQuestion;
    if (!matched) return;
    if (this.commonsItems.some((i) => i.id === matched.sourceItemId)) {
      this.detail.open(matched.sourceItemId);
    } else {
      this.jumpToQaCanon(matched.id);
    }
  }

  public jumpToQaCanon(qaId?: string | null): void {
    if (qaId && this.qa.items.some((q) => q.id === qaId)) this.qa.selectedId = qaId;
    this.SelectTab('qa-canon-workbench');
    this.cdr.markForCheck();
  }

  public togglePorch(): void {
    this.porchCollapsed = !this.porchCollapsed;
    void this.preferences.SetPorchCollapsed(this.porchCollapsed);
    this.cdr.markForCheck();
  }

  public openHighlight(highlight: CommunityFeaturedHighlight): void {
    if (this.commonsItems.some((i) => i.id === highlight.targetItemId)) {
      this.detail.open(highlight.targetItemId);
    } else {
      this.SelectTab(highlight.targetTab);
    }
  }

  public async exportDigestPdf(): Promise<void> {
    return this.digest.exportPdf();
  }

  public openAskShareModal(defaultType: AskShareEntryType = 'Question'): void {
    this.askShare.open(defaultType);
  }

  public setSpaceFilter(spaceId: CommunitySpaceFilterId): void {
    this.activeSpaceFilter = spaceId;
    this.cdr.markForCheck();
  }

  public setTopicFilter(topic: string | null): void {
    this.activeTopicFilter = topic;
    void this.preferences.SetActiveTopicFilter(topic);
    this.cdr.markForCheck();
  }

  public setStreamTypeFilter(streamType: CommunityStreamTypeFilter): void {
    this.activeStreamTypeFilter = streamType;
    this.cdr.markForCheck();
  }

  public resetCommonsFilters(): void {
    this.activeSpaceFilter = 'all';
    this.activeTopicFilter = null;
    this.activeStreamTypeFilter = 'all';
    this.headerSearchQuery = '';
    void this.preferences.SetActiveTopicFilter(null);
    this.cdr.markForCheck();
  }

  public setMediaLibraryKindFilter(kind: MediaLibraryKindFilter): void {
    this.mediaLibraryKindFilter = kind;
    void this.preferences.SetMediaLibraryKind(kind);
    this.cdr.markForCheck();
  }

  public setMediaLibraryScopeFilter(scope: MediaLibraryScopeFilter): void {
    this.mediaLibraryScopeFilter = scope;
    void this.preferences.SetMediaLibraryScope(scope);
    this.cdr.markForCheck();
  }

  public setMediaLibrarySearchQuery(query: string): void {
    this.mediaLibrarySearchQuery = query;
    this.cdr.markForCheck();
  }

  public resetMediaLibraryFilters(): void {
    this.activeSpaceFilter = 'all';
    this.mediaLibraryKindFilter = 'all';
    this.mediaLibraryScopeFilter = 'all';
    this.mediaLibrarySearchQuery = '';
    void this.preferences.SetMediaLibraryKind('all');
    void this.preferences.SetMediaLibraryScope('all');
    this.cdr.markForCheck();
  }

  public openMediaLibraryThread(sourceItemId: string): void {
    this.detail.open(sourceItemId);
  }

  public async upvoteCommonsItem(itemId: string): Promise<void> {
    this.streamActionError = null;
    this.detail.errorMessage = null;
    const item = this.commonsItems.find((i) => i.id === itemId);
    if (!item) {
      return;
    }
    const result = await toggleCommonsItemUpvote(item);
    if (!result.success) {
      const msg = result.errorMessage ?? 'Failed to update reaction on server.';
      this.streamActionError = msg;
      if (this.detail.itemId === itemId) {
        this.detail.errorMessage = msg;
      }
      this.cdr.markForCheck();
      return;
    }
    const postKey = item.sourcePostId.toLowerCase();
    if (!result.offlineFallback) {
      if (result.upvotedByMe) {
        this.upvotedPostIds.add(postKey);
      } else {
        this.upvotedPostIds.delete(postKey);
      }
    }
    this.commonsItems = this.commonsItems.map((e) =>
      e.id === itemId ? { ...e, upvotedByMe: result.upvotedByMe, upvoteCount: result.upvoteCount } : e,
    );
    this.cdr.markForCheck();
  }

  public toggleSessionRsvp(sessionId: string): void {
    this.sessions = this.sessions.map((s) => (s.id === sessionId ? { ...s, rsvped: !s.rsvped } : s));
    this.cdr.markForCheck();
  }

  @HostListener('document:keydown.escape')
  public onDocumentEscape(): void {
    if (this.doc?.querySelector('.mjc-att-modal-backdrop, .mjc-lib-modal-backdrop')) {
      return;
    }
    if (this.detail.isArtifactViewerOpen) {
      this.detail.closeArtifactViewerDrawer();
      return;
    }
    if (this.digest.isDrawerOpen) {
      this.digest.closeDrawer();
      return;
    }
    if (this.askShare.isOpen) {
      this.askShare.close();
      return;
    }
    if (this.detail.itemId) {
      this.detail.close();
    }
  }

  public openGraduatedSpace(event: Event, promotedSpaceId: string): void {
    event.preventDefault();
    const spaceId = promotedSpaceId?.trim();
    if (!spaceId) {
      return;
    }
    this.previousSpaceFilterBeforeWorkingSpace = this.activeSpaceFilter;
    this.activeSection = 'spaces';
    this.embeddedCollaborationMode = true;
    this.activeGraduatedSpaceId = spaceId;
    this.activeSpaceFilter = spaceId;
    this.graduatedSpaceRecord = null;
    this.detail.close();
    this.graduatedSpaceOpened.emit({ spaceId });
    this.notifyHostNavigationForWorkingSpace(spaceId);
    this.isLoadingGraduatedSpace = Boolean(Metadata.Provider?.CurrentUser);
    this.cdr.markForCheck();
    void loadGraduatedWorkingSpaceRecord({ spaceId, spaceNameById: this.spaceNameById }).then(
      (record) => {
        if (this.activeGraduatedSpaceId !== spaceId) {
          return;
        }
        this.graduatedSpaceRecord = record;
        this.isLoadingGraduatedSpace = false;
        this.cdr.markForCheck();
      },
    );
  }

  public closeGraduatedWorkingSpace(): void {
    this.activeSection = 'hub';
    this.embeddedCollaborationMode = false;
    this.activeGraduatedSpaceId = null;
    this.activeSpaceFilter = this.previousSpaceFilterBeforeWorkingSpace ?? 'all';
    this.previousSpaceFilterBeforeWorkingSpace = null;
    this.cdr.markForCheck();
  }

  public openCollaborationSpaceRecord(spaceId: string): void {
    if (!spaceId?.trim()) {
      return;
    }
    try {
      this.navigationService?.OpenEntityRecord?.(
        'MJ_BizApps_Collaboration: Spaces',
        CompositeKey.FromID(spaceId.trim()),
      );
    } catch {
      /* ignore */
    }
  }

  private notifyHostNavigationForWorkingSpace(spaceId: string): void {
    try {
      this.navigationService?.SetAgentContext?.(this, {
        activeSection: 'spaces',
        embeddedCollaborationMode: true,
        activeSpaceId: spaceId,
      });
      if (typeof this.navigationService?.SwitchToApp === 'function') {
        void this.navigationService
          .SwitchToApp('94F5906B-38AB-4A9F-BFCA-3D395BBBC198', 'Spaces', {
            view: 'space',
            space: spaceId,
            tab: 'overview',
          })
          .catch(() => undefined);
      }
    } catch {
      /* ignore */
    }
  }

  private handleAskShareCreated(created: {
    entryType: AskShareEntryType;
    newItem: CommunityCommonsItem;
    resolvedForumId: string | null;
  }): void {
    const { newItem } = created;
    this.authoredPostIds.add(newItem.sourcePostId.toLowerCase());
    if (!this.isOfflineDemoMode && newItem.tags.length > 0) {
      this.tagNamesByPostId.set(newItem.sourcePostId.toLowerCase(), [...newItem.tags]);
    }
    this.userAddedCommonsItems.unshift(newItem);
    const entries = buildCreatedAskShareEntries(created);
    this.feedPosts = [entries.feedPost, ...this.feedPosts];
    if (entries.qaEntry) {
      this.qa.items = [entries.qaEntry, ...this.qa.items];
      this.qa.selectedId = entries.qaEntry.id;
    } else if (entries.docEntry) {
      this.livingDocs.items = [entries.docEntry, ...this.livingDocs.items];
      this.livingDocs.selectedId = entries.docEntry.id;
      this.livingDocs.editingMarkdown = entries.docEntry.bodyMarkdown;
    }
    this.rebuildCommonsItems();
    this.selectedFeedPostId = newItem.sourcePostId;
  }

  private inspectAskShareDeflection(qaId: string): void {
    const matchItem = this.commonsItems.find((i) => i.sourcePostId === qaId);
    if (matchItem) {
      this.detail.open(matchItem.id);
    } else {
      this.jumpToQaCanon(qaId);
    }
  }

  public onOverlayKeydown(event: KeyboardEvent, kind: 'detail' | 'ask-share' | 'digest'): void {
    const dialogEl =
      kind === 'detail'
        ? this.detailSheetDialog?.nativeElement
        : kind === 'digest'
          ? this.digestDrawerDialog?.nativeElement
          : this.askShareDialog?.nativeElement;
    handleOverlayTabTrap(event, dialogEl, this.doc);
  }

  public SelectTab(key: CommunityHubTabKey): void {
    this.activeTabKey = key;
    this.focusedTabKey = key;
    this.detail.clearForTabSwitch();
    if (!this.EmbeddedMode) {
      void this.preferences.SetActiveTab(key);
    } else if (!this.ShowTabBar) {
      this.embeddedTabRequested.emit(key);
    }
    this.cdr.markForCheck();
  }

  public SelectFeedPost(postId: string): void {
    this.selectedFeedPostId = postId;
    this.threadSynthesisResult = null;
  }

  public async SynthesizeFeedThread(postId: string, forceRegenerate = false): Promise<void> {
    if (this.isSynthesizingFeed) {
      return;
    }
    this.isSynthesizingFeed = true;
    this.threadSynthesisResult = null;
    this.structuredThreadSynthesis = null;
    this.detail.errorMessage = null;
    this.streamActionError = null;
    this.cdr.markForCheck();
    const post = this.feedPosts.find((p) => p.id === postId);
    const commonsMatch = this.commonsItems.find((item) => item.sourcePostId === postId);
    try {
      const outcome = await executeThreadSynthesis({
        postId,
        title: commonsMatch?.title ?? post?.title ?? postId,
        bodyMarkdown: commonsMatch?.bodyMarkdown ?? post?.bodyMarkdown ?? '',
        replies: commonsMatch?.replies ?? [],
        forceRegenerate,
      });
      this.threadSynthesisResult = outcome.summaryMessage;
      this.structuredThreadSynthesis = outcome.synthesis;
      this.detail.errorMessage = outcome.error;
      this.streamActionError = outcome.error;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Synthesis failed.';
      this.detail.errorMessage = errMsg;
      this.streamActionError = errMsg;
    } finally {
      this.isSynthesizingFeed = false;
      this.cdr.markForCheck();
    }
  }

  public SelectCampaign(campaignId: string): void {
    this.selectedCampaignId = campaignId;
    this.ideationErrorMessage = null;
    const first = this.visibleIdeationItems[0]?.id ?? null;
    this.selectedIdeaId = first;
    this.focusedIdeaId = first;
    this.cdr.markForCheck();
  }

  public SelectIdea(ideaId: string): void {
    this.selectedIdeaId = ideaId;
    this.focusedIdeaId = ideaId;
    this.ideationErrorMessage = null;
    this.cdr.markForCheck();
  }

  public applyQuickIdeaAllocation(points: number): void {
    if (!this.selectedIdeaId) {
      return;
    }
    const effective = ComputeQuadraticEffectiveVotes(points, this.activeCampaign.allocationMode);
    void this.OnVoteAllocationChanged(this.selectedIdeaId, points, effective);
  }

  public getIdeaNextVoteDeltaCost(idea: CommunityHubIdeaItem): number {
    return computeIdeaNextVoteDeltaCost(idea, this.activeCampaign.allocationMode);
  }

  public canStepIdeaVote(idea: CommunityHubIdeaItem, deltaVotes: 1 | -1): boolean {
    return canStepIdeaVote({
      idea,
      deltaVotes,
      ideationLoadFailed: this.ideationLoadFailed,
      remainingWalletPoints: this.remainingWalletPoints,
      activeCampaign: this.activeCampaign,
    });
  }

  public stepIdeaVote(event: Event, idea: CommunityHubIdeaItem, deltaVotes: 1 | -1): void {
    event.stopPropagation();
    if (!this.canStepIdeaVote(idea, deltaVotes)) {
      return;
    }
    this.SelectIdea(idea.id);
    const { clampedPoints, effectiveVotes } = computeSteppedIdeaAllocation({
      idea,
      deltaVotes,
      remainingWalletPoints: this.remainingWalletPoints,
      activeCampaign: this.activeCampaign,
    });
    void this.OnVoteAllocationChanged(idea.id, clampedPoints, effectiveVotes);
  }

  public async ProposeIdea(): Promise<boolean> {
    const outcome = await proposeIdeaViaProvider({
      title: this.newIdeaTitle,
      summary: this.newIdeaSummary,
      activeCampaign: this.activeCampaign,
      hasActiveCampaign: this.hasActiveCampaign,
      postTypeIdByCode: this.postTypeIdByCode,
    });
    if (outcome.persistenceError) {
      this.persistenceErrorMessage = outcome.persistenceError;
      this.cdr.markForCheck();
      return false;
    }
    if (outcome.ideationError) {
      this.ideationErrorMessage = outcome.ideationError;
      this.cdr.markForCheck();
      return false;
    }
    if (!outcome.item) {
      return false;
    }
    this.ideationItems = [outcome.item, ...this.ideationItems];
    this.rebuildCommonsItems();
    this.selectedIdeaId = outcome.item.id;
    this.focusedIdeaId = outcome.item.id;
    this.newIdeaTitle = '';
    this.newIdeaSummary = '';
    this.showIdeaComposer = false;
    this.ideationErrorMessage = null;
    this.cdr.markForCheck();
    return true;
  }

  public OnIdeaKeydown(event: KeyboardEvent, currentIdeaId: string): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.SelectIdea(currentIdeaId);
      return;
    }
    const list = this.visibleIdeationItems;
    const nextIndex = resolveRovingListNextIndex({
      key: event.key,
      currentIndex: list.findIndex((i) => UUIDsEqual(i.id, currentIdeaId)),
      length: list.length,
      forwardKey: 'ArrowDown',
      backwardKey: 'ArrowUp',
    });
    if (nextIndex === null) {
      return;
    }
    event.preventDefault();
    this.focusedIdeaId = list[nextIndex].id;
    this.cdr.markForCheck();
    queueMicrotask(() => this.ideaButtons?.toArray()[nextIndex]?.nativeElement.focus());
  }

  public async OnVoteAllocationChanged(
    ideaId: string,
    pointsAllocated: number,
    effectiveVotes: number,
  ): Promise<void> {
    const idea = this.ideationItems.find((i) => UUIDsEqual(i.id, ideaId));
    if (!idea) {
      return;
    }
    this.ideationErrorMessage = null;
    const previous = {
      totalPointsAllocated: idea.totalPointsAllocated,
      effectiveQuadraticVotes: idea.effectiveQuadraticVotes,
      myPointsAllocated: idea.myPointsAllocated,
      myEffectiveVotes: idea.myEffectiveVotes,
    };
    const prevAllocsSnapshot = [...this.allUserAllocations];
    const otherBackersPoints = idea.totalPointsAllocated - idea.myPointsAllocated;
    const otherBackersVotes = idea.effectiveQuadraticVotes - idea.myEffectiveVotes;
    idea.totalPointsAllocated = otherBackersPoints + pointsAllocated;
    idea.effectiveQuadraticVotes = otherBackersVotes + effectiveVotes;
    idea.myPointsAllocated = pointsAllocated;
    idea.myEffectiveVotes = effectiveVotes;
    upsertLocalUserAllocation(this.allUserAllocations, ideaId, pointsAllocated, effectiveVotes);
    this.cdr.markForCheck();

    const provider = Metadata.Provider;
    const user: UserInfo | undefined = provider?.CurrentUser;
    if (!provider || !user) {
      return;
    }
    try {
      const outcome = await PersistIdeaAllocationAtomic({
        ideaPostId: ideaId,
        user,
        pointsAllocated,
        effectiveVotes,
      });
      if (!outcome.success) {
        Object.assign(idea, previous);
        this.allUserAllocations = prevAllocsSnapshot;
        this.ideationErrorMessage = outcome.errorMessage ?? 'Could not save allocation — reverted.';
      } else if (outcome.aggregate) {
        idea.totalPointsAllocated = outcome.aggregate.totalPointsAllocated;
        idea.effectiveQuadraticVotes = outcome.aggregate.effectiveQuadraticVotes;
      }
    } catch (err) {
      Object.assign(idea, previous);
      this.allUserAllocations = prevAllocsSnapshot;
      this.ideationErrorMessage =
        err instanceof Error ? err.message : 'Allocation persistence failed — reverted.';
    } finally {
      this.cdr.markForCheck();
    }
  }

  public OnTabKeydown(event: KeyboardEvent, currentKey: CommunityHubTabKey): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.SelectTab(currentKey);
      return;
    }
    const nextIndex = resolveRovingListNextIndex({
      key: event.key,
      currentIndex: this.tabs.findIndex((t) => t.key === currentKey),
      length: this.tabs.length,
      forwardKey: 'ArrowRight',
      backwardKey: 'ArrowLeft',
    });
    if (nextIndex === null) {
      return;
    }
    event.preventDefault();
    this.focusedTabKey = this.tabs[nextIndex].key;
    this.cdr.markForCheck();
    queueMicrotask(() => this.tabButtons?.toArray()[nextIndex]?.nativeElement.focus());
  }

  private captureTrigger(): HTMLElement | null {
    const active = this.doc?.activeElement;
    if (
      active instanceof HTMLElement &&
      active !== this.doc?.body &&
      active !== this.doc?.documentElement &&
      !active.closest('[role="dialog"]')
    ) {
      return active;
    }
    return null;
  }

  public override async GetResourceDisplayName(_data: ResourceData): Promise<string> {
    return this.spaceName ? `${this.spaceName} — Community` : 'Community';
  }

  public override async GetResourceIconClass(_data: ResourceData): Promise<string> {
    return 'fa-solid fa-comments';
  }
}
